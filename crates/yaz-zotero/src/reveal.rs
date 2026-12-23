//! Showing an item in Zotero, from a citation key in the document — or the
//! exact highlight, from the annotation key a `\ai[KEY]{…}` or
//! `\proofed[KEY]{…}` sentence carries (ADR-0037).
//!
//! # Why a citation key, and why the native field
//!
//! The thing under the writer's cursor is `\cite{key}`, so the question is
//! "which Zotero item is `key`?". Zotero has stored citation keys in its own
//! `citationKey` field since Better BibTeX started writing them there, which
//! means the copied database answers it in one indexed query, for every
//! library, with Zotero closed. A key that is only in a `.bib` and nowhere in
//! the library is honestly "not found" rather than guessed at by title.
//!
//! # Why the link is built here
//!
//! Zotero addresses an item by its key *within a library*: the same eight
//! characters can name different items in the personal library and in a group.
//! So the `zotero://` link needs the library, and only this side knows it.
//!
//! It also keeps [ADR-0006] intact. A plugin asks *show this citation key*; it
//! never hands over a URL, and nothing it says reaches the system opener except
//! an item key that has been checked to be eight characters of Zotero's
//! alphabet and a group id that is a number. There is no way to make this open
//! anything but Zotero.
//!
//! [ADR-0006]: https://github.com/texyaz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md

use std::process::Command;

use crate::error::{Error, Result};

/// Which library an item lives in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LibraryRef {
    /// The user's own library, which Zotero links call `library`.
    User,
    /// A group library, by Zotero's group id (not its local `libraryID`).
    Group(i64),
}

/// An item, located precisely enough to link to it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Location {
    /// Zotero's item key, e.g. `XEFVP3U8`.
    pub item_key: String,
    /// The library that key belongs to.
    pub library: LibraryRef,
}

/// An annotation, located precisely enough to open its PDF at it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnnotationLocation {
    /// Zotero's key for the annotation itself.
    pub annotation_key: String,
    /// The attachment (the PDF) the annotation is drawn on.
    pub attachment_key: String,
    /// One-based page, when the annotation has one (EPUB and snapshot
    /// annotations do not; Zotero then opens at the annotation regardless).
    pub page: Option<u32>,
    /// The library both keys belong to.
    pub library: LibraryRef,
    /// The citation key of the item the PDF belongs to, if it has one. Lets a
    /// sentence backed by several sources pick the one the cursor is on.
    pub citation_key: Option<String>,
    /// The highlighted text, as Zotero stored it.
    pub text: Option<String>,
    /// The comment on the highlight — for an AI highlight, why it backs the
    /// sentence.
    pub comment: Option<String>,
    /// Highlight colour, e.g. `#a28ae5` for AI highlights.
    pub color: Option<String>,
    /// Where the PDF is, as Zotero stores it: `storage:<file>` for a file
    /// Zotero keeps, an absolute path for a linked file, `None` for neither.
    pub attachment_path: Option<String>,
}

/// Whether `key` has the shape of a Zotero item key.
///
/// Eight characters, upper-case letters and digits. Zotero's own alphabet is
/// narrower (it leaves out characters that are easy to misread), but nothing
/// outside this one can be a key, and this is what keeps a value read from a
/// database from ever carrying anything else into a link.
pub fn is_item_key(key: &str) -> bool {
    key.len() == 8
        && key
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

/// The `zotero://select` link for an item, or `None` for a malformed key.
pub fn select_uri(location: &Location) -> Option<String> {
    if !is_item_key(&location.item_key) {
        return None;
    }
    Some(match location.library {
        LibraryRef::User => format!("zotero://select/library/items/{}", location.item_key),
        LibraryRef::Group(group) => {
            format!("zotero://select/groups/{group}/items/{}", location.item_key)
        }
    })
}

/// The page of an item on zotero.org, or `None` for a malformed key or for the
/// personal library, whose address needs the person's user name.
///
/// zotero.org redirects this short form to the group's full address.
pub fn web_uri(library: LibraryRef, key: &str) -> Option<String> {
    if !is_item_key(key) {
        return None;
    }
    match library {
        LibraryRef::User => None,
        LibraryRef::Group(group) => Some(format!(
            "https://www.zotero.org/groups/{group}/items/{key}/library"
        )),
    }
}

/// The `zotero://open-pdf` link that opens the PDF at an annotation, or
/// `None` if either key is malformed.
pub fn open_pdf_uri(location: &AnnotationLocation) -> Option<String> {
    if !is_item_key(&location.annotation_key) || !is_item_key(&location.attachment_key) {
        return None;
    }
    let library = match location.library {
        LibraryRef::User => "library".to_owned(),
        LibraryRef::Group(group) => format!("groups/{group}"),
    };
    let page = location
        .page
        .map(|page| format!("page={page}&"))
        .unwrap_or_default();
    Some(format!(
        "zotero://open-pdf/{library}/items/{}?{page}annotation={}",
        location.attachment_key, location.annotation_key
    ))
}

/// The PDF's file name, from Zotero's stored path, if it has one.
pub fn attachment_filename(location: &AnnotationLocation) -> Option<&str> {
    let path = location.attachment_path.as_deref()?;
    let name = path.strip_prefix("storage:").unwrap_or(path);
    let name = name.rsplit(['/', '\\']).next().unwrap_or(name);
    (!name.is_empty()).then_some(name)
}

/// Whether the PDF is on this machine, so Zotero can open it.
///
/// A group PDF that another tool keeps on its own server has an attachment
/// entry, and annotations on it, but no file: Zotero then opens nothing. With
/// no data directory known, the answer is "assume it is there", which keeps
/// today's behaviour.
pub fn has_local_file(location: &AnnotationLocation, data_dir: Option<&camino::Utf8Path>) -> bool {
    let Some(path) = location.attachment_path.as_deref() else {
        return false;
    };
    match path.strip_prefix("storage:") {
        Some(name) => match data_dir {
            Some(dir) => dir
                .join("storage")
                .join(&location.attachment_key)
                .join(name)
                .as_std_path()
                .is_file(),
            None => true,
        },
        None => std::path::Path::new(path).is_file(),
    }
}

/// The reader link for a PDF that is not on this machine, from a template the
/// project's `yaz.toml` gives (`[plugins."com.yaz.zotero"] reader = "…"`).
///
/// The template is written by a tool that keeps the PDFs on a server (e.g.
/// `https://host/p/paper/literatur/lesen?datei={attachment}&name={filename}&annotation={annotation}`).
/// yaz fills in `{attachment}`, `{annotation}`, `{filename}`, `{page}` and
/// `{group}`, each percent-encoded, and accepts only an `https://` template (or
/// `http://` to this machine) with no whitespace or control characters, so a
/// project file can point the browser at a page and nothing else. `None` for a
/// template that fails that, or for malformed keys.
pub fn reader_uri(template: &str, location: &AnnotationLocation) -> Option<String> {
    if !is_item_key(&location.annotation_key) || !is_item_key(&location.attachment_key) {
        return None;
    }
    let template = template.trim();
    let local = ["http://localhost", "http://127.0.0.1", "http://[::1]"];
    let allowed = template.starts_with("https://")
        || local.iter().any(|prefix| {
            template
                .strip_prefix(prefix)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with([':', '/']))
        });
    if !allowed
        || template
            .chars()
            .any(|c| c.is_whitespace() || c.is_control())
    {
        return None;
    }
    let group = match location.library {
        LibraryRef::User => String::new(),
        LibraryRef::Group(group) => group.to_string(),
    };
    let page = location
        .page
        .map(|page| page.to_string())
        .unwrap_or_default();
    Some(
        template
            .replace("{attachment}", &location.attachment_key)
            .replace("{annotation}", &location.annotation_key)
            .replace(
                "{filename}",
                &encode(attachment_filename(location).unwrap_or("")),
            )
            .replace("{page}", &page)
            .replace("{group}", &group),
    )
}

/// Percent-encoding for one URL query value: everything but unreserved bytes.
fn encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// The link that opens the PDF at the annotation, as
/// [`reveal_annotation_with`] would choose it, without opening anything.
///
/// For a host that is not where the reader sits — the web server — which hands
/// the link to the person's browser instead. There "this machine" is the
/// server, whose storage says nothing about the reader's, so `in_browser` skips
/// the local-file check: a group PDF goes to the project's reader whenever one
/// is named, since that is the one place every co-author can open it.
pub fn annotation_uri(
    location: &AnnotationLocation,
    data_dir: Option<&camino::Utf8Path>,
    reader: Option<&str>,
    in_browser: bool,
) -> Option<String> {
    if let (Some(template), LibraryRef::Group(_)) = (reader, location.library) {
        if in_browser || !has_local_file(location, data_dir) {
            if let Some(uri) = reader_uri(template, location) {
                return Some(uri);
            }
            tracing::warn!("reader template in yaz.toml refused; using Zotero's link instead");
        }
    }
    open_pdf_uri(location)
}

/// Open the PDF at the annotation: in Zotero when the file is on this machine,
/// when it is in the personal library, or when no reader is configured;
/// otherwise — a group PDF with no file here — in the reader the project names.
/// The personal library stays with Zotero because such a reader serves a
/// paper's group, read with the viewer's own key, not anyone's own library.
pub fn reveal_annotation_with(
    location: &AnnotationLocation,
    data_dir: Option<&camino::Utf8Path>,
    reader: Option<&str>,
) -> Result<()> {
    let uri =
        annotation_uri(location, data_dir, reader, false).ok_or_else(|| Error::CannotOpen {
            detail: format!(
                "not an annotation: {:?} on {:?}",
                location.annotation_key, location.attachment_key
            ),
        })?;
    open(&uri)
}

/// Open the PDF in Zotero at the annotation.
pub fn reveal_annotation(location: &AnnotationLocation) -> Result<()> {
    let uri = open_pdf_uri(location).ok_or_else(|| Error::CannotOpen {
        detail: format!(
            "not an annotation: {:?} on {:?}",
            location.annotation_key, location.attachment_key
        ),
    })?;
    open(&uri)
}

/// Select the item in Zotero, starting Zotero if the system does that for
/// `zotero://` links (it does wherever Zotero is installed).
///
/// Returns once the link has been handed to the system, not once Zotero shows
/// it — the opener does not report that, on any platform.
pub fn reveal(location: &Location) -> Result<()> {
    let uri = select_uri(location).ok_or_else(|| Error::CannotOpen {
        detail: format!("not an item key: {:?}", location.item_key),
    })?;
    open(&uri)
}

fn open(uri: &str) -> Result<()> {
    opener(uri).spawn().map_err(|error| Error::CannotOpen {
        detail: format!("{uri}: {error}"),
    })?;
    Ok(())
}

/// The platform's "open this link with whatever handles it".
fn opener(uri: &str) -> Command {
    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("/usr/bin/open");
        command.arg(uri);
        command
    }
    #[cfg(target_os = "windows")]
    {
        // Explorer hands a URL to its registered protocol handler, as a
        // double-click would. The link is validated above, so no quoting games.
        let mut command = Command::new("explorer.exe");
        command.arg(uri);
        command
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let mut command = Command::new("xdg-open");
        command.arg(uri);
        command
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(key: &str, library: LibraryRef) -> Location {
        Location {
            item_key: key.to_owned(),
            library,
        }
    }

    #[test]
    fn the_personal_library_is_called_library_in_a_link() {
        assert_eq!(
            select_uri(&at("XEFVP3U8", LibraryRef::User)).as_deref(),
            Some("zotero://select/library/items/XEFVP3U8")
        );
    }

    #[test]
    fn a_group_item_is_addressed_through_its_group_id() {
        assert_eq!(
            select_uri(&at("ABCD2345", LibraryRef::Group(98765))).as_deref(),
            Some("zotero://select/groups/98765/items/ABCD2345")
        );
    }

    fn annotation(page: Option<u32>, library: LibraryRef) -> AnnotationLocation {
        AnnotationLocation {
            annotation_key: "Z5QQBSIE".to_owned(),
            attachment_key: "YEU5NIW2".to_owned(),
            page,
            library,
            citation_key: None,
            text: None,
            comment: None,
            color: None,
            attachment_path: Some("storage:Smith et al. 2024.pdf".to_owned()),
        }
    }

    const READER: &str = "https://paper.example/p/clp/literatur/lesen?datei={attachment}&name={filename}&annotation={annotation}";

    #[test]
    fn the_reader_link_carries_the_keys_and_the_encoded_file_name() {
        assert_eq!(
            reader_uri(READER, &annotation(Some(3), LibraryRef::Group(42))).as_deref(),
            Some(
                "https://paper.example/p/clp/literatur/lesen?datei=YEU5NIW2&name=Smith%20et%20al.%202024.pdf&annotation=Z5QQBSIE"
            )
        );
    }

    #[test]
    fn only_a_web_page_can_be_a_reader() {
        let at = annotation(None, LibraryRef::Group(42));
        for bad in [
            "file:///etc/passwd?{attachment}",
            "javascript:alert(1)//{annotation}",
            "http://evil.example/{attachment}",
            "http://localhost.evil.example/{attachment}",
            "https://ok.example/{attachment} --flag",
            "zotero://open-pdf/{attachment}",
        ] {
            assert_eq!(reader_uri(bad, &at), None, "{bad:?} accepted");
        }
        assert!(reader_uri("http://localhost:8449/{attachment}", &at).is_some());
    }

    #[test]
    fn a_file_name_cannot_smuggle_query_parameters() {
        let mut at = annotation(None, LibraryRef::Group(42));
        at.attachment_path = Some("storage:a&annotation=X#y.pdf".to_owned());
        assert_eq!(
            reader_uri("https://p.example/?name={filename}", &at).as_deref(),
            Some("https://p.example/?name=a%26annotation%3DX%23y.pdf")
        );
    }

    #[test]
    fn in_a_browser_a_group_pdf_goes_to_the_reader_even_if_the_server_has_it() {
        let dir = tempfile::tempdir().unwrap();
        let data = camino::Utf8Path::from_path(dir.path()).unwrap();
        let folder = data.join("storage").join("YEU5NIW2");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("Smith et al. 2024.pdf"), b"%PDF").unwrap();
        let group = annotation(Some(2), LibraryRef::Group(42));
        // On the desktop the file is here, so Zotero opens it.
        assert!(
            annotation_uri(&group, Some(data), Some(READER), false)
                .unwrap()
                .starts_with("zotero://open-pdf/groups/42/")
        );
        // Through the web server it goes to the reader.
        assert!(
            annotation_uri(&group, Some(data), Some(READER), true)
                .unwrap()
                .starts_with("https://paper.example/")
        );
        // The personal library never goes to the reader.
        let own = annotation(Some(2), LibraryRef::User);
        assert!(
            annotation_uri(&own, None, Some(READER), true)
                .unwrap()
                .starts_with("zotero://open-pdf/library/")
        );
        // No reader named: Zotero's link, also in a browser.
        assert!(
            annotation_uri(&group, None, None, true)
                .unwrap()
                .starts_with("zotero://")
        );
    }

    #[test]
    fn a_stored_file_is_found_in_the_data_directory() {
        let dir = tempfile::tempdir().unwrap();
        let data = camino::Utf8Path::from_path(dir.path()).unwrap();
        let at = annotation(None, LibraryRef::User);
        assert!(!has_local_file(&at, Some(data)));
        let folder = data.join("storage").join("YEU5NIW2");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("Smith et al. 2024.pdf"), b"%PDF").unwrap();
        assert!(has_local_file(&at, Some(data)));
        // No data directory known: assume it is there, as before.
        assert!(has_local_file(&at, None));
        let mut none = at.clone();
        none.attachment_path = None;
        assert!(!has_local_file(&none, Some(data)));
    }

    #[test]
    fn an_annotation_opens_its_pdf_at_the_page() {
        assert_eq!(
            open_pdf_uri(&annotation(Some(36), LibraryRef::User)).as_deref(),
            Some("zotero://open-pdf/library/items/YEU5NIW2?page=36&annotation=Z5QQBSIE")
        );
        assert_eq!(
            open_pdf_uri(&annotation(None, LibraryRef::Group(98765))).as_deref(),
            Some("zotero://open-pdf/groups/98765/items/YEU5NIW2?annotation=Z5QQBSIE")
        );
    }

    #[test]
    fn a_malformed_annotation_key_reaches_no_link() {
        let mut bad = annotation(Some(1), LibraryRef::User);
        bad.annotation_key = "Z5QQ&x=1".to_owned();
        assert_eq!(open_pdf_uri(&bad), None);
    }

    #[test]
    fn nothing_but_an_item_key_reaches_a_link() {
        for bad in [
            "",
            "short",
            "TOOLONGKEY",
            "abcd2345",
            "ABCD/../",
            "ABC 2345",
            "ABCD234;",
        ] {
            assert!(!is_item_key(bad), "{bad:?} accepted");
            assert_eq!(select_uri(&at(bad, LibraryRef::User)), None);
        }
    }

    #[test]
    fn a_group_item_has_a_page_on_zotero_org() {
        assert_eq!(
            web_uri(LibraryRef::Group(42), "ABCD2345").as_deref(),
            Some("https://www.zotero.org/groups/42/items/ABCD2345/library"),
        );
        assert_eq!(web_uri(LibraryRef::User, "ABCD2345"), None);
        assert_eq!(web_uri(LibraryRef::Group(42), "../x"), None);
    }
}
