//! The Tauri command surface.
//!
//! Thin wiring only: these translate between the frontend's DTOs and the domain
//! crates, and hold no logic of their own ([ADR-0017]).
//!
//! Every one of them is a privileged operation. The frontend has no filesystem
//! access of its own, and neither will plugins — the Rust process is the
//! security boundary ([ADR-0006]). The path handling here is the first sketch of
//! what the capability broker will enforce properly in phase 3: everything is
//! canonicalised and checked against the project root *before* it is used.
//!
//! [ADR-0017]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0017-repository-layout.md
//! [ADR-0006]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md

use camino::{Utf8Path, Utf8PathBuf};
use serde::Serialize;
use yaz_compile::{CompileEngine, SystemEngine};
use yaz_core::project::{EngineChoice, Project, ProjectSettings};

/// Errors crossing the IPC boundary.
///
/// Carries a message key rather than English prose so the frontend renders it in
/// the active locale ([ADR-0011]). The `detail` is diagnostic text for a log or
/// a disclosure triangle, never the primary message shown to a user.
///
/// [ADR-0011]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0011-localisation.md
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    message_key: String,
    detail: String,
}

impl From<yaz_core::Error> for CommandError {
    fn from(error: yaz_core::Error) -> Self {
        Self {
            message_key: error.message_key().to_owned(),
            detail: error.to_string(),
        }
    }
}

impl CommandError {
    /// The message key the frontend resolves against the active locale.
    ///
    /// Test-only: production code serialises the whole struct across IPC rather
    /// than reading the key back, so a non-test accessor would be dead code and
    /// CI denies warnings.
    #[cfg(test)]
    pub(crate) fn message_key(&self) -> &str {
        &self.message_key
    }

    pub(crate) fn new(message_key: &str, detail: impl std::fmt::Display) -> Self {
        Self {
            message_key: message_key.to_owned(),
            detail: detail.to_string(),
        }
    }
}

pub(crate) type Result<T> = std::result::Result<T, CommandError>;

/// A file inside the open project.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFile {
    relative_path: String,
    is_entry: bool,
    /// What sort of file it is, for its icon and whether it is dimmed.
    kind: FileKind,
    /// Left out by `.gitignore` or by `hide` in `yaz.toml`: the list hides it
    /// unless asked to show it.
    ignored: bool,
}

/// Whether a name can be used for a file or folder inside a project.
///
/// One component, not a path: renaming is renaming, and a "rename" that
/// accepted `../../elsewhere` would be a move dressed as one. The root guard
/// would refuse it anyway — this refuses it with an error that says what is
/// actually wrong.
///
/// The reserved Windows device names are in here because a file called `con`
/// cannot be created, deleted or opened by ordinary means once something has
/// talked the shell into making one.
fn check_name(name: &str) -> Result<()> {
    const RESERVED: [&str; 22] = [
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
        "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];

    if name.is_empty() || name == "." || name == ".." {
        return Err(CommandError::new("error-fs-bad-name", name));
    }
    if name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err(CommandError::new("error-fs-bad-name", name));
    }
    // Trailing dots and spaces are silently trimmed by Windows, so a file
    // created as `notes ` is a file nothing can then address by that name.
    if name.ends_with('.') || name.ends_with(' ') || name.starts_with(' ') {
        return Err(CommandError::new("error-fs-bad-name", name));
    }
    let stem = name.split('.').next().unwrap_or(name).to_ascii_lowercase();
    if RESERVED.contains(&stem.as_str()) {
        return Err(CommandError::new("error-fs-bad-name", name));
    }
    Ok(())
}

/// Create a folder inside the project.
///
/// Parents are created with it: somebody typing `chapters/appendix` into a new
/// folder prompt means both, and refusing because the first does not exist yet
/// would be pedantry rather than safety. Every component is still checked, and
/// the whole path still has to land inside the root.
#[tauri::command]
pub fn create_directory(root: String, relative_path: String) -> Result<()> {
    for component in relative_path.split('/') {
        check_name(component)?;
    }
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    if path.exists() {
        return Err(CommandError::new("error-fs-exists", &path));
    }
    std::fs::create_dir_all(&path)
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Create an empty file inside the project.
#[tauri::command]
pub fn create_file(root: String, relative_path: String) -> Result<()> {
    for component in relative_path.split('/') {
        check_name(component)?;
    }
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    if path.exists() {
        return Err(CommandError::new("error-fs-exists", &path));
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| CommandError::new("error-fs-io", format!("{parent}: {error}")))?;
    }
    std::fs::write(&path, "")
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Rename a file or folder, in place.
///
/// `name` is the new final component and nothing else, so this cannot move
/// anything between folders. Both ends are resolved against the root regardless,
/// because a guard that only runs on the input you thought about is not a guard.
#[tauri::command]
pub fn rename_entry(root: String, relative_path: String, name: String) -> Result<()> {
    check_name(&name)?;
    let from = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    if !from.exists() {
        return Err(CommandError::new("error-fs-not-found", &from));
    }

    let cut = relative_path.rfind('/');
    let target = match cut {
        Some(at) => format!("{}/{name}", &relative_path[..at]),
        None => name.clone(),
    };
    let to = resolve_in_root(Utf8Path::new(&root), &target)?;

    // A case-only rename is a real rename — `Bild.png` to `bild.png` — and on
    // Windows the destination "already exists" because the filesystem does not
    // distinguish them. Comparing the resolved paths lets that through while
    // still refusing a rename onto a different file.
    if to.exists() && to != from {
        return Err(CommandError::new("error-fs-exists", &to));
    }
    std::fs::rename(&from, &to)
        .map_err(|error| CommandError::new("error-fs-io", format!("{from} -> {to}: {error}")))
}

/// Send a file or folder to the system's recycle bin.
///
/// The recycle bin rather than an unlink, and that is the whole design of this
/// command. A file list with a delete on its right-click menu will eventually
/// be right-clicked on the wrong row, and the difference between "undo it from
/// the bin" and "restore last night's backup" is the difference between an
/// annoyance and a lost afternoon. `trash` does this through the shell on
/// Windows, which is the same operation Explorer performs — so it lands where
/// the user already knows to look for it.
///
/// The project root itself is refused: deleting the thing you are working in
/// from inside it leaves the window pointing at nothing.
#[tauri::command]
pub fn delete_entry(root: String, relative_path: String) -> Result<()> {
    let root_canonical = canonical_root(Utf8Path::new(&root))?;
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    if path == root_canonical {
        return Err(CommandError::new("error-fs-delete-root", &path));
    }
    if !path.exists() {
        return Err(CommandError::new("error-fs-not-found", &path));
    }
    trash::delete(path.as_std_path())
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// What a file is, as far as a file list needs to care.
///
/// Coarse on purpose. The list draws one icon per kind and dims one of them,
/// so a distinction that changes neither is a distinction that costs a variant
/// and buys nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum FileKind {
    /// A LaTeX source.
    Tex,
    /// A bibliography.
    Bib,
    /// A class or package.
    Style,
    /// A compiled document.
    Pdf,
    Image,
    /// Something a compile produced and a compile can produce again.
    ///
    /// One kind for the lot. There are thirty extensions here and nobody has
    /// ever wanted to tell an `.fdb_latexmk` from an `.fls` in a file list —
    /// what they want is for both to stop competing with the two files they
    /// are actually working on.
    Build,
    Other,
}

/// Extensions a LaTeX run leaves behind.
///
/// The list is long because the toolchain is: glossaries, biblatex, beamer and
/// `latexmk` each write their own. A missing entry is not a failure, only a
/// file that stays as prominent as the source beside it.
const BUILD_EXTENSIONS: &[&str] = &[
    "acn",
    "acr",
    "alg",
    "aux",
    "auxlock",
    "bbl",
    "bcf",
    "blg",
    "dvi",
    "fdb_latexmk",
    "figlist",
    "fls",
    "glg",
    "glo",
    "gls",
    "glsdefs",
    "idx",
    "ilg",
    "ind",
    "ist",
    "lof",
    "log",
    "lot",
    "nav",
    "out",
    "run",
    "snm",
    "synctex",
    "toc",
    "vrb",
    "xdv",
];

/// Extensions that are pictures.
const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "svg", "eps", "tif", "tiff", "webp", "bmp",
];

impl FileKind {
    /// Classify by name.
    ///
    /// By the final extension, with one exception: `main.synctex.gz` is a
    /// build artefact whose extension is `gz`, and a compressed archive that
    /// happens to be one is not something to show as a generic file.
    fn of(name: &str) -> Self {
        let lower = name.to_ascii_lowercase();
        let stripped = lower.strip_suffix(".gz").unwrap_or(&lower);
        let extension = stripped.rsplit_once('.').map(|(_, ext)| ext).unwrap_or("");

        match extension {
            "tex" => FileKind::Tex,
            "bib" => FileKind::Bib,
            "cls" | "sty" | "clo" | "def" => FileKind::Style,
            "pdf" => FileKind::Pdf,
            _ if IMAGE_EXTENSIONS.contains(&extension) => FileKind::Image,
            _ if BUILD_EXTENSIONS.contains(&extension) => FileKind::Build,
            _ => FileKind::Other,
        }
    }
}

/// The open project as the frontend sees it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    /// Every folder in the project, including the ones holding nothing.
    directories: Vec<String>,
    /// The folders `.gitignore` or `hide` leave out, with everything in them.
    ignored_directories: Vec<String>,
    root: String,
    entry: String,
    files: Vec<ProjectFile>,
}

/// The outcome of a compile.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    succeeded: bool,
    pdf_path: Option<String>,
    /// The SyncTeX database, which is what makes a click in the PDF findable
    /// in the source.
    synctex_path: Option<String>,
    diagnostics: Vec<yaz_compile::diagnostics::Diagnostic>,
    engine_id: String,
    elapsed_ms: u128,
}

/// Resolve a project-relative path and refuse anything outside the root.
///
/// The check itself is [`yaz_core::project::resolve_in_root`], which is also
/// what the session host writes through; this only maps its error.
fn resolve_in_root(root: &Utf8Path, relative: &str) -> Result<Utf8PathBuf> {
    Ok(yaz_core::project::resolve_in_root(root, relative)?)
}

/// Canonicalise, keeping the result UTF-8 and free of Windows `\\?\` prefixes.
pub(crate) fn canonical_root(path: &Utf8Path) -> Result<Utf8PathBuf> {
    Ok(yaz_core::project::canonical_root(path)?)
}

/// Open a directory as a project and list its LaTeX sources.
#[tauri::command]
pub fn open_project(root: String) -> Result<ProjectInfo> {
    let root = canonical_root(Utf8Path::new(&root))?;
    let info = scan_project(&root);

    // Recorded here rather than in the frontend: this is the one place
    // that knows the open succeeded and knows the canonical root.
    remember_project(&root);

    Ok(info)
}

/// List what is in a project folder, and pick its entry document.
///
/// Apart from [`open_project`] because opening a project also records it as
/// the most recent one, and a question about the folder — where did the last
/// build go — is not an opening.
fn scan_project(root: &Utf8Path) -> ProjectInfo {
    // Everything, not only the sources.
    //
    // A real project has images the author wants to see, a `.bib` they open,
    // and a compiled PDF they double-click. Showing four extensions and
    // hiding the rest meant the file list disagreed with the folder, and the
    // author had to keep a file manager open beside it.
    //
    // What is *shown* is then the interface's decision — dotfolders, build
    // artefacts and unfamiliar formats each have a switch — and a decision
    // like that belongs where it can be changed without a recompile.
    // Folders are collected alongside, because an empty one is still a folder.
    // The interface builds its tree from the paths it is given, so a folder
    // with nothing in it would simply not exist there — and "New folder" would
    // create something that vanished the moment the list refreshed.
    let mut directories: Vec<String> = Vec::new();
    let mut files: Vec<String> = Vec::new();

    for entry in walkdir::WalkDir::new(root.as_std_path())
        .max_depth(8)
        .into_iter()
        .filter_entry(|entry| {
            // `.git` and `node_modules` are excluded here rather than in the
            // interface because they are not a preference: they hold tens of
            // thousands of files, walking them is slow, and nobody has ever
            // wanted to browse either from a LaTeX editor. Every other dotted
            // folder is a real choice and is left to the switch.
            let name = entry.file_name().to_string_lossy();
            !(name == ".git" || name == "node_modules")
        })
        .filter_map(std::result::Result::ok)
    {
        let is_dir = entry.file_type().is_dir();
        if !is_dir && !entry.file_type().is_file() {
            continue;
        }
        let Ok(path) = Utf8PathBuf::from_path_buf(entry.into_path()) else {
            continue;
        };
        let Ok(relative) = path.strip_prefix(root) else {
            continue;
        };
        // The root itself is the project, not a folder inside it.
        if relative.as_str().is_empty() {
            continue;
        }
        let relative = relative.as_str().replace('\\', "/");
        if is_dir {
            directories.push(relative);
        } else {
            files.push(relative);
        }
    }

    files.sort();
    directories.sort();
    let left_out = left_out(root, &files, &directories);

    // Entry heuristic, deliberately dumb for now: main.tex, else the first .tex.
    // Phase 4 replaces this with the \documentclass scan in yaz-latex, which can
    // tell a root document from an \input fragment.
    let entry = files
        .iter()
        .find(|f| f.as_str() == "main.tex")
        .or_else(|| files.iter().find(|f| f.ends_with(".tex")))
        .cloned()
        .unwrap_or_default();

    ProjectInfo {
        root: root.to_string(),
        entry: entry.clone(),
        ignored_directories: directories
            .iter()
            .filter(|path| !left_out.kept.contains(path.as_str()))
            .cloned()
            .collect(),
        directories,
        files: files
            .into_iter()
            .map(|relative_path| ProjectFile {
                is_entry: relative_path == entry,
                kind: FileKind::of(&relative_path),
                ignored: left_out.any && !left_out.kept.contains(relative_path.as_str()),
                relative_path,
            })
            .collect(),
    }
}

/// What the file list leaves out unless asked: the paths that remain once
/// `.gitignore` (in every folder, with `.git/info/exclude`) and `hide` in
/// `yaz.toml` have had their say.
struct LeftOut {
    /// Whether anything says to leave anything out at all.
    any: bool,
    /// Every path, file or folder, that stays.
    kept: std::collections::HashSet<String>,
}

fn left_out(root: &Utf8Path, files: &[String], directories: &[String]) -> LeftOut {
    let hide = ProjectSettings::load(root)
        .map(|settings| settings.hide)
        .unwrap_or_default();
    let ignores = files
        .iter()
        .any(|path| path == ".gitignore" || path.ends_with("/.gitignore"))
        || root.join(".git/info/exclude").is_file();
    let mut kept = std::collections::HashSet::new();
    if !ignores && hide.is_empty() {
        // Nothing to ask, so not a second walk of the folder.
        kept.extend(files.iter().cloned());
        kept.extend(directories.iter().cloned());
        return LeftOut { any: false, kept };
    }

    // `hide` is in `.gitignore`'s own syntax, anchored at the project.
    let mut builder = ignore::gitignore::GitignoreBuilder::new(root.as_std_path());
    for line in &hide {
        if let Err(error) = builder.add_line(None, line) {
            tracing::warn!(%line, %error, "a `hide` pattern in yaz.toml is not one");
        }
    }
    let hidden = builder
        .build()
        .unwrap_or_else(|_| ignore::gitignore::Gitignore::empty());

    let walk = ignore::WalkBuilder::new(root.as_std_path())
        .standard_filters(false)
        .git_ignore(true)
        .git_exclude(true)
        // A folder that is not a repository yet still means its `.gitignore`.
        .require_git(false)
        .max_depth(Some(8))
        .filter_entry(move |entry| {
            let name = entry.file_name().to_string_lossy();
            if name == ".git" || name == "node_modules" {
                return false;
            }
            let is_dir = entry.file_type().is_some_and(|kind| kind.is_dir());
            !hidden
                .matched_path_or_any_parents(entry.path(), is_dir)
                .is_ignore()
        })
        .build();
    for entry in walk.filter_map(std::result::Result::ok) {
        let Ok(path) = Utf8PathBuf::from_path_buf(entry.into_path()) else {
            continue;
        };
        if let Ok(relative) = path.strip_prefix(root)
            && !relative.as_str().is_empty()
        {
            kept.insert(relative.as_str().replace('\\', "/"));
        }
    }
    LeftOut { any: true, kept }
}

/// Create a project directory, its folders, and a document that compiles.
///
/// # Why the boilerplate lives here
///
/// The same reason every other write does: the frontend has no filesystem
/// ([ADR-0006]). There is a second reason worth naming — what a new project
/// contains is a decision about LaTeX, and the side of the boundary that knows
/// LaTeX is this one.
///
/// # What it makes
///
/// `images/` and `build/` exist from the start rather than appearing the first
/// time something needs them. A folder that appears when you paste a picture is
/// a folder you did not know to put anything in, and an empty `build/` is what
/// tells somebody where the output will go before they have compiled anything.
///
/// The document is a real one: it sets a language, loads the packages a paper
/// uses in its first hour, and has a section with a sentence in it. A `main.tex`
/// holding a `\documentclass` and an empty `document` compiles to a blank page,
/// which teaches nobody anything and is the first thing they delete.
///
/// [ADR-0006]: https://github.com/texyaz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md
///
/// # Numbered folders
///
/// With `layout` `"numbered"` a document that is not slides is laid out in the
/// same numbered folders in every project ([`NUMBERED_FOLDERS`]): somebody with
/// ten papers finds the tables of each in `30_tables`, and the top of the
/// folder holds only what is compiled. The gaps of ten leave room for a folder
/// nobody planned without renumbering the others. Slides keep the plain layout;
/// a talk has no tables, appendices or submission package to sort.
#[tauri::command]
pub fn create_project(
    parent: String,
    name: String,
    kind: String,
    layout: Option<String>,
) -> Result<ProjectInfo> {
    check_name(&name)?;

    let parent = canonical_root(Utf8Path::new(&parent))?;
    let root = parent.join(&name);
    if root.exists() {
        return Err(CommandError::new("error-fs-exists", &root));
    }

    let class = DocumentKind::parse(&kind)?;
    let numbered = match layout.as_deref() {
        None | Some("plain") => false,
        Some("numbered") => class != DocumentKind::Beamer,
        Some(other) => return Err(CommandError::new("error-project-unknown-layout", other)),
    };

    let write = |relative: &str, text: &str| -> Result<()> {
        let path = root.join(relative);
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)
                .map_err(|error| CommandError::new("error-fs-io", format!("{folder}: {error}")))?;
        }
        std::fs::write(&path, text)
            .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
    };

    let folders: &[&str] = if numbered {
        &NUMBERED_FOLDERS
    } else {
        &["images", "build"]
    };
    for folder in folders {
        let path = root.join(folder);
        std::fs::create_dir_all(&path)
            .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))?;
    }

    if numbered {
        for (relative, text) in class.numbered(&name) {
            write(relative, &text)?;
        }
    } else {
        write("main.tex", &class.document(&name))?;
    }

    open_project(root.to_string())
}

/// The folders of a numbered project, in the order they are listed.
///
/// What goes where: `00_meta` title, authors, abstract, highlights and letters;
/// `10_sections` the text; `20_figures` pictures and the files that draw them;
/// `30_tables` tables; `40_data` data and the scripts that read it;
/// `50_literature` the bibliography and source checks; `60_style` classes,
/// styles, the preamble and macros; `90_submission` what goes to a journal.
const NUMBERED_FOLDERS: [&str; 9] = [
    "00_meta",
    "10_sections",
    "20_figures",
    "30_tables",
    "40_data",
    "50_literature",
    "60_style",
    "90_submission",
    "build",
];

/// What a numbered project needs so a class or `.bst` in `60_style` is found.
///
/// `latexmk` reads this from the folder it runs in, which is the project.
const NUMBERED_LATEXMKRC: &str =
    "# Classes, styles and packages kept in 60_style are found from here.
ensure_path('TEXINPUTS', './60_style//');
ensure_path('BSTINPUTS', './60_style//');
";

/// The packages a paper uses in its first hour, for a numbered project.
const NUMBERED_PREAMBLE: &str = r#"\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[english]{babel}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{hyperref}

% Pictures brought into the document are kept here.
\graphicspath{{20_figures/}}
"#;

/// Build output and LaTeX's working files, for a numbered project.
const NUMBERED_GITIGNORE: &str = "build/
*.aux
*.log
*.out
*.toc
*.fls
*.fdb_latexmk
*.synctex.gz
*.bbl
*.blg
*.bcf
*.run.xml
";

/// The kinds of document the wizard offers.
///
/// The standard classes and only those. A class that is not installed produces
/// a project that does not compile, and yaz cannot know what is installed
/// without reading the TeX tree — the same line [ADR-0023] draws for the
/// preview.
///
/// [ADR-0023]: https://github.com/texyaz/yaz/blob/main/docs/adr/0023-latex-vocabulary-boundary.md
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DocumentKind {
    Article,
    Report,
    Book,
    Beamer,
}

/// A paper: `\section` is its top level and it has no chapters.
const ARTICLE: &str = r#"\documentclass[a4paper,11pt]{article}

\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[english]{babel}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{hyperref}

% Pictures brought into the document are kept here.
\graphicspath{{images/}}

\title{TITLE}
\author{}
\date{\today}

\begin{document}

\maketitle

\section{Introduction}
\label{sec:introduction}

Replace this with the first thing you have to say.

\end{document}
"#;

/// A longer piece: chapters, and a contents list worth printing.
const REPORT: &str = r#"\documentclass[a4paper,11pt]{CLASS}

\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage[english]{babel}
\usepackage{graphicx}
\usepackage{booktabs}
\usepackage{hyperref}

% Pictures brought into the document are kept here.
\graphicspath{{images/}}

\title{TITLE}
\author{}
\date{\today}

\begin{document}

\maketitle
\tableofcontents

\chapter{Introduction}
\label{ch:introduction}

Replace this with the first thing you have to say.

\section{Background}
\label{sec:background}

And a section beneath it.

\end{document}
"#;

/// Slides. A different shape of document, so a different skeleton.
const BEAMER: &str = r#"\documentclass[aspectratio=169]{beamer}

\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{graphicx}

% Pictures brought into the document are kept here.
\graphicspath{{images/}}

\title{TITLE}
\author{}
\date{\today}

\begin{document}

\frame{\titlepage}

\begin{frame}{Overview}
  \begin{itemize}
    \item The first thing you have to say.
  \end{itemize}
\end{frame}

\end{document}
"#;

impl DocumentKind {
    fn parse(kind: &str) -> Result<Self> {
        match kind {
            "article" => Ok(Self::Article),
            "report" => Ok(Self::Report),
            "book" => Ok(Self::Book),
            "beamer" => Ok(Self::Beamer),
            other => Err(CommandError::new("error-project-unknown-kind", other)),
        }
    }

    /// The files of a numbered project of this kind, titled after the folder.
    ///
    /// `main.tex` only puts the pieces together, so it reads as the paper's
    /// table of contents and is the one file at the top worth opening.
    fn numbered(self, title: &str) -> Vec<(&'static str, String)> {
        let class = self.class();
        let chapters = matches!(self, Self::Report | Self::Book);
        let mut main = format!(
            "\\documentclass[a4paper,11pt]{{{class}}}\n\n\\input{{60_style/preamble}}\n\\input{{00_meta/metadata}}\n\n\\begin{{document}}\n\n\\maketitle\n"
        );
        if self == Self::Article {
            main.push_str("\\input{00_meta/abstract}\n");
        }
        if chapters {
            main.push_str("\\tableofcontents\n");
        }
        main.push_str(
            "\n\\input{10_sections/01_introduction}\n\n% \\bibliographystyle{plain}\n% \\bibliography{50_literature/literature}\n\n\\end{document}\n",
        );
        let introduction = if chapters {
            "\\chapter{Introduction}\n\\label{ch:introduction}\n\nReplace this with the first thing you have to say.\n"
        } else {
            "\\section{Introduction}\n\\label{sec:introduction}\n\nReplace this with the first thing you have to say.\n"
        };
        let mut files = vec![
            ("main.tex", main),
            ("latexmkrc", NUMBERED_LATEXMKRC.to_owned()),
            (".gitignore", NUMBERED_GITIGNORE.to_owned()),
            ("60_style/preamble.tex", NUMBERED_PREAMBLE.to_owned()),
            (
                "00_meta/metadata.tex",
                format!("\\title{{{}}}\n\\author{{}}\n\\date{{\\today}}\n", escape_tex(title)),
            ),
            ("10_sections/01_introduction.tex", introduction.to_owned()),
            (
                "50_literature/literature.bib",
                "% The bibliography. Uncomment \\bibliography in main.tex once it holds an entry.\n".to_owned(),
            ),
        ];
        if self == Self::Article {
            files.push((
                "00_meta/abstract.tex",
                "\\begin{abstract}\nWhat the paper found, in a paragraph.\n\\end{abstract}\n"
                    .to_owned(),
            ));
        }
        files
    }

    /// The name of the LaTeX class this kind is.
    fn class(self) -> &'static str {
        match self {
            Self::Article => "article",
            Self::Report => "report",
            Self::Book => "book",
            Self::Beamer => "beamer",
        }
    }

    /// The document this kind starts from, titled after the folder.
    fn document(self, title: &str) -> String {
        let skeleton = match self {
            Self::Article => ARTICLE,
            Self::Report | Self::Book => REPORT,
            Self::Beamer => BEAMER,
        };
        skeleton
            .replace("CLASS", self.class())
            .replace("TITLE", &escape_tex(title))
    }
}

/// Make a folder name safe to drop into `\title`.
///
/// `Kosten & Nutzen` is an ordinary thing to call a project and `&` is an
/// alignment character, so without this the first compile fails on the title of
/// the document the wizard has just written.
fn escape_tex(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' | '%' | '$' | '#' | '_' | '{' | '}' => {
                escaped.push('\\');
                escaped.push(character);
            }
            '~' => escaped.push_str("\\textasciitilde{}"),
            '^' => escaped.push_str("\\textasciicircum{}"),
            '\\' => escaped.push_str("\\textbackslash{}"),
            _ => escaped.push(character),
        }
    }
    escaped
}

/// Read a project-relative file as text.
#[tauri::command]
pub fn read_file(root: String, relative_path: String) -> Result<String> {
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    std::fs::read_to_string(&path)
        .map_err(|error| CommandError::new("error-fs-undecodable", format!("{path}: {error}")))
}

/// Read a project-relative file as bytes.
///
/// For the things that are not text: a PDF the author wants to look at, an
/// image a figure includes. Scoped to the project root like every other
/// project read, because the alternative — composing a path in the webview and
/// handing it to an unscoped reader — would put the boundary in the wrong
/// process (ADR-0006).
#[tauri::command]
///
/// The bytes cross as bytes: a raw IPC response on the desktop, a binary body
/// over the web, never a JSON array of numbers four times their size.
pub fn read_project_bytes(root: String, relative_path: String) -> Result<tauri::ipc::Response> {
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    std::fs::read(&path)
        .map(tauri::ipc::Response::new)
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Write a project-relative file as bytes.
///
/// For the things that are not text: an image a plugin captured, a figure it
/// generated. Scoped to the project root exactly as the text write is, because
/// "which file may this touch" is not a question the webview gets to answer
/// ([ADR-0006]).
///
/// [ADR-0006]: https://github.com/texyaz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md
///
/// The contents are the request's raw body and the two paths are headers,
/// `yaz-root` and `yaz-path`, each percent-encoded: bytes cross as bytes, on
/// the desktop's IPC and over the web alike, rather than as a JSON array of
/// numbers four times their size. Larger than [`UPLOAD_LIMIT`] is refused.
#[tauri::command]
pub fn write_project_bytes(request: tauri::ipc::Request<'_>) -> Result<()> {
    let root = header_argument(&request, "yaz-root")?;
    let relative_path = header_argument(&request, "yaz-path")?;
    let tauri::ipc::InvokeBody::Raw(contents) = request.body() else {
        return Err(CommandError::new(
            "error-fs-io",
            "write_project_bytes takes the file as a raw body",
        ));
    };
    write_bytes_in_root(&root, &relative_path, contents)
}

/// The most one file written as bytes may hold: an upload, a pasted picture.
pub(crate) const UPLOAD_LIMIT: usize = 50 * 1024 * 1024;

/// A percent-encoded argument carried in a request header.
pub(crate) fn header_argument(request: &tauri::ipc::Request<'_>, name: &str) -> Result<String> {
    let value = request
        .headers()
        .get(name)
        .and_then(|value| value.to_str().ok())
        .ok_or_else(|| CommandError::new("error-fs-io", format!("missing header {name}")))?;
    percent_encoding::percent_decode_str(value)
        .decode_utf8()
        .map(std::borrow::Cow::into_owned)
        .map_err(|error| CommandError::new("error-fs-io", format!("{name}: {error}")))
}

/// Write bytes to a project-relative path, creating its folders; the path is
/// resolved inside the root first, so `..` and a link out of it are refused.
pub(crate) fn write_bytes_in_root(root: &str, relative_path: &str, contents: &[u8]) -> Result<()> {
    if contents.len() > UPLOAD_LIMIT {
        return Err(yaz_core::Error::TooLarge {
            path: Utf8PathBuf::from(relative_path),
            limit: UPLOAD_LIMIT as u64,
        }
        .into());
    }
    let path = resolve_in_root(Utf8Path::new(root), relative_path)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| CommandError::new("error-fs-io", format!("{parent}: {error}")))?;
    }
    std::fs::write(&path, contents)
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Write a project-relative file.
#[tauri::command]
pub fn write_file(root: String, relative_path: String, contents: String) -> Result<()> {
    let path = resolve_in_root(Utf8Path::new(&root), &relative_path)?;
    // TODO(phase-2): atomic write via a temp file plus rename, and an mtime
    // check so an external modification is not silently clobbered
    // (yaz_core::Error::ConflictingWrite exists for exactly this).
    std::fs::write(&path, contents)
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Compile the project's entry document.
#[tauri::command]
pub fn compile_project(
    locks: tauri::State<'_, yaz_core::project::FolderLocks>,
    sharing: tauri::State<'_, crate::collab_commands::Sharing>,
    root: String,
) -> Result<CompileResult> {
    let result = compile(&locks, root.clone(), &build_engine)?;
    // The others in a shared session have the same folder and so the same
    // PDF; they are told there is a new one (ADR-0035). Nobody is told when
    // the project is not shared.
    sharing.host().announce(
        Utf8Path::new(&root),
        yaz_collab::HostEvent::compiled(result.pdf_path.is_some()),
    );
    Ok(result)
}

/// The folders this process has compiled since it started.
///
/// The first compile in a process is the slow one: the engine loads its format
/// and the support files before it reads a line of the document (about twenty
/// seconds for a journal paper with Tectonic, two for every compile after).
static COMPILED: std::sync::Mutex<Vec<Utf8PathBuf>> = std::sync::Mutex::new(Vec::new());

/// Whether this process has compiled the project already, so a compile now
/// would be a quick one. The page compiles once in the background when it
/// opens a project for which this says no, so that the compile somebody asks
/// for is not the one that pays for loading the engine.
#[tauri::command]
pub fn compile_is_warm(root: String) -> Result<bool> {
    let root = canonical_root(Utf8Path::new(&root))?;
    Ok(COMPILED
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .contains(&root))
}

/// Whether the next compile first fetches the TeX files it needs, as the
/// first one on a machine with Tectonic does. The page says so while it runs,
/// and only then: on every later compile it would be untrue.
#[tauri::command]
pub fn compile_fetches_first() -> bool {
    #[cfg(feature = "tectonic-engine")]
    {
        !yaz_compile::tectonic_engine::support_files_fetched()
    }
    #[cfg(not(feature = "tectonic-engine"))]
    {
        false
    }
}

/// [`compile_project`] without the Tauri state, for the assistant's `compile`
/// tool and for a test that brings its own engine.
///
/// One compile of a folder at a time: two into the same `build/` write over
/// each other, and a version recorded meanwhile sees half of it.
pub(crate) fn compile(
    locks: &yaz_core::project::FolderLocks,
    root: String,
    engine_for: &dyn Fn(&EngineChoice) -> Result<Box<dyn CompileEngine>>,
) -> Result<CompileResult> {
    let root = canonical_root(Utf8Path::new(&root))?;
    let _folder = locks.lock(&root)?;
    {
        let mut compiled = COMPILED
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if !compiled.contains(&root) {
            compiled.push(root.clone());
        }
    }
    let info = open_project(root.to_string())?;

    if info.entry.is_empty() {
        return Err(CommandError::new(
            "error-fs-not-found",
            "no .tex file in this project",
        ));
    }

    // An explicit choice in yaz.toml wins. Without one, fall back to whatever
    // this machine actually has — a project that has never been configured
    // should still compile.
    let settings = ProjectSettings::load(&root)?;
    let choice = match settings.engine {
        Some(choice) => choice,
        None => default_engine_choice().ok_or_else(|| {
            CommandError::new("compile-engine-unavailable", "no engine available")
        })?,
    };

    let engine = engine_for(&choice)?;

    let project = Project {
        root: root.clone(),
        entry: Utf8PathBuf::from(&info.entry),
        engine: choice,
        document_locale: settings.document_locale,
        images: settings
            .images
            .unwrap_or_else(yaz_core::project::default_images),
    };

    let started = std::time::Instant::now();
    let output = engine.compile(&project)?;
    let elapsed_ms = started.elapsed().as_millis();

    Ok(CompileResult {
        succeeded: output.succeeded,
        pdf_path: output.pdf.map(|p| p.to_string()),
        synctex_path: output.synctex.map(|p| p.to_string()),
        diagnostics: output.diagnostics,
        engine_id: engine.id().to_owned(),
        elapsed_ms,
    })
}

/// What an earlier compile left in the project, for the entry document.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExistingBuild {
    /// Absolute path to the PDF, as [`CompileResult::pdf_path`] names it.
    pdf_path: String,
    /// The same file as the file list names it, so that the page can tell
    /// whether a file it was asked to open is this one.
    pdf_relative_path: String,
    /// Absolute path to the SyncTeX database beside it, when there is one.
    synctex_path: Option<String>,
    /// Whether a source file has been changed since the PDF was written, so
    /// that the page can say it may not show what is in the sources now.
    stale: bool,
}

/// The build output of the project's entry document, if a compile left one.
///
/// Opening a project must not compile it, and it must not look as though
/// nothing had ever been built: the PDF and its SyncTeX file are in `build/`
/// from the last time. The same names a compile returns, found without one.
#[tauri::command]
pub fn existing_build(root: String) -> Result<Option<ExistingBuild>> {
    let root = canonical_root(Utf8Path::new(&root))?;
    let info = scan_project(&root);
    if info.entry.is_empty() {
        return Ok(None);
    }
    let Some(found) = yaz_compile::engine::previous_output(&root, Utf8Path::new(&info.entry))
    else {
        return Ok(None);
    };
    let Ok(relative) = found.pdf.strip_prefix(&root) else {
        return Ok(None);
    };

    Ok(Some(ExistingBuild {
        pdf_relative_path: relative.as_str().replace('\\', "/"),
        stale: sources_changed_since(&root, &info.files, &found.pdf),
        pdf_path: found.pdf.to_string(),
        synctex_path: found.synctex.map(|path| path.to_string()),
    }))
}

/// Whether any source file is newer than `artefact`.
///
/// Sources are what an author edits and a compile reads: documents,
/// bibliographies and styles outside the build folder. A file whose time
/// cannot be read is not counted, so that a folder the server cannot stat
/// does not make every build look old.
fn sources_changed_since(root: &Utf8Path, files: &[ProjectFile], artefact: &Utf8Path) -> bool {
    let Ok(built) = std::fs::metadata(artefact).and_then(|meta| meta.modified()) else {
        return false;
    };
    let build_prefix = format!("{}/", yaz_compile::engine::BUILD_DIR);
    files
        .iter()
        .filter(|file| {
            matches!(file.kind, FileKind::Tex | FileKind::Bib | FileKind::Style)
                && !file.relative_path.starts_with(&build_prefix)
        })
        .filter_map(|file| {
            std::fs::metadata(root.join(&file.relative_path))
                .and_then(|meta| meta.modified())
                .ok()
        })
        .any(|modified| modified > built)
}

/// The engine to use when a project has expressed no preference.
///
/// Prefers embedded Tectonic when this build has it, since it needs nothing
/// installed; otherwise the first detected system typesetter.
fn default_engine_choice() -> Option<EngineChoice> {
    #[cfg(feature = "tectonic-engine")]
    {
        return Some(EngineChoice::Tectonic);
    }
    #[cfg(not(feature = "tectonic-engine"))]
    {
        SystemEngine::detect_all(&registered_latex_installs())
            .into_iter()
            .next()
            .map(|engine| EngineChoice::System {
                engine: engine.engine,
            })
    }
}

/// LaTeX installs the user has registered, beyond what `PATH` finds.
///
/// Settings are not otherwise carried through the call chain that reaches
/// engine construction, so this re-loads them — the same cost
/// `list_engines`/`build_engine` already pay once per settings-dialog open or
/// per compile, not once per keystroke.
fn registered_latex_installs() -> Vec<yaz_core::settings::LatexInstall> {
    crate::appearance::config_dir()
        .map(|dir| yaz_core::settings::Settings::load(&dir).latex_installs)
        .unwrap_or_default()
}

/// Turn a stored choice into something that can actually run.
///
/// Refuses rather than substituting. A project pinned to `lualatex` because its
/// journal template needs it must not quietly compile with something else — a
/// silently different engine produces a subtly different PDF, which is far worse
/// than an error saying the engine is missing.
pub(crate) fn build_engine(choice: &EngineChoice) -> Result<Box<dyn CompileEngine>> {
    match choice {
        EngineChoice::Tectonic => {
            #[cfg(feature = "tectonic-engine")]
            {
                Ok(Box::new(yaz_compile::TectonicEngine::new()))
            }
            #[cfg(not(feature = "tectonic-engine"))]
            {
                Err(CommandError::new(
                    "engine-tectonic-not-built",
                    "this build does not include the embedded Tectonic engine",
                ))
            }
        }
        EngineChoice::System { engine } => {
            let installs = registered_latex_installs();
            let system = SystemEngine::resolve(engine.clone(), &installs);
            if system.is_available() {
                Ok(Box::new(system))
            } else {
                Err(CommandError::new(
                    "engine-system-not-installed",
                    format!("{engine} is not installed on this machine"),
                ))
            }
        }
        // EngineChoice is #[non_exhaustive], so a variant added in yaz-core
        // lands here rather than failing to compile. Refusing is right: an
        // engine this function has not been taught to construct must not fall
        // through to some default.
        other => Err(CommandError::new(
            "compile-engine-unavailable",
            format!("engine {} is not supported by this build", other.to_id()),
        )),
    }
}

/// An engine the user could choose, and whether they actually can.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    /// Stable identifier, e.g. `tectonic` or `system:xelatex`.
    id: String,
    /// What to show in the picker. Engine binary names are not translated.
    label: String,
    /// Whether this build can actually run it.
    available: bool,
    /// Message key explaining why not, when unavailable.
    unavailable_reason_key: Option<String>,
}

/// Every engine yaz knows about, available or not.
///
/// Unavailable engines are listed rather than hidden. Tectonic is a *compile
/// time* feature: a build without it cannot be made to have it by changing a
/// setting, and silently omitting it from the picker would leave a user
/// wondering where the advertised engine went. Saying "not in this build"
/// is the honest answer, and it is also the actionable one.
#[tauri::command]
pub fn list_engines() -> Vec<EngineInfo> {
    let mut engines = Vec::new();

    engines.push(EngineInfo {
        id: "tectonic".to_owned(),
        label: "Tectonic (embedded)".to_owned(),
        available: cfg!(feature = "tectonic-engine"),
        unavailable_reason_key: if cfg!(feature = "tectonic-engine") {
            None
        } else {
            Some("engine-tectonic-not-built".to_owned())
        },
    });

    let installs = registered_latex_installs();
    for name in ["xelatex", "lualatex", "pdflatex"] {
        let available = SystemEngine::resolve(name, &installs).is_available();
        engines.push(EngineInfo {
            id: format!("system:{name}"),
            label: name.to_owned(),
            available,
            unavailable_reason_key: if available {
                None
            } else {
                Some("engine-system-not-installed".to_owned())
            },
        });
    }

    engines
}

/// Read the persisted per-project settings.
#[tauri::command]
pub fn get_project_settings(root: String) -> Result<ProjectSettingsDto> {
    let root = canonical_root(Utf8Path::new(&root))?;
    let settings = ProjectSettings::load(&root)?;
    Ok(ProjectSettingsDto {
        engine_id: settings.engine.map(|e| e.to_id()),
        entry: settings.entry.map(|p| p.to_string()),
        workspace: settings.workspace,
        // Resolved rather than passed through: the frontend shows this in a
        // field, and an empty field for "the default" would invite somebody to
        // type the default in by hand and think they had changed something.
        images: settings
            .images
            .unwrap_or_else(yaz_core::project::default_images)
            .to_string(),
        document: settings.document,
    })
}

/// Projects opened before, most recent first.
///
/// Entries whose folder has since gone are filtered out rather than offered:
/// a menu item that always fails is worse than one that is absent.
#[tauri::command]
pub fn recent_projects() -> Vec<RecentProject> {
    let Some(dir) = yaz_core::settings::config_dir() else {
        return Vec::new();
    };
    yaz_core::settings::Settings::load(&dir)
        .recent_projects
        .into_iter()
        .filter(|root| root.as_std_path().is_dir())
        .map(|root| RecentProject {
            name: root.file_name().unwrap_or(root.as_str()).to_owned(),
            root: root.to_string(),
        })
        .collect()
}

/// A previously opened project, as the menu lists it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    /// The folder name, which is what a menu should show.
    name: String,
    /// The full path, used to reopen and shown as a tooltip.
    root: String,
}

/// Record a project as most recently opened.
fn remember_project(root: &Utf8Path) {
    let Some(dir) = yaz_core::settings::config_dir() else {
        return;
    };
    let mut settings = yaz_core::settings::Settings::load(&dir);
    settings.remember_project(root);
    if let Err(error) = settings.save(&dir) {
        // Losing the recent list is not worth failing an open over.
        tracing::warn!(%error, "could not record the recently opened project");
    }
}

/// Persist the pane arrangement for a project.
///
/// Written through the same settings file as the engine choice, so a project
/// carries how it is worked on as well as how it is built.
#[tauri::command]
pub fn set_project_workspace(root: String, workspace: String) -> Result<()> {
    let root = canonical_root(Utf8Path::new(&root))?;
    // Nothing to store: the file is left as its author wrote it. Writing sets
    // the whole of `yaz.toml` anew, and a page that merely opened a project
    // left it reformatted and the folder with a change nobody made.
    if ProjectSettings::load(&root).is_ok_and(|held| held.workspace.as_deref() == Some(&workspace)) {
        return Ok(());
    }
    ProjectSettings::update(&root, |settings| settings.workspace = Some(workspace))?;
    Ok(())
}

/// Persist where a project keeps its pictures.
///
/// Refused rather than sanitised when it points outside the project: a
/// directory is not the place to discover that `../../..` was accepted, and
/// silently rewriting what somebody typed is worse than saying no. The check is
/// the same one every project-relative path goes through, because "which file
/// may this touch" is not a question the webview gets to answer (ADR-0006).
#[tauri::command]
pub fn set_project_images(root: String, images: String) -> Result<()> {
    let root = canonical_root(Utf8Path::new(&root))?;

    let trimmed = images.trim().replace('\\', "/");
    let trimmed = trimmed.trim_matches('/');
    if trimmed.is_empty() {
        // The same key the path check uses, because it is the same refusal:
        // an empty directory resolves to the root itself, which is not a place
        // to put pictures.
        return Err(CommandError::new(
            "error-fs-outside-root",
            "an empty directory is not a directory",
        ));
    }
    // Resolving it is the check: anything climbing out of the root fails here
    // rather than at the moment somebody pastes a picture.
    resolve_in_root(&root, trimmed)?;

    ProjectSettings::update(&root, |settings| {
        settings.images = Some(Utf8PathBuf::from(trimmed))
    })?;
    Ok(())
}

/// Persist the engine choice for a project, writing `yaz.toml`.
#[tauri::command]
pub fn set_project_engine(root: String, engine_id: String) -> Result<()> {
    let root = canonical_root(Utf8Path::new(&root))?;

    let choice = EngineChoice::from_id(&engine_id).ok_or_else(|| {
        CommandError::new(
            "compile-engine-unavailable",
            format!("unknown engine {engine_id}"),
        )
    })?;

    ProjectSettings::update(&root, |settings| settings.engine = Some(choice))?;
    Ok(())
}

/// Per-project settings, as the frontend sees them.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSettingsDto {
    engine_id: Option<String>,
    entry: Option<String>,
    /// The pane arrangement, opaque to this layer.
    workspace: Option<String>,
    /// Where pictures brought into the document are kept, already defaulted.
    images: String,
    /// `[document]`: what the document is, for when its LaTeX does not say.
    document: Option<yaz_core::project::DocumentMetadata>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_gitignore_and_hide_leave_out_is_marked_not_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        for (path, text) in [
            ("main.tex", "x"),
            ("main.aux", "x"),
            ("main.spl", "x"),
            ("build/main.pdf", "x"),
            ("sub/x.tex", "x"),
            ("sub/y.tex", "x"),
            (".gitignore", "*.aux\nbuild/\n"),
            ("sub/.gitignore", "x.tex\n"),
            ("yaz.toml", "hide = [\"*.spl\"]\n"),
        ] {
            let file = root.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(&file, text).unwrap();
        }
        let info = scan_project(&root);
        let ignored: Vec<&str> = info
            .files
            .iter()
            .filter(|file| file.ignored)
            .map(|file| file.relative_path.as_str())
            .collect();
        assert_eq!(
            ignored,
            ["build/main.pdf", "main.aux", "main.spl", "sub/x.tex"]
        );
        assert_eq!(info.ignored_directories, ["build"]);
        // Still listed: a switch shows them.
        assert_eq!(info.files.len(), 9);
    }

    #[test]
    fn a_folder_without_ignore_rules_has_nothing_left_out() {
        let dir = tempfile::tempdir().unwrap();
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        std::fs::write(root.join("main.aux"), "x").unwrap();
        let info = scan_project(&root);
        assert!(info.files.iter().all(|file| !file.ignored));
    }

    /// A project directory with one file in it, and its canonical root.
    fn a_project() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8 path");
        std::fs::write(root.join("main.tex"), "\\documentclass{article}").expect("write");
        let canonical = canonical_root(&root).expect("canonical").to_string();
        (dir, canonical)
    }

    /// An engine that does nothing but say when it ran, and for how long.
    struct Recording {
        inside: std::sync::atomic::AtomicUsize,
        overlapped: std::sync::atomic::AtomicUsize,
        runs: std::sync::atomic::AtomicUsize,
    }

    impl CompileEngine for Recording {
        fn id(&self) -> &str {
            "recording"
        }
        fn is_available(&self) -> bool {
            true
        }
        fn compile(&self, _: &Project) -> yaz_core::Result<yaz_compile::CompileOutput> {
            use std::sync::atomic::Ordering::SeqCst;
            if self.inside.fetch_add(1, SeqCst) != 0 {
                self.overlapped.fetch_add(1, SeqCst);
            }
            self.runs.fetch_add(1, SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(20));
            self.inside.fetch_sub(1, SeqCst);
            Ok(yaz_compile::CompileOutput {
                pdf: None,
                synctex: None,
                diagnostics: Vec::new(),
                succeeded: true,
            })
        }
    }

    /// Delegates to one shared [`Recording`], so that every compile is seen.
    struct Shared(std::sync::Arc<Recording>);

    impl CompileEngine for Shared {
        fn id(&self) -> &str {
            self.0.id()
        }
        fn is_available(&self) -> bool {
            true
        }
        fn compile(&self, project: &Project) -> yaz_core::Result<yaz_compile::CompileOutput> {
            self.0.compile(project)
        }
    }

    #[test]
    fn two_compiles_of_one_folder_never_overlap() {
        use std::sync::atomic::Ordering::SeqCst;
        let (_dir, root) = a_project();
        std::fs::write(
            Utf8Path::new(&root).join("yaz.toml"),
            "engine = \"tectonic\"\n",
        )
        .expect("settings");
        let locks = yaz_core::project::FolderLocks::default();
        let engine = std::sync::Arc::new(Recording {
            inside: Default::default(),
            overlapped: Default::default(),
            runs: Default::default(),
        });

        let workers: Vec<_> = (0..3)
            .map(|_| {
                let (locks, root, engine) = (locks.clone(), root.clone(), engine.clone());
                std::thread::spawn(move || {
                    let engine_for = |_: &EngineChoice| -> Result<Box<dyn CompileEngine>> {
                        Ok(Box::new(Shared(engine.clone())))
                    };
                    compile(&locks, root, &engine_for).expect("compiles")
                })
            })
            .collect();
        for worker in workers {
            assert!(worker.join().expect("worker").succeeded);
        }
        assert_eq!(engine.runs.load(SeqCst), 3);
        assert_eq!(engine.overlapped.load(SeqCst), 0, "two compiles overlapped");
    }

    #[test]
    fn the_scan_reports_a_folder_with_nothing_in_it() {
        // The whole reason folders are reported separately: the interface builds
        // its tree from paths, so an empty folder would not exist there, and a
        // "New folder" that vanished on refresh is worse than none at all.
        let (_dir, root) = a_project();
        create_directory(root.clone(), "images".to_owned()).expect("create");

        let info = open_project(root).expect("open");
        assert!(info.directories.contains(&"images".to_owned()));
    }

    #[test]
    fn a_name_may_not_climb_out_of_the_project() {
        let (_dir, root) = a_project();

        // Every one of these is a way of naming somewhere else, and each has to
        // be refused by name rather than by whether the write happens to fail.
        for attempt in ["../escape", "..", "a/../../escape", "C:/Windows/evil"] {
            let error = create_directory(root.clone(), attempt.to_owned())
                .expect_err("must refuse to leave the project");
            assert!(
                error.message_key() == "error-fs-bad-name"
                    || error.message_key() == "error-fs-outside-root",
                "{attempt} was refused with {}",
                error.message_key()
            );
        }
    }

    #[test]
    fn a_rename_cannot_become_a_move() {
        let (_dir, root) = a_project();
        create_directory(root.clone(), "chapters".to_owned()).expect("create");
        create_file(root.clone(), "chapters/one.tex".to_owned()).expect("create");

        // A new *name*, not a new path. Accepting a path here would make
        // "rename" a move, and a move that the caller did not think they were
        // asking for.
        let error = rename_entry(
            root.clone(),
            "chapters/one.tex".to_owned(),
            "../one.tex".to_owned(),
        )
        .expect_err("a name with a separator in it is not a name");
        assert_eq!(error.message_key(), "error-fs-bad-name");

        rename_entry(
            root.clone(),
            "chapters/one.tex".to_owned(),
            "two.tex".to_owned(),
        )
        .expect("an ordinary rename");

        let info = open_project(root).expect("open");
        let paths: Vec<&str> = info
            .files
            .iter()
            .map(|file| file.relative_path.as_str())
            .collect();
        // Renamed in place: still in `chapters`, not moved to the root.
        assert!(paths.contains(&"chapters/two.tex"));
        assert!(!paths.contains(&"chapters/one.tex"));
    }

    #[test]
    fn a_rename_will_not_write_over_something_else() {
        let (_dir, root) = a_project();
        create_file(root.clone(), "notes.tex".to_owned()).expect("create");

        let error = rename_entry(root, "notes.tex".to_owned(), "main.tex".to_owned())
            .expect_err("renaming onto an existing file destroys it");
        assert_eq!(error.message_key(), "error-fs-exists");
    }

    #[test]
    fn the_project_root_cannot_be_deleted_from_inside_it() {
        let (_dir, root) = a_project();
        let error = delete_entry(root, ".".to_owned()).expect_err("must refuse");
        assert_eq!(error.message_key(), "error-fs-delete-root");
    }

    #[test]
    fn a_reserved_windows_name_is_refused() {
        // A file called `con` cannot afterwards be opened, renamed or removed
        // by ordinary means, so refusing it up front is the only chance.
        let (_dir, root) = a_project();
        for name in ["con", "NUL", "lpt1.tex", "trailing.", "spaced "] {
            assert_eq!(
                create_file(root.clone(), name.to_owned())
                    .expect_err("must refuse")
                    .message_key(),
                "error-fs-bad-name",
                "{name}"
            );
        }
    }

    #[test]
    fn a_new_project_has_somewhere_to_put_pictures_and_output() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");

        let info = create_project(
            parent.to_string(),
            "Thesis".to_owned(),
            "report".to_owned(),
            None,
        )
        .expect("create");

        assert!(info.directories.contains(&"images".to_owned()));
        assert!(info.directories.contains(&"build".to_owned()));
        assert_eq!(info.entry, "main.tex");
    }

    #[test]
    fn a_new_project_writes_the_class_it_was_asked_for() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");

        for (kind, expected, heading) in [
            ("article", "{article}", "\\section{Introduction}"),
            ("report", "{report}", "\\chapter{Introduction}"),
            ("book", "{book}", "\\chapter{Introduction}"),
            ("beamer", "{beamer}", "\\begin{frame}"),
        ] {
            let info = create_project(parent.to_string(), kind.to_owned(), kind.to_owned(), None)
                .expect("create");
            let text = read_file(info.root, "main.tex".to_owned()).expect("read");

            assert!(text.contains(expected), "{kind}: {text}");
            // A book has chapters and an article does not. Writing the wrong
            // one fails on the first compile, which is a poor introduction.
            assert!(text.contains(heading), "{kind}: {text}");
        }
    }

    #[test]
    fn a_project_name_that_is_latex_does_not_break_the_document() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");

        // An ordinary thing to call a project, and `&` is an alignment
        // character — so without escaping the first compile fails on the title.
        let info = create_project(
            parent.to_string(),
            "Kosten & Nutzen".to_owned(),
            "article".to_owned(),
            None,
        )
        .expect("create");
        let text = read_file(info.root, "main.tex".to_owned()).expect("read");

        assert!(text.contains("\\title{Kosten \\& Nutzen}"), "{text}");
    }

    #[test]
    fn a_numbered_project_sorts_its_files_into_the_same_folders_every_time() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");

        let info = create_project(
            parent.to_string(),
            "Kosten & Nutzen".to_owned(),
            "article".to_owned(),
            Some("numbered".to_owned()),
        )
        .expect("create");

        for folder in NUMBERED_FOLDERS {
            assert!(info.directories.contains(&folder.to_owned()), "{folder}");
        }
        assert!(!info.directories.contains(&"images".to_owned()));
        let main = read_file(info.root.clone(), "main.tex".to_owned()).expect("read");
        assert!(
            main.contains("\\documentclass[a4paper,11pt]{article}"),
            "{main}"
        );
        assert!(
            main.contains("\\input{10_sections/01_introduction}"),
            "{main}"
        );
        assert!(main.contains("\\input{00_meta/abstract}"), "{main}");
        let meta = read_file(info.root.clone(), "00_meta/metadata.tex".to_owned()).expect("read");
        assert!(meta.contains("\\title{Kosten \\& Nutzen}"), "{meta}");
        let rc = read_file(info.root, "latexmkrc".to_owned()).expect("read");
        assert!(rc.contains("./60_style//"), "{rc}");
    }

    #[test]
    fn slides_keep_the_plain_layout_and_an_unknown_layout_is_refused() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");

        let info = create_project(
            parent.to_string(),
            "Talk".to_owned(),
            "beamer".to_owned(),
            Some("numbered".to_owned()),
        )
        .expect("create");
        assert!(info.directories.contains(&"images".to_owned()));
        assert!(!info.directories.contains(&"10_sections".to_owned()));

        let error = create_project(
            parent.to_string(),
            "Other".to_owned(),
            "article".to_owned(),
            Some("tidy".to_owned()),
        )
        .expect_err("must refuse");
        assert_eq!(error.message_key(), "error-project-unknown-layout");
    }

    #[test]
    fn a_new_project_will_not_write_over_an_existing_folder() {
        let dir = tempfile::tempdir().expect("temp dir");
        let parent = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");
        std::fs::create_dir(parent.join("Thesis")).expect("create");

        let error = create_project(
            parent.to_string(),
            "Thesis".to_owned(),
            "article".to_owned(),
            None,
        )
        .expect_err("must refuse");
        assert_eq!(error.message_key(), "error-fs-exists");
    }

    #[test]
    fn tectonic_availability_tracks_the_build_feature() {
        let engines = list_engines();
        let tectonic = engines
            .iter()
            .find(|e| e.id == "tectonic")
            .expect("tectonic is always listed, available or not");

        // The point of listing it regardless: a build without the feature must
        // say so rather than omit it.
        assert_eq!(tectonic.available, cfg!(feature = "tectonic-engine"));
        assert_eq!(
            tectonic.unavailable_reason_key.is_some(),
            !cfg!(feature = "tectonic-engine")
        );
    }

    #[test]
    fn every_engine_carries_a_reason_when_unavailable() {
        for engine in list_engines() {
            assert_eq!(
                engine.available,
                engine.unavailable_reason_key.is_none(),
                "{} must explain itself when unavailable",
                engine.id
            );
        }
    }

    #[test]
    fn engine_ids_parse_back_into_choices() {
        for engine in list_engines() {
            assert!(
                EngineChoice::from_id(&engine.id).is_some(),
                "{} is offered to the user but cannot be stored",
                engine.id
            );
        }
    }

    #[test]
    fn unknown_engine_is_refused_rather_than_substituted() {
        // A project pinned to a missing engine must fail loudly: silently
        // compiling with a different one produces a subtly different PDF.
        let result = build_engine(&EngineChoice::System {
            engine: "definitely-not-a-real-typesetter".to_owned(),
        });
        assert!(result.is_err());
    }
}

/// Report that the frontend has mounted and is interactive.
///
/// This exists because "the window appeared" is not the same thing as "the
/// application is usable", and only the second one is what
/// [ADR-0015](https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0015-performance-budgets.md)
/// budgets. Measuring window-handle creation from outside the process reports
/// around 90 ms and is meaningless: at that point the webview has not loaded,
/// the bundle has not parsed, and nothing is on screen.
///
/// The frontend calls this once it has mounted, and the elapsed time since
/// process start is the number the budget is about.
#[tauri::command]
pub fn report_ready(state: tauri::State<'_, StartupClock>) -> u128 {
    let elapsed = state.started.elapsed().as_millis();
    tracing::info!(startup_ms = elapsed, "frontend interactive");

    // Release builds are GUI-subsystem binaries with no stdout or stderr, so a
    // benchmark harness cannot read the tracing output. When YAZ_STARTUP_LOG
    // names a file, the measurement is appended there instead.
    if let Some(path) = std::env::var_os("YAZ_STARTUP_LOG") {
        use std::io::Write as _;
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
        {
            let _ = writeln!(file, "startup_ms={elapsed}");
        }
    }

    elapsed
}

/// Process start time, for the startup measurement above.
pub struct StartupClock {
    /// When `main` began.
    pub started: std::time::Instant,
}

impl StartupClock {
    /// Start counting from now. Called first thing in `main`.
    #[must_use]
    pub fn now() -> Self {
        Self {
            started: std::time::Instant::now(),
        }
    }
}

/// Read a produced artefact as bytes, for handing the PDF to pdf.js.
#[tauri::command]
pub fn read_artefact(path: String) -> Result<tauri::ipc::Response> {
    let path = Utf8PathBuf::from(path);
    std::fs::read(&path)
        .map(tauri::ipc::Response::new)
        .map_err(|error| CommandError::new("error-fs-io", format!("{path}: {error}")))
}

/// Where in the source a point in the PDF came from.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceLocation {
    /// Project-relative when the file is inside the project, absolute when it
    /// is not — a `\input` from elsewhere, or a package.
    path: String,
    /// Whether `path` is relative to the project root.
    in_project: bool,
    /// One-based.
    line: u32,
}

/// Inverse search: the source line behind a point in the compiled PDF.
///
/// `x` and `y` are PDF points from the top left of the page, which is what a
/// viewer has after putting a click through its own transform. Returns nothing
/// rather than an error when the database has no answer — a click on a blank
/// page is an ordinary thing to do, not a failure.
#[tauri::command]
pub fn locate_in_source(
    root: String,
    synctex_path: String,
    page: u32,
    x: f64,
    y: f64,
) -> Result<Option<SourceLocation>> {
    let path = Utf8PathBuf::from(synctex_path);
    let Ok(database) = yaz_compile::synctex::SyncTex::load(&path) else {
        // A missing or unreadable database means the last compile did not
        // write one. Nothing to say, and nothing the user did wrong.
        return Ok(None);
    };

    let Some(found) = database.locate(page, x, y) else {
        return Ok(None);
    };

    // The engine records absolute paths. The editor works in project-relative
    // ones, and a file outside the project cannot be opened in it at all, so
    // which of the two this is has to travel with the answer.
    let root = Utf8PathBuf::from(root);
    let absolute = if found.file.is_absolute() {
        found.file.clone()
    } else {
        root.join(&found.file)
    };
    let relative = absolute.strip_prefix(&root).ok();

    Ok(Some(SourceLocation {
        path: relative
            .map(|p| p.to_string())
            .unwrap_or_else(|| absolute.to_string()),
        in_project: relative.is_some(),
        line: found.line,
    }))
}

/// Where a line of a project file was set in the PDF: forward search.
///
/// The engine records paths in its own form — absolute, relative to where it
/// ran, sometimes with `./` — so an input counts as the file when it names the
/// same place once both are made absolute against the project.
#[tauri::command]
pub fn locate_in_pdf(
    root: String,
    synctex_path: String,
    path: String,
    line: u32,
) -> Result<Option<yaz_compile::synctex::Spot>> {
    let Ok(database) = yaz_compile::synctex::SyncTex::load(&Utf8PathBuf::from(synctex_path)) else {
        return Ok(None);
    };
    let root = Utf8PathBuf::from(root);
    let wanted = normalise(&root.join(&path));
    Ok(database.locate_in_pdf(
        |input| {
            let absolute = if input.is_absolute() {
                input.to_owned()
            } else {
                root.join(input)
            };
            normalise(&absolute) == wanted
        },
        line,
    ))
}

/// A path with `.` and `..` folded away, without touching the disk.
fn normalise(path: &camino::Utf8Path) -> Utf8PathBuf {
    let mut out = Utf8PathBuf::new();
    for part in path.components() {
        match part {
            camino::Utf8Component::CurDir => {}
            camino::Utf8Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_str()),
        }
    }
    out
}

#[cfg(test)]
mod file_kind_tests {
    use super::FileKind;

    #[test]
    fn knows_the_files_an_author_works_on() {
        assert_eq!(FileKind::of("main.tex"), FileKind::Tex);
        assert_eq!(FileKind::of("BIMwissT.bib"), FileKind::Bib);
        assert_eq!(FileKind::of("output/main.pdf"), FileKind::Pdf);
        assert_eq!(FileKind::of("images/logo.png"), FileKind::Image);
        assert_eq!(FileKind::of("thesis.cls"), FileKind::Style);
    }

    #[test]
    fn calls_a_compiled_pdf_a_pdf() {
        // It is an artefact, and it is also the thing the author double-clicks
        // to read what they wrote. Dimming it with the `.aux` files would hide
        // the one output anybody wants.
        assert_eq!(FileKind::of("output/main.pdf"), FileKind::Pdf);
    }

    #[test]
    fn gathers_what_a_compile_leaves_behind() {
        for name in [
            "main.aux",
            "main.log",
            "main.toc",
            "main.lof",
            "main.bbl",
            "main.bcf",
            "main.glo",
            "main.gls",
            "main.ist",
            "main.acn",
            "main.fdb_latexmk",
            "main.fls",
            "main.out",
        ] {
            assert_eq!(FileKind::of(name), FileKind::Build, "{name}");
        }
    }

    #[test]
    fn sees_through_the_compression_on_a_synctex() {
        // `main.synctex.gz` has the extension `gz`, and an archive that happens
        // to be a build artefact should not read as a generic file.
        assert_eq!(FileKind::of("output/main.synctex.gz"), FileKind::Build);
    }

    #[test]
    fn does_not_guess_at_what_it_does_not_know() {
        // A generic icon is honest; classifying by hope is not.
        assert_eq!(FileKind::of("README.md"), FileKind::Other);
        assert_eq!(FileKind::of("indent.yaml"), FileKind::Other);
        assert_eq!(FileKind::of("Makefile"), FileKind::Other);
        assert_eq!(FileKind::of("no-extension"), FileKind::Other);
    }

    #[test]
    fn ignores_the_case_of_an_extension() {
        // Windows hands these back however they were typed.
        assert_eq!(FileKind::of("Figure.PNG"), FileKind::Image);
        assert_eq!(FileKind::of("MAIN.TEX"), FileKind::Tex);
    }
}

#[cfg(test)]
mod existing_build_tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    fn touch(path: &Utf8Path, contents: &str, modified: SystemTime) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
        std::fs::File::options()
            .write(true)
            .open(path)
            .unwrap()
            .set_modified(modified)
            .unwrap();
    }

    fn project(dir: &tempfile::TempDir) -> Utf8PathBuf {
        Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap()
    }

    #[test]
    fn a_project_never_compiled_has_no_build() {
        let dir = tempfile::tempdir().unwrap();
        let root = project(&dir);
        std::fs::write(root.join("main.tex"), "x").unwrap();

        assert_eq!(existing_build(root.to_string()).unwrap(), None);
    }

    #[test]
    fn a_project_without_a_document_has_no_build() {
        let dir = tempfile::tempdir().unwrap();
        let root = project(&dir);
        touch(&root.join("build/main.pdf"), "%PDF", SystemTime::now());

        assert_eq!(existing_build(root.to_string()).unwrap(), None);
    }

    #[test]
    fn finds_the_last_build_and_names_it_as_the_file_list_does() {
        let dir = tempfile::tempdir().unwrap();
        let root = project(&dir);
        let now = SystemTime::now();
        touch(&root.join("main.tex"), "x", now - Duration::from_secs(60));
        touch(&root.join("build/main.pdf"), "%PDF", now);
        touch(&root.join("build/main.synctex.gz"), "s", now);

        let found = existing_build(root.to_string()).unwrap().unwrap();
        let canonical = canonical_root(&root).unwrap();
        assert_eq!(found.pdf_relative_path, "build/main.pdf");
        // Joined a part at a time: the separator is the platform's.
        let build = canonical.join("build");
        assert_eq!(found.pdf_path, build.join("main.pdf").to_string());
        assert_eq!(
            found.synctex_path,
            Some(build.join("main.synctex.gz").to_string())
        );
        assert!(!found.stale);
    }

    #[test]
    fn a_source_changed_after_the_build_makes_it_stale() {
        let dir = tempfile::tempdir().unwrap();
        let root = project(&dir);
        let now = SystemTime::now();
        touch(
            &root.join("build/main.pdf"),
            "%PDF",
            now - Duration::from_secs(60),
        );
        touch(&root.join("main.tex"), "x", now - Duration::from_secs(120));
        touch(&root.join("chapters/one.tex"), "y", now);

        assert!(existing_build(root.to_string()).unwrap().unwrap().stale);
    }

    #[test]
    fn what_a_compile_leaves_beside_the_pdf_is_not_a_source() {
        let dir = tempfile::tempdir().unwrap();
        let root = project(&dir);
        let now = SystemTime::now();
        touch(&root.join("main.tex"), "x", now - Duration::from_secs(60));
        touch(
            &root.join("build/main.pdf"),
            "%PDF",
            now - Duration::from_secs(30),
        );
        // Written after the PDF, as the log and the format files are.
        touch(&root.join("build/main.aux"), "a", now);
        touch(&root.join("build/generated.tex"), "t", now);

        assert!(!existing_build(root.to_string()).unwrap().unwrap().stale);
    }
}
