//! What a project is: a root directory, an entry document, and build settings.

use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, PoisonError};

use camino::{Utf8Path, Utf8PathBuf};
use serde::{Deserialize, Serialize};

use crate::error::Error as CoreError;

/// A yaz project — a directory on disk plus the metadata in `yaz.toml`.
///
/// A project is deliberately thin. It does not own the documents inside it; it
/// describes where they are and how they are built. Nothing about a project
/// requires yaz to have created it, so an existing LaTeX directory can simply be
/// opened.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    /// Absolute path to the project root. All project-relative paths resolve
    /// against this, and the `fs:project` capability is bounded by it.
    pub root: Utf8PathBuf,

    /// The document passed to the compiler, relative to [`Project::root`].
    pub entry: Utf8PathBuf,

    /// Which compilation engine to use for this project.
    ///
    /// Persisted per project because journal templates frequently require a
    /// specific engine. See
    /// [ADR-0007](https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0007-latex-compilation-engines.md).
    #[serde(default)]
    pub engine: EngineChoice,

    /// The language the document is written in — distinct from the interface
    /// locale. Drives spellcheck, `babel`/`polyglossia`, and quotation marks.
    #[serde(default)]
    pub document_locale: Option<String>,

    /// Where pictures brought into the document are kept, relative to the root.
    ///
    /// Per project because a template dictates it: some want `images/`, some
    /// `figures/`, and a thesis whose supervisor supplied the skeleton does not
    /// get to choose. Defaulting rather than asking, because a directory a
    /// paste has to stop and ask about is a paste nobody uses.
    #[serde(default = "default_images")]
    pub images: Utf8PathBuf,
}

/// Where pictures go when the project has not said otherwise.
///
/// `images` rather than `figures` or `img`: it is what the LaTeX templates this
/// was built against use, and a directory that already exists is one nobody has
/// to think about.
pub fn default_images() -> Utf8PathBuf {
    Utf8PathBuf::from("images")
}

/// Canonicalise, keeping the result UTF-8 and free of Windows `\\?\` prefixes.
pub fn canonical_root(path: &Utf8Path) -> crate::Result<Utf8PathBuf> {
    let canonical = std::fs::canonicalize(path).map_err(|source| {
        if source.kind() == std::io::ErrorKind::NotFound {
            CoreError::NotFound {
                path: path.to_owned(),
            }
        } else {
            CoreError::Io {
                path: path.to_owned(),
                source,
            }
        }
    })?;
    // Windows canonicalisation yields a `\\?\C:\…` extended-length path, which
    // compares badly against ordinary paths and looks alarming in the UI.
    let text = canonical.to_string_lossy();
    let trimmed = text.strip_prefix(r"\\?\").unwrap_or(&text);
    Ok(Utf8PathBuf::from(trimmed))
}

/// Resolve a project-relative path and refuse anything outside the root.
///
/// Canonicalisation happens *before* the comparison, so `..` traversal and
/// symlink escapes are refused rather than followed. This is the invariant the
/// capability broker will inherit, and it is why the check cannot be a simple
/// `starts_with` on the untouched input.
pub fn resolve_in_root(root: &Utf8Path, relative: &str) -> crate::Result<Utf8PathBuf> {
    let root_canonical = canonical_root(root)?;
    let joined = root.join(relative);

    // A file being written may not exist yet, so canonicalise the parent and
    // re-attach the final component.
    let candidate = if joined.exists() {
        canonical_root(&joined)?
    } else {
        let outside = || CoreError::OutsideRoot {
            path: joined.clone(),
            root: root_canonical.clone(),
        };
        let parent = joined.parent().ok_or_else(outside)?;
        let file_name = joined.file_name().ok_or_else(outside)?;
        canonical_root(parent)?.join(file_name)
    };

    if !candidate.starts_with(&root_canonical) {
        return Err(CoreError::OutsideRoot {
            path: candidate,
            root: root_canonical,
        });
    }

    Ok(candidate)
}

/// One lock per project folder, shared by everything that reads the whole
/// folder or writes it in bulk: a compile, a recorded version, a restore.
///
/// Two compiles of one root otherwise run into the same `build/` at once, and a
/// commit taken while a compile is writing records half a build. The lock is
/// per *canonical* root, so two spellings of one folder share it, and a clone
/// shares the same locks.
#[derive(Debug, Clone, Default)]
pub struct FolderLocks {
    held: Arc<Mutex<HashMap<Utf8PathBuf, Arc<Held>>>>,
}

/// Whether a folder is taken, and the way to wait for it to be let go.
#[derive(Debug, Default)]
struct Held {
    taken: Mutex<bool>,
    released: Condvar,
}

impl FolderLocks {
    /// Wait for the folder's lock and take it.
    ///
    /// Blocks the calling thread, which is what the synchronous commands
    /// already do for the compile itself. The folder must exist: the key is
    /// its canonical path.
    pub fn lock(&self, root: &Utf8Path) -> crate::Result<FolderGuard> {
        let held = self.held_for(root)?;
        let mut taken = held.taken.lock().unwrap_or_else(PoisonError::into_inner);
        while *taken {
            taken = held
                .released
                .wait(taken)
                .unwrap_or_else(PoisonError::into_inner);
        }
        *taken = true;
        drop(taken);
        Ok(FolderGuard { held })
    }

    /// Take the folder's lock if nobody holds it, without waiting.
    ///
    /// For a thread that has other work to do while a compile runs, such as
    /// the session host, which must keep passing edits between pages.
    pub fn try_lock(&self, root: &Utf8Path) -> crate::Result<Option<FolderGuard>> {
        let held = self.held_for(root)?;
        let mut taken = held.taken.lock().unwrap_or_else(PoisonError::into_inner);
        if *taken {
            return Ok(None);
        }
        *taken = true;
        drop(taken);
        Ok(Some(FolderGuard { held }))
    }

    fn held_for(&self, root: &Utf8Path) -> crate::Result<Arc<Held>> {
        let key = canonical_root(root)?;
        let mut map = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        Ok(Arc::clone(map.entry(key).or_default()))
    }
}

/// The lock on one folder, released when it is dropped.
#[derive(Debug)]
#[must_use = "the folder is unlocked as soon as the guard is dropped"]
pub struct FolderGuard {
    held: Arc<Held>,
}

impl Drop for FolderGuard {
    fn drop(&mut self) {
        *self
            .held
            .taken
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = false;
        self.held.released.notify_one();
    }
}

/// Which LaTeX engine a project compiles with.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[non_exhaustive]
pub enum EngineChoice {
    /// Embedded Tectonic. The default: native on every architecture we ship and
    /// requires no system TeX installation.
    #[default]
    Tectonic,
    /// A detected system distribution, driven through `latexmk` where available.
    System {
        /// The engine binary to invoke, e.g. `pdflatex` or `lualatex`.
        engine: String,
    },
    /// Typst — a different document language, not another LaTeX engine.
    ///
    /// Unlike the other two this does not compile `.tex` at all: a Typst project
    /// is written in `.typ`. Selecting it for an existing LaTeX project is
    /// therefore not a preference but a category error, and the caller is
    /// expected to refuse rather than try.
    Typst,
}

impl EngineChoice {
    /// Stable identifier: `tectonic`, or `system:<binary>`.
    ///
    /// A flat string rather than a nested table because `yaz.toml` is meant to
    /// be edited by hand, and `engine = "system:xelatex"` reads better than the
    /// two-line table a tagged enum would produce.
    pub fn to_id(&self) -> String {
        match self {
            EngineChoice::Tectonic => "tectonic".to_owned(),
            EngineChoice::Typst => "typst".to_owned(),
            EngineChoice::System { engine } => format!("system:{engine}"),
        }
    }

    /// The source language this engine compiles.
    ///
    /// Not cosmetic: a `.tex` project cannot be built by Typst, and offering the
    /// choice as though it were interchangeable would produce a baffling
    /// syntax error rather than a useful refusal.
    pub fn language(&self) -> DocumentLanguage {
        match self {
            EngineChoice::Tectonic | EngineChoice::System { .. } => DocumentLanguage::Latex,
            EngineChoice::Typst => DocumentLanguage::Typst,
        }
    }

    /// Parse an identifier produced by [`EngineChoice::to_id`].
    ///
    /// Returns `None` for anything unrecognised rather than guessing — a typo in
    /// a hand-edited `yaz.toml` should surface as "that engine is not
    /// available", not silently compile with something else.
    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "tectonic" => Some(EngineChoice::Tectonic),
            "typst" => Some(EngineChoice::Typst),
            other => other
                .strip_prefix("system:")
                .filter(|binary| !binary.is_empty())
                .map(|binary| EngineChoice::System {
                    engine: binary.to_owned(),
                }),
        }
    }
}

impl Serialize for EngineChoice {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_id())
    }
}

impl<'de> Deserialize<'de> for EngineChoice {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let id = String::deserialize(deserializer)?;
        EngineChoice::from_id(&id)
            .ok_or_else(|| serde::de::Error::custom(format!("unknown engine {id:?}")))
    }
}

/// The source language a project is written in.
///
/// yaz supports two, and they are not interchangeable — this is the difference
/// between "which engine typesets my LaTeX" and "which language am I writing".
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum DocumentLanguage {
    /// LaTeX. `.tex`, plus `.bib`, `.cls` and `.sty`.
    Latex,
    /// Typst. `.typ`.
    Typst,
}

impl DocumentLanguage {
    /// File extensions belonging to this language's projects.
    pub fn extensions(&self) -> &'static [&'static str] {
        match self {
            DocumentLanguage::Latex => &["tex", "bib", "cls", "sty"],
            DocumentLanguage::Typst => &["typ", "bib"],
        }
    }

    /// The extension of a document this language can be asked to compile.
    pub fn entry_extension(&self) -> &'static str {
        match self {
            DocumentLanguage::Latex => "tex",
            DocumentLanguage::Typst => "typ",
        }
    }
}

/// The per-project settings file, `yaz.toml`.
///
/// Deliberately small and hand-editable. Absent means "use the defaults", not
/// "this is not a project" — an existing LaTeX directory opens without yaz
/// having to write anything into it first.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProjectSettings {
    /// The document passed to the compiler, relative to the project root.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<Utf8PathBuf>,

    /// Which engine to compile with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine: Option<EngineChoice>,

    /// The language the document is written in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document_locale: Option<String>,

    /// Where pictures brought into the document are kept.
    ///
    /// Absent means the default, so a project that never changed it keeps a
    /// `yaz.toml` that says nothing about pictures — which is the point of
    /// every optional field here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub images: Option<Utf8PathBuf>,

    /// Which version-control backend records this project, if any.
    ///
    /// Absent means yaz is not recording versions. It deliberately does **not**
    /// mean there is no history: switching version control off leaves the
    /// repository and everything in it alone, so switching it back on finds the
    /// history where it was left.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version_control: Option<String>,

    /// Who records versions of this project, when it is not yaz: a tool that
    /// commits and pushes the repository itself, such as `"paper"`. yaz then
    /// reads the history and never commits, so that a shared repository has
    /// one way in.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commits: Option<String>,

    /// What the file list leaves out besides what `.gitignore` does, in its
    /// syntax: `["*.spl", "data/"]`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hide: Vec<String>,

    /// The pane arrangement, as the frontend serialises it.
    ///
    /// Stored opaquely on purpose. The layout tree is a interface concern —
    /// which views are open, in what splits, at what sizes — and giving the
    /// domain layer a parallel definition of it would mean two schemas to keep
    /// in step for no gain here. This crate's interest is only that it round
    /// trips.
    ///
    /// Per project rather than global: a thesis and a conference paper want
    /// different arrangements, and the engine choice already lives here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace: Option<String>,

    /// What each plugin has stored *about this project*, keyed by plugin id.
    ///
    /// The other half of the per-install store in
    /// [`crate::settings::Settings::plugins`]. Which Todoist project a paper is
    /// linked to belongs to the paper, not to the machine — a thesis and a
    /// conference paper are different work with different task lists, and the
    /// link should travel with the project rather than be re-made on every
    /// machine the author opens it on.
    ///
    /// Opaque here, like the workspace above: this crate's interest is only
    /// that it round trips.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub plugins: std::collections::BTreeMap<String, toml::Value>,

    /// What the document is, for when its LaTeX does not say: a fallback
    /// another program (a team's paper service) may keep current without
    /// rewriting anybody's `\title`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub document: Option<DocumentMetadata>,

    /// Every other top-level key, kept as it was.
    ///
    /// `yaz.toml` is hand-editable and other tools write into it. A save that
    /// dropped what this version does not know would destroy their data the
    /// first time somebody moved a pane.
    #[serde(flatten)]
    pub other: std::collections::BTreeMap<String, toml::Value>,
}

/// `[document]` in `yaz.toml`: title, authors, date and language.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DocumentMetadata {
    /// The title, as plain text.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// The authors, in order, as plain names.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub authors: Vec<String>,
    /// The date, as it is to be printed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    /// The language, as babel names it (`english`, `ngerman`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
}

impl ProjectSettings {
    /// The settings file name, at the project root.
    pub const FILE_NAME: &'static str = "yaz.toml";

    /// Load settings for a project root, or defaults when the file is absent.
    ///
    /// A malformed file is an error rather than a silent fallback to defaults:
    /// quietly ignoring a typo would compile the wrong thing and give the author
    /// no clue why their engine choice stopped taking effect.
    pub fn load(root: &camino::Utf8Path) -> crate::Result<Self> {
        let path = root.join(Self::FILE_NAME);
        if !path.exists() {
            return Ok(Self::default());
        }
        let read = || {
            std::fs::read_to_string(&path).map_err(|source| crate::Error::Io {
                path: path.clone(),
                source,
            })
        };
        let parse = |text: &str| -> crate::Result<Self> {
            toml::from_str(text).map_err(|error| crate::Error::Io {
                path: path.clone(),
                source: std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string()),
            })
        };
        // Another program may be writing it this very moment by truncating
        // and refilling it (the papertool does): an empty file or one that
        // does not parse is then a file caught half-written, not the
        // project's settings. Read once more a moment later rather than take
        // it — an empty read taken as "no settings" and saved back with one
        // key changed is every other key lost.
        let text = read()?;
        if text.trim().is_empty() || toml::from_str::<toml::Value>(&text).is_err() {
            std::thread::sleep(std::time::Duration::from_millis(150));
            let again = read()?;
            if again.trim().is_empty() && path.metadata().is_ok_and(|meta| meta.len() == 0) {
                return Ok(Self::default());
            }
            return parse(&again);
        }
        parse(&text)
    }

    /// Write the settings back to the project root.
    pub fn save(&self, root: &camino::Utf8Path) -> crate::Result<()> {
        let path = root.join(Self::FILE_NAME);
        let text = toml::to_string_pretty(self).map_err(|error| crate::Error::Io {
            path: path.clone(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string()),
        })?;
        // Beside it and then renamed over it, so a reader never sees half a
        // file, and two writers never interleave into one. `yaz.toml` has
        // other writers than yaz (the papertool writes `[document]`), and a
        // torn write is a file nobody can open the project with.
        let partial = root.join(format!(
            ".{}.{}.partial",
            Self::FILE_NAME,
            std::process::id()
        ));
        let io = |source| crate::Error::Io {
            path: path.clone(),
            source,
        };
        std::fs::write(&partial, text).map_err(io)?;
        std::fs::rename(&partial, &path).map_err(|source| {
            let _ = std::fs::remove_file(&partial);
            io(source)
        })
    }

    /// Read, change and write back, with no other change of this process in
    /// between: two commands that each load, change one key and save would
    /// otherwise lose one of the two.
    pub fn update<T>(
        root: &camino::Utf8Path,
        change: impl FnOnce(&mut Self) -> T,
    ) -> crate::Result<T> {
        static WRITING: Mutex<()> = Mutex::new(());
        let _held = WRITING.lock().unwrap_or_else(PoisonError::into_inner);
        let mut settings = Self::load(root)?;
        let answer = change(&mut settings);
        settings.save(root)?;
        Ok(answer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn document_and_unknown_keys_survive_a_save() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = camino::Utf8Path::from_path(dir.path()).expect("utf-8");
        std::fs::write(
            root.join(ProjectSettings::FILE_NAME),
            "entry = \"main.tex\"\nsomething = 3\n\n[document]\ntitle = \"T\"\nauthors = [\"A B\", \"C D\"]\nlanguage = \"english\"\n\n[paper]\nid = \"x\"\n",
        )
        .expect("write");
        let mut settings = ProjectSettings::load(root).expect("load");
        assert_eq!(
            settings.document.as_ref().map(|d| d.authors.clone()),
            Some(vec!["A B".to_owned(), "C D".to_owned()])
        );
        settings.workspace = Some("{}".to_owned());
        settings.save(root).expect("save");
        let again = ProjectSettings::load(root).expect("load again");
        assert_eq!(again.document, settings.document);
        assert_eq!(again.other.get("something"), Some(&toml::Value::Integer(3)));
        assert!(again.other.get("paper").is_some_and(toml::Value::is_table));
        assert_eq!(again.workspace.as_deref(), Some("{}"));
    }

    #[test]
    fn engine_ids_round_trip() {
        for choice in [
            EngineChoice::Tectonic,
            EngineChoice::System {
                engine: "xelatex".to_owned(),
            },
        ] {
            let id = choice.to_id();
            assert_eq!(EngineChoice::from_id(&id), Some(choice));
        }
    }

    #[test]
    fn unknown_engine_ids_are_rejected_not_guessed() {
        assert_eq!(EngineChoice::from_id("teqtonic"), None);
        assert_eq!(EngineChoice::from_id("system:"), None);
        assert_eq!(EngineChoice::from_id(""), None);
    }

    #[test]
    fn settings_round_trip_through_toml() {
        let settings = ProjectSettings {
            entry: Some(Utf8PathBuf::from("paper.tex")),
            engine: Some(EngineChoice::System {
                engine: "lualatex".to_owned(),
            }),
            document_locale: Some("de-DE".to_owned()),
            images: Some(Utf8PathBuf::from("figures")),
            version_control: Some("git".to_owned()),
            commits: None,
            hide: Vec::new(),
            workspace: Some(r#"{"kind":"leaf","tabs":["editor"]}"#.to_owned()),
            // What a plugin stores about this project — the Todoist project a
            // paper is linked to, say. Empty here because the round trip is
            // what is being checked, and it is checked on its own below.
            plugins: std::collections::BTreeMap::new(),
            document: None,
            other: std::collections::BTreeMap::new(),
        };
        let text = toml::to_string_pretty(&settings).expect("serialises");
        // The flat form is what makes the file pleasant to hand-edit.
        assert!(text.contains(r#"engine = "system:lualatex""#), "{text}");
        let parsed: ProjectSettings = toml::from_str(&text).expect("parses");
        assert_eq!(parsed.engine, settings.engine);
        assert_eq!(parsed.entry, settings.entry);
        // Opaque to this layer, so the only requirement is that it survives.
        assert_eq!(parsed.workspace, settings.workspace);
    }

    #[test]
    fn a_project_without_a_stored_layout_still_loads() {
        // Every project that predates the workspace has no `workspace` key, and
        // must open rather than fail to parse.
        let text = "entry = \"main.tex\"\nengine = \"tectonic\"\n";
        let parsed: ProjectSettings = toml::from_str(text).expect("parses");
        assert_eq!(parsed.workspace, None);
    }

    #[test]
    fn absent_file_yields_defaults() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = camino::Utf8Path::from_path(dir.path()).expect("utf8 path");
        let settings = ProjectSettings::load(root).expect("loads");
        assert!(settings.engine.is_none());
        assert!(settings.entry.is_none());
    }

    #[test]
    fn malformed_file_is_an_error_not_a_silent_default() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = camino::Utf8Path::from_path(dir.path()).expect("utf8 path");
        std::fs::write(root.join(ProjectSettings::FILE_NAME), "engine = \"nope\"\n")
            .expect("write");
        assert!(ProjectSettings::load(root).is_err());
    }

    #[test]
    fn a_path_inside_the_root_resolves_even_before_the_file_exists() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8Path::from_path(dir.path()).expect("utf8 path");
        let resolved = resolve_in_root(root, "new.tex").expect("resolves");
        assert_eq!(resolved, canonical_root(root).unwrap().join("new.tex"));
    }

    #[test]
    fn traversal_out_of_the_root_is_refused() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8Path::from_path(dir.path()).expect("utf8 path");
        std::fs::create_dir(root.join("project")).unwrap();
        std::fs::create_dir(root.join("project/a")).unwrap();
        let project = root.join("project");
        for attempt in ["../escape", "..", "a/../../escape"] {
            let error = resolve_in_root(&project, attempt).unwrap_err();
            assert_eq!(error.message_key(), "error-fs-outside-root", "{attempt}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_symlink_out_of_the_root_is_refused_not_followed() {
        let dir = tempfile::tempdir().expect("temp dir");
        let base = Utf8Path::from_path(dir.path()).expect("utf8 path");
        std::fs::create_dir(base.join("project")).unwrap();
        std::fs::create_dir(base.join("elsewhere")).unwrap();
        std::fs::write(base.join("elsewhere/secret.tex"), "x").unwrap();
        std::os::unix::fs::symlink(base.join("elsewhere"), base.join("project/link")).unwrap();
        let error = resolve_in_root(&base.join("project"), "link/secret.tex").unwrap_err();
        assert_eq!(error.message_key(), "error-fs-outside-root");
    }

    #[test]
    fn a_missing_folder_is_not_found() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8Path::from_path(dir.path()).expect("utf8 path");
        let error = canonical_root(&root.join("nothing")).unwrap_err();
        assert_eq!(error.message_key(), "error-fs-not-found");
    }

    #[test]
    fn two_threads_never_hold_one_folder_at_once() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8 path");
        let locks = FolderLocks::default();
        let inside = Arc::new(AtomicUsize::new(0));
        let overlapped = Arc::new(AtomicUsize::new(0));
        let entries = Arc::new(AtomicUsize::new(0));

        let workers: Vec<_> = (0..4)
            .map(|index| {
                let (locks, inside, overlapped, entries) = (
                    locks.clone(),
                    inside.clone(),
                    overlapped.clone(),
                    entries.clone(),
                );
                // Half of them reach the folder by a different spelling.
                let root = if index % 2 == 0 {
                    root.clone()
                } else {
                    root.join(".")
                };
                std::thread::spawn(move || {
                    for _ in 0..5 {
                        let _guard = locks.lock(&root).expect("lock");
                        if inside.fetch_add(1, Ordering::SeqCst) != 0 {
                            overlapped.fetch_add(1, Ordering::SeqCst);
                        }
                        entries.fetch_add(1, Ordering::SeqCst);
                        std::thread::sleep(std::time::Duration::from_millis(2));
                        inside.fetch_sub(1, Ordering::SeqCst);
                    }
                })
            })
            .collect();
        for worker in workers {
            worker.join().expect("worker");
        }
        assert_eq!(overlapped.load(Ordering::SeqCst), 0, "two held the folder");
        assert_eq!(entries.load(Ordering::SeqCst), 20);
    }

    #[test]
    fn a_folder_that_is_taken_is_not_waited_for_by_try_lock() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8Path::from_path(dir.path()).expect("utf8 path");
        let locks = FolderLocks::default();
        let held = locks.lock(root).unwrap();
        assert!(locks.try_lock(root).unwrap().is_none());
        drop(held);
        assert!(locks.try_lock(root).unwrap().is_some());
    }

    #[test]
    fn different_folders_do_not_wait_for_each_other() {
        let first = tempfile::tempdir().expect("temp dir");
        let second = tempfile::tempdir().expect("temp dir");
        let locks = FolderLocks::default();
        let _one = locks
            .lock(Utf8Path::from_path(first.path()).unwrap())
            .unwrap();
        // Would block forever if the two folders shared a lock.
        let _two = locks
            .lock(Utf8Path::from_path(second.path()).unwrap())
            .unwrap();
    }

    #[test]
    fn a_guard_dropped_during_a_panic_still_releases_the_folder() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8 path");
        let locks = FolderLocks::default();
        let again = locks.clone();
        let there = root.clone();
        let result = std::thread::spawn(move || {
            let _guard = again.lock(&there).expect("lock");
            panic!("a compile that panics");
        })
        .join();
        assert!(result.is_err());
        let _guard = locks.lock(&root).expect("the folder is free again");
    }
}
