//! A project folder as one zip file, to take away.
//!
//! For somebody who writes on a server and has to hand the sources in, or send
//! them to a co-author who has no yaz: the browser has no view of the server's
//! disk, so the folder has to come to it as one download.
//!
//! What goes in is the project as a person would copy it — everything except
//! what a compile regenerates (`build/`) and the folders a tool keeps for
//! itself (`.git/`, `.yaz/` and every other dot-folder). A symbolic link is
//! left out rather than followed: it may point anywhere on the machine, and
//! the archive is of the project, not of what the project points at.

use std::io::{Cursor, Write};
use std::time::{SystemTime, UNIX_EPOCH};

use camino::Utf8Path;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipWriter};

use crate::error::Error;

/// The most a project archive may hold, before compression.
///
/// The archive is built in memory and sent whole, so this is what bounds the
/// memory one request can take. A LaTeX project of any honest size is far
/// below it; a folder this large has data in it that is not the paper.
pub const ARCHIVE_LIMIT: u64 = 512 * 1024 * 1024;

/// Whether a folder at `relative` is left out of the archive: the build
/// folder at the top, and every dot-folder. A dot-*file* such as `.latexmkrc`
/// is part of how the project builds, and stays.
fn left_out(relative: &Utf8Path) -> bool {
    relative.as_str() == "build"
        || relative
            .file_name()
            .is_some_and(|name| name.starts_with('.'))
}

/// Formats that are compressed already, stored as they are: deflating a PDF or
/// a JPEG costs time and saves nothing.
fn already_compressed(path: &Utf8Path) -> bool {
    matches!(
        path.extension().map(str::to_ascii_lowercase).as_deref(),
        Some("pdf" | "png" | "jpg" | "jpeg" | "gif" | "webp" | "zip" | "gz" | "xz" | "zst")
    )
}

/// Zip a project folder, every entry under a folder named after the project.
///
/// `root` must be a directory. Fails rather than truncating when the files
/// together exceed [`ARCHIVE_LIMIT`].
pub fn zip_project(root: &Utf8Path) -> crate::Result<Vec<u8>> {
    zip_project_within(root, ARCHIVE_LIMIT)
}

fn zip_project_within(root: &Utf8Path, limit: u64) -> crate::Result<Vec<u8>> {
    let root = crate::project::canonical_root(root)?;
    if !root.is_dir() {
        return Err(Error::NotFound { path: root });
    }
    let top = root.file_name().unwrap_or("project").to_owned();
    let io = |path: &Utf8Path, source: std::io::Error| Error::Io {
        path: path.to_owned(),
        source,
    };
    let zipped = |path: &Utf8Path, error: zip::result::ZipError| Error::Io {
        path: path.to_owned(),
        source: std::io::Error::other(error),
    };

    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let mut total = 0u64;

    let walk = walkdir::WalkDir::new(root.as_std_path())
        .follow_links(false)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|entry| {
            let Ok(relative) = entry.path().strip_prefix(root.as_std_path()) else {
                return false;
            };
            match Utf8Path::from_path(relative) {
                Some(relative) => !(entry.file_type().is_dir() && left_out(relative)),
                // A name that is not UTF-8 cannot be named in the archive
                // the way every other is; it is left out.
                None => false,
            }
        });

    for entry in walk {
        let entry = entry.map_err(|error| {
            let path = error
                .path()
                .and_then(Utf8Path::from_path)
                .map_or_else(|| root.clone(), Utf8Path::to_owned);
            io(&path, std::io::Error::other(error))
        })?;
        let Some(path) = Utf8Path::from_path(entry.path()) else {
            continue;
        };
        let Ok(relative) = path.strip_prefix(&root) else {
            continue;
        };
        if relative.as_str().is_empty() {
            continue;
        }
        let name = format!("{top}/{}", relative.as_str().replace('\\', "/"));
        let kind = entry.file_type();
        let metadata = entry.metadata().ok();
        let mut options = SimpleFileOptions::default().large_file(false);
        if let Some(time) = metadata
            .as_ref()
            .and_then(|metadata| metadata.modified().ok())
            .and_then(dos_time)
        {
            options = options.last_modified_time(time);
        }

        if kind.is_dir() {
            writer
                .add_directory(name, options)
                .map_err(|error| zipped(path, error))?;
        } else if kind.is_file() {
            let size = metadata.map_or(0, |metadata| metadata.len());
            total += size;
            if total > limit {
                return Err(Error::TooLarge { path: root, limit });
            }
            let method = if already_compressed(path) {
                CompressionMethod::Stored
            } else {
                CompressionMethod::Deflated
            };
            let contents = std::fs::read(path).map_err(|source| io(path, source))?;
            writer
                .start_file(
                    name,
                    options
                        .compression_method(method)
                        .large_file(size >= u64::from(u32::MAX)),
                )
                .map_err(|error| zipped(path, error))?;
            writer
                .write_all(&contents)
                .map_err(|source| io(path, source))?;
        }
        // A symbolic link, a socket, a device: not part of the project.
    }

    let finished = writer.finish().map_err(|error| zipped(&root, error))?;
    Ok(finished.into_inner())
}

/// A file's time as a zip entry records it: local civil time is what an
/// unzipping tool shows, but the server's zone is not the reader's, so UTC is
/// stored and is at least the same everywhere.
fn dos_time(time: SystemTime) -> Option<DateTime> {
    let seconds = time.duration_since(UNIX_EPOCH).ok()?.as_secs();
    let days = i64::try_from(seconds / 86_400).ok()?;
    let rest = seconds % 86_400;
    let (year, month, day) = civil_from_days(days);
    DateTime::from_date_and_time(
        u16::try_from(year).ok()?,
        month,
        day,
        u8::try_from(rest / 3600).ok()?,
        u8::try_from(rest % 3600 / 60).ok()?,
        u8::try_from(rest % 60).ok()?,
    )
    .ok()
}

/// Days since 1970-01-01 to a proleptic Gregorian date (Howard Hinnant's
/// `civil_from_days`).
fn civil_from_days(days: i64) -> (i64, u8, u8) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    // Both are in range by construction: a day of 1..=31, a month of 1..=12.
    (year, month as u8, day as u8)
}

/// The name an archive of `root` is offered under.
pub fn archive_name(root: &Utf8Path) -> String {
    let stem = root.file_name().unwrap_or("project");
    format!("{stem}.zip")
}

#[cfg(test)]
mod tests {
    use std::io::Read;

    use camino::Utf8PathBuf;

    use super::*;

    fn project() -> (tempfile::TempDir, Utf8PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().join("paper")).unwrap();
        std::fs::create_dir_all(root.join("images")).unwrap();
        std::fs::create_dir_all(root.join("build")).unwrap();
        std::fs::create_dir_all(root.join(".git/objects")).unwrap();
        std::fs::create_dir_all(root.join("chapters/build")).unwrap();
        std::fs::write(root.join("main.tex"), "\\documentclass{article}").unwrap();
        std::fs::write(root.join("images/cat.png"), [0x89, b'P', b'N', b'G']).unwrap();
        std::fs::write(root.join("build/main.pdf"), "%PDF").unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref").unwrap();
        std::fs::write(root.join(".latexmkrc"), "$pdf_mode = 1;").unwrap();
        std::fs::write(root.join("chapters/build/notes.tex"), "kept").unwrap();
        (dir, root)
    }

    fn names(bytes: Vec<u8>) -> Vec<String> {
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut names: Vec<String> = (0..archive.len())
            .map(|index| archive.by_index(index).unwrap().name().to_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn the_archive_holds_the_project_and_not_what_a_compile_or_a_tool_left() {
        let (_dir, root) = project();
        let names = names(zip_project(&root).unwrap());
        assert_eq!(
            names,
            vec![
                "paper/.latexmkrc",
                "paper/chapters/",
                "paper/chapters/build/",
                "paper/chapters/build/notes.tex",
                "paper/images/",
                "paper/images/cat.png",
                "paper/main.tex",
            ]
        );
    }

    #[test]
    fn the_contents_come_back_out() {
        let (_dir, root) = project();
        let bytes = zip_project(&root).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut text = String::new();
        archive
            .by_name("paper/main.tex")
            .unwrap()
            .read_to_string(&mut text)
            .unwrap();
        assert_eq!(text, "\\documentclass{article}");
    }

    #[test]
    fn a_project_too_large_is_refused_rather_than_cut_short() {
        let (_dir, root) = project();
        let error = zip_project_within(&root, 8).unwrap_err();
        assert_eq!(error.message_key(), "error-fs-too-large");
    }

    #[test]
    fn a_missing_folder_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().join("nothing")).unwrap();
        assert!(zip_project(&root).is_err());
    }

    #[test]
    fn days_become_dates() {
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(civil_from_days(20_437), (2025, 12, 15));
        assert_eq!(civil_from_days(11_016), (2000, 2, 29));
    }

    #[test]
    fn the_archive_is_named_after_the_folder() {
        assert_eq!(archive_name(Utf8Path::new("/work/paper")), "paper.zip");
    }
}
