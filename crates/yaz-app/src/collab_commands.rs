//! The commands of a collaboration session (ADR-0035).
//!
//! A page does not write a file that is shared: the host that owns the folder
//! does. What a page asks of the host through the ordinary command surface is
//! small: whether a project is shared, to bring the folder up to date before a
//! compile or a save, and to look at the folder for changes made by others.
//! The session itself runs over a link of its own, which the transport
//! provides (`web_collab.rs` for the web server).

use std::sync::RwLock;

use camino::Utf8Path;
use yaz_collab::{FlushReport, Host, Status};

use crate::commands::{CommandError, Result};

/// The session host this process has, which shares nothing until a host that
/// has somewhere to attach pages asks for it.
pub(crate) struct Sharing(RwLock<Host>);

impl Default for Sharing {
    fn default() -> Self {
        Self(RwLock::new(Host::disabled()))
    }
}

impl Sharing {
    pub(crate) fn host(&self) -> Host {
        self.0
            .read()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .clone()
    }

    /// Put a host in place of the one that shares nothing, and hand it back.
    pub(crate) fn replace(&self, host: Host) -> Host {
        *self
            .0
            .write()
            .unwrap_or_else(std::sync::PoisonError::into_inner) = host.clone();
        host
    }
}

fn error(error: yaz_collab::Error) -> CommandError {
    CommandError::new(error.message_key(), error)
}

/// Whether this project is shared, and why not if it is not.
#[tauri::command]
pub fn collab_status(sharing: tauri::State<'_, Sharing>, root: String) -> Result<Status> {
    Ok(sharing.host().status(Utf8Path::new(&root)))
}

/// Bring the folder up to date with everything the page has seen.
///
/// `state_vector` is the page's encoded Yjs state vector. The host waits until
/// its replica holds all of it, writes the shared files, and answers what it
/// wrote. Without that, a compile would read a folder the page's own typing
/// has not reached.
#[tauri::command]
pub async fn collab_flush(
    sharing: tauri::State<'_, Sharing>,
    root: String,
    state_vector: Vec<u8>,
) -> Result<FlushReport> {
    sharing
        .host()
        .flush(Utf8Path::new(&root), &state_vector)
        .await
        .map_err(error)
}

/// Look at the folder now, for files written by something other than yaz.
#[tauri::command]
pub async fn collab_rescan(sharing: tauri::State<'_, Sharing>, root: String) -> Result<()> {
    sharing
        .host()
        .rescan(Utf8Path::new(&root))
        .await
        .map_err(error)
}

/// The header in which the door in front of the web server names the person
/// whose agent is writing: their login. Only the door can set it (it drops
/// one a browser sends), so a page cannot claim to be somebody's agent.
pub const AGENT_LOGIN_HEADER: &str = "x-yaz-agent-login";
/// The person's name beside it, percent-encoded UTF-8.
pub const AGENT_NAME_HEADER: &str = "x-yaz-agent-name";

/// Say that a person's agent is about to write a shared file from outside
/// (`working`), or has written it.
///
/// The write itself goes through the folder, as any outside change does, and
/// the folder still wins (ADR-0035). This only gives it a name and a place:
/// after the write the folder is looked at at once, so the text is in the
/// session before the pages are told, and they can show where it changed.
///
/// Who it is comes from the door's headers and never from an argument.
#[tauri::command]
pub async fn collab_agent(
    sharing: tauri::State<'_, Sharing>,
    request: tauri::ipc::Request<'_>,
    root: String,
    path: String,
    working: bool,
) -> Result<()> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned)
    };
    let Some(login) = header(AGENT_LOGIN_HEADER).filter(|login| agent_text(login, 80)) else {
        return Err(CommandError::new(
            "error-collab-agent-unnamed",
            "no agent is named by the door",
        ));
    };
    let name = header(AGENT_NAME_HEADER)
        .map(|name| percent_decoded(&name))
        .filter(|name| agent_text(name, 120))
        .unwrap_or_else(|| login.clone());
    if !agent_text(&path, 400) || path.split('/').any(|part| part == "..") {
        return Err(CommandError::new("error-fs-outside-root", &path));
    }
    let root = Utf8Path::new(&root);
    if !working {
        // Taken in now, not at the next look: the pages are told after the
        // text is there. A folder that is busy is looked at again shortly.
        let _ = sharing.host().rescan(root).await;
    }
    sharing.host().announce(
        root,
        yaz_collab::HostEvent::Agent {
            name,
            login,
            path,
            working,
        },
    );
    Ok(())
}

/// Text fit to show: something, not too long, no control characters.
fn agent_text(text: &str, limit: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= limit && !text.chars().any(char::is_control)
}

/// `%C3%BC` → `ü`. What does not decode to UTF-8 is kept as it was sent.
fn percent_decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = (bytes[at] == b'%')
            .then(|| text.get(at + 1..at + 3))
            .flatten()
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        if let Some(byte) = hex {
            out.push(byte);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| text.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agents_name_is_decoded_and_kept_showable() {
        assert_eq!(percent_decoded("J%C3%BCrgen%20M"), "Jürgen M");
        assert_eq!(percent_decoded("100%"), "100%");
        assert_eq!(percent_decoded("%FF"), "%FF");
        assert!(agent_text("mb", 80));
        assert!(!agent_text("  ", 80));
        assert!(!agent_text("a\nb", 80));
        assert!(!agent_text(&"x".repeat(81), 80));
    }

    #[test]
    fn a_process_that_has_not_asked_for_sharing_shares_nothing() {
        let sharing = Sharing::default();
        let status = sharing.host().status(Utf8Path::new("/anywhere"));
        assert!(!status.shared);
        assert_eq!(status.reason.as_deref(), Some("error-collab-not-shared"));
    }

    #[test]
    fn the_error_keys_are_the_documented_ones() {
        assert_eq!(
            error(yaz_collab::Error::NotShared).message_key(),
            "error-collab-not-shared"
        );
        assert_eq!(
            error(yaz_collab::Error::FlushTimedOut).message_key(),
            "error-collab-flush-timeout"
        );
    }
}
