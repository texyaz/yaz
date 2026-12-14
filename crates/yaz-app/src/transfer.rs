//! Files that leave the project for the person's own machine.
//!
//! A compiled PDF and the project as a zip. Over the web the page turns the
//! bytes into a download itself; on the desktop the bytes are handed back
//! here and written wherever the person points a save dialog. The destination
//! is chosen in that dialog, in this process, never named by the webview: a
//! command that wrote to a path the page supplied would be a write anywhere
//! for any script in it (ADR-0006).

use camino::Utf8Path;
use tauri::Manager;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri_plugin_dialog::DialogExt;

use crate::commands::{CommandError, Result, header_argument};

/// The project as one zip file, every entry under a folder named after it,
/// without `build/` and dot-folders ([`yaz_core::archive`]).
#[tauri::command]
pub async fn project_archive(root: String) -> Result<Response> {
    // Off the command thread: a large project takes a moment to read and pack.
    tauri::async_runtime::spawn_blocking(move || {
        yaz_core::archive::zip_project(Utf8Path::new(&root))
    })
    .await
    .map_err(|error| CommandError::new("error-fs-io", error))?
    .map(Response::new)
    .map_err(CommandError::from)
}

/// Ask where to keep some bytes, then write them there. Returns where they
/// went, or nothing when the dialog was cancelled.
///
/// The bytes are the request's raw body and the suggested file name is the
/// `yaz-name` header, percent-encoded. Only a host with a dialog can do this:
/// the web server has none, and its page saves through the browser instead.
#[tauri::command]
pub async fn save_bytes_as<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: Request<'_>,
) -> Result<Option<String>> {
    let name = header_argument(&request, "yaz-name")?;
    let InvokeBody::Raw(contents) = request.body() else {
        return Err(CommandError::new(
            "error-fs-io",
            "save_bytes_as takes the file as a raw body",
        ));
    };
    if app.try_state::<tauri_plugin_dialog::Dialog<R>>().is_none() {
        return Err(CommandError::new("error-no-dialog", &name));
    }

    let mut dialog = app.dialog().file().set_file_name(safe_name(&name));
    if let Some(extension) = Utf8Path::new(&name).extension() {
        dialog = dialog.add_filter(extension.to_ascii_uppercase(), &[extension]);
    }
    let (sender, receiver) = tokio::sync::oneshot::channel();
    dialog.save_file(move |path| {
        let _ = sender.send(path);
    });
    let Some(chosen) = receiver.await.ok().flatten() else {
        return Ok(None);
    };
    let path = chosen
        .into_path()
        .map_err(|error| CommandError::new("error-fs-io", error))?;
    std::fs::write(&path, contents).map_err(|error| {
        CommandError::new("error-fs-io", format!("{}: {error}", path.display()))
    })?;
    Ok(Some(path.display().to_string()))
}

/// A suggested name with nothing in it that names a folder.
fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or_default().trim();
    if base.is_empty() || base == "." || base == ".." {
        "download".to_owned()
    } else {
        base.to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::safe_name;
    use crate::commands::{UPLOAD_LIMIT, write_bytes_in_root};

    #[test]
    fn a_file_larger_than_the_limit_is_not_written() {
        let project = tempfile::tempdir().unwrap();
        let root = project.path().to_str().unwrap();
        let error = write_bytes_in_root(root, "big.bin", &vec![0; UPLOAD_LIMIT + 1]).unwrap_err();
        assert_eq!(error.message_key(), "error-fs-too-large");
        assert!(!project.path().join("big.bin").exists());
        write_bytes_in_root(root, "small.bin", b"ok").unwrap();
        assert!(project.path().join("small.bin").exists());
    }

    #[test]
    fn bytes_are_not_written_outside_the_root() {
        let project = tempfile::tempdir().unwrap();
        let root = project.path().join("paper");
        std::fs::create_dir(&root).unwrap();
        let root = root.to_str().unwrap();
        for path in ["../out.bin", "/tmp/out.bin", ".."] {
            assert!(write_bytes_in_root(root, path, b"no").is_err(), "{path}");
        }
        assert!(!project.path().join("out.bin").exists());
    }

    #[test]
    fn a_suggested_name_is_only_a_name() {
        assert_eq!(safe_name("paper.pdf"), "paper.pdf");
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("C:\\x\\y.zip"), "y.zip");
        assert_eq!(safe_name(".."), "download");
        assert_eq!(safe_name(""), "download");
    }
}
