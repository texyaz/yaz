//! The system TeX engine.
//!
//! Drives an installed TeX distribution (TeX Live, MiKTeX). This is not a
//! fallback for Tectonic — [ADR-0007] makes the two first-class peers, because
//! journal templates routinely require `pdflatex` or `lualatex` specifically and
//! Tectonic, being XeTeX-based, cannot be either.
//!
//! `latexmk` is preferred when present so we inherit its dependency resolution —
//! how many passes to run, when to run BibTeX, when the `.aux` has settled —
//! rather than reimplementing a well-solved problem badly.
//!
//! [ADR-0007]: https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0007-latex-compilation-engines.md

use camino::{Utf8Path, Utf8PathBuf};
use std::process::Command;
use yaz_core::project::Project;
use yaz_core::settings::LatexInstall;

use crate::diagnostics::parse_log;
use crate::engine::{CompileEngine, CompileOutput};

/// Compiles with an installed TeX distribution.
#[derive(Debug, Clone)]
pub struct SystemEngine {
    /// The typesetter to run, e.g. `pdflatex`, `xelatex`, `lualatex`.
    ///
    /// A stable, bare name — this is what `id()` returns and what
    /// `EngineChoice::System` persists, regardless of which install (or
    /// `PATH`) actually provides the binary, which the private `binary` field holds.
    pub engine: String,
    /// Where artefacts are written, relative to the project root.
    pub build_dir: Utf8PathBuf,
    /// What is actually passed to [`Command::new`] to invoke the engine.
    ///
    /// Either the bare `engine` name (resolved against `PATH` the way a
    /// shell would) or a full path into a registered [`LatexInstall`], when
    /// one claims to provide it. Kept separate from `engine` so that which
    /// install currently answers for an engine can change without touching
    /// the stable id a project's `yaz.toml` persists.
    binary: Utf8PathBuf,
    /// What is passed to [`Command::new`] for `latexmk`, resolved the same
    /// way as `binary` — from the same install when it provides one, else a
    /// bare `PATH` lookup.
    latexmk_binary: Utf8PathBuf,
}

impl SystemEngine {
    /// A system engine driving the named typesetter, found on `PATH`.
    pub fn new(engine: impl Into<String>) -> Self {
        let engine = engine.into();
        let binary = Utf8PathBuf::from(&engine);
        Self {
            engine,
            build_dir: Utf8PathBuf::from(crate::engine::BUILD_DIR),
            binary,
            latexmk_binary: Utf8PathBuf::from("latexmk"),
        }
    }

    /// A system engine driving the named typesetter, preferring a registered
    /// install that provides it over a bare `PATH` lookup.
    ///
    /// This is how a TeX distribution the user pointed yaz at — but which is
    /// not on `PATH`, the common case on Windows — actually gets invoked: the
    /// engine still reports itself by its stable bare name, but runs the
    /// binary at the install's own path. `latexmk` is resolved from the same
    /// install when it provides one, for the same reason.
    pub fn resolve(engine: impl Into<String>, installs: &[LatexInstall]) -> Self {
        let engine = engine.into();
        let exe = std::env::consts::EXE_SUFFIX;
        let own_install = installs
            .iter()
            .find(|install| install.engines.iter().any(|provided| provided == &engine));

        let binary = own_install
            .map(|install| install.path.join(format!("{engine}{exe}")))
            .unwrap_or_else(|| Utf8PathBuf::from(&engine));

        let latexmk_binary = own_install
            .filter(|install| install.engines.iter().any(|provided| provided == "latexmk"))
            .map(|install| install.path.join(format!("latexmk{exe}")))
            .unwrap_or_else(|| Utf8PathBuf::from("latexmk"));

        Self {
            engine,
            build_dir: Utf8PathBuf::from(crate::engine::BUILD_DIR),
            binary,
            latexmk_binary,
        }
    }

    /// Every typesetter present on this machine, in preference order.
    ///
    /// Preference is XeTeX first because it handles Unicode and system fonts
    /// without ceremony, then LuaTeX, then pdfTeX. A project that needs a
    /// specific one says so in its settings and overrides this entirely.
    ///
    /// `installs` is checked ahead of a bare `PATH` lookup, so a distribution
    /// registered in Settings but not on `PATH` is still found.
    pub fn detect_all(installs: &[LatexInstall]) -> Vec<SystemEngine> {
        ["xelatex", "lualatex", "pdflatex"]
            .iter()
            .map(|name| SystemEngine::resolve(*name, installs))
            .filter(|engine| engine.is_available())
            .collect()
    }

    fn use_latexmk(&self) -> bool {
        binary_exists(self.latexmk_binary.as_str())
    }
}

/// The latexmk switch that selects a given typesetter.
///
/// These are not derivable from the binary name. `-pdf` selects pdfTeX, but
/// XeTeX and LuaTeX want `-xelatex` and `-lualatex`; latexmk rejects anything
/// else outright ("`-xe` unknown option") and, because it never starts a TeX
/// run, produces no log for the diagnostics parser to explain the failure with.
fn latexmk_flag(engine: &str) -> &'static str {
    match engine {
        "xelatex" => "-xelatex",
        "lualatex" => "-lualatex",
        // pdflatex, and anything unrecognised, gets latexmk's default PDF route.
        _ => "-pdf",
    }
}

/// Stop Windows opening a console window for a child process.
///
/// yaz is a GUI binary, so spawning a console application makes Windows
/// allocate and show a console for it. Detecting four TeX engines at startup
/// therefore flashed four black windows across the screen, which looks exactly
/// like something crashing.
///
/// A no-op everywhere else: only Windows has this behaviour.
/// The search path that finds a project's own classes, styles and `.bst`.
///
/// A project in numbered folders keeps them in `60_style` (the layout
/// `create_project` offers), where TeX does not look on its own. Its
/// `latexmkrc` says so too, but that is read only when latexmk runs and is
/// Perl from the repository; this works for a bare engine as well and runs
/// nothing. The trailing separator keeps TeX's own tree after it, and a path
/// the user already set stays in front.
fn style_search_path(root: &Utf8Path, variable: &str) -> Option<std::ffi::OsString> {
    if !root.join("60_style").is_dir() {
        return None;
    }
    let separator = if cfg!(windows) { ";" } else { ":" };
    let mut path = std::ffi::OsString::from(format!("./60_style//{separator}"));
    if let Some(existing) = std::env::var_os(variable) {
        let mut combined = existing;
        if !combined.is_empty() && !combined.to_string_lossy().ends_with(separator) {
            combined.push(separator);
        }
        combined.push(&path);
        path = combined;
    }
    Some(path)
}

pub(crate) fn suppress_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        /// `CREATE_NO_WINDOW`, from the Win32 process creation flags.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    {
        let _ = command;
    }
}

/// Whether a binary can be found on `PATH`, answered once per process.
///
/// # Why this is cached
///
/// Each probe spawns a process, and on a Windows-on-ARM machine a system TeX is
/// usually x86-64 running under emulation — where process start is slow enough
/// to be felt. Probing every engine on every call added seconds to startup.
///
/// The cache means a TeX distribution installed while yaz is running is not
/// noticed until restart. That is the right trade: the alternative charges every
/// user, on every launch, for a change that almost never happens.
pub(crate) fn binary_exists(name: &str) -> bool {
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock};

    static CACHE: OnceLock<Mutex<HashMap<String, bool>>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));

    if let Some(known) = cache.lock().expect("engine cache poisoned").get(name) {
        return *known;
    }

    // `--version` is the most portable liveness check across TeX tooling; some
    // of these do not support `--help` and none support a bare invocation
    // without blocking for input.
    let mut command = Command::new(name);
    command
        .arg("--version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .stdin(std::process::Stdio::null());
    suppress_console(&mut command);

    let found = command
        .status()
        .map(|status| status.success())
        .unwrap_or(false);

    cache
        .lock()
        .expect("engine cache poisoned")
        .insert(name.to_owned(), found);
    found
}

impl CompileEngine for SystemEngine {
    fn id(&self) -> &str {
        &self.engine
    }

    fn is_available(&self) -> bool {
        binary_exists(self.binary.as_str())
    }

    fn compile(&self, project: &Project) -> yaz_core::Result<CompileOutput> {
        let out_dir = project.root.join(&self.build_dir);
        std::fs::create_dir_all(&out_dir).map_err(|source| yaz_core::Error::Io {
            path: out_dir.clone(),
            source,
        })?;

        let mut command = if self.use_latexmk() {
            let mut c = Command::new(&self.latexmk_binary);
            c.arg(latexmk_flag(&self.engine))
                .arg("-interaction=nonstopmode")
                .arg("-file-line-error")
                .arg("-synctex=1")
                .arg(format!("-outdir={}", self.build_dir));
            c
        } else {
            let mut c = Command::new(&self.binary);
            c.arg("-interaction=nonstopmode")
                .arg("-file-line-error")
                .arg("-synctex=1")
                .arg(format!("-output-directory={}", self.build_dir));
            c
        };

        // Run from the project root so that relative \input, \includegraphics
        // and \bibliography paths resolve the way the author wrote them.
        command.current_dir(project.root.as_std_path());
        command.arg(project.entry.as_str());
        for variable in ["TEXINPUTS", "BSTINPUTS"] {
            if let Some(path) = style_search_path(&project.root, variable) {
                command.env(variable, path);
            }
        }
        // A compile is a console application too, and without this every build
        // flashes a black window over whatever the user is reading.
        suppress_console(&mut command);

        let output = command.output().map_err(|source| yaz_core::Error::Io {
            path: Utf8PathBuf::from(&self.engine),
            source,
        })?;

        let stem = project.entry.file_stem().unwrap_or("document");
        let log_path = out_dir.join(format!("{stem}.log"));

        // The log is authoritative, not stdout: with -interaction=nonstopmode
        // the interesting detail lands in the log while stdout is a firehose.
        let log = std::fs::read_to_string(&log_path)
            .unwrap_or_else(|_| String::from_utf8_lossy(&output.stdout).into_owned());
        let diagnostics = parse_log(&log);

        let pdf = out_dir.join(format!("{stem}.pdf"));
        let synctex = out_dir.join(format!("{stem}.synctex.gz"));

        Ok(CompileOutput {
            // Keyed off the artefact, not the exit status: LaTeX regularly
            // returns non-zero while producing a perfectly usable document.
            succeeded: pdf.exists(),
            pdf: pdf.exists().then_some(pdf),
            synctex: synctex.exists().then_some(synctex),
            diagnostics,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_numbered_project_finds_its_own_styles() {
        let dir = tempfile::tempdir().expect("temp dir");
        let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf-8");
        assert!(style_search_path(&root, "TEXINPUTS").is_none());

        std::fs::create_dir(root.join("60_style")).expect("mkdir");
        let path = style_search_path(&root, "BSTINPUTS")
            .expect("a path")
            .to_string_lossy()
            .into_owned();
        assert!(path.contains("./60_style//"), "{path}");
        // TeX's own tree must still come after it, or nothing else is found.
        assert!(
            path.ends_with(if cfg!(windows) { ";" } else { ":" }),
            "{path}"
        );
    }

    #[test]
    fn resolve_falls_back_to_a_bare_path_lookup_with_no_installs() {
        let engine = SystemEngine::resolve("pdflatex", &[]);
        assert_eq!(engine.engine, "pdflatex");
        assert_eq!(engine.binary, Utf8PathBuf::from("pdflatex"));
        assert_eq!(engine.latexmk_binary, Utf8PathBuf::from("latexmk"));
    }

    #[test]
    fn resolve_prefers_a_registered_install_over_a_bare_path_lookup() {
        let installs = [LatexInstall {
            path: Utf8PathBuf::from("/opt/texlive/2024/bin/x86_64-linux"),
            engines: vec!["pdflatex".to_owned(), "latexmk".to_owned()],
            version: None,
        }];
        let engine = SystemEngine::resolve("pdflatex", &installs);
        assert_eq!(
            engine.binary,
            Utf8PathBuf::from(format!(
                "/opt/texlive/2024/bin/x86_64-linux/pdflatex{}",
                std::env::consts::EXE_SUFFIX
            ))
        );
        assert_eq!(
            engine.latexmk_binary,
            Utf8PathBuf::from(format!(
                "/opt/texlive/2024/bin/x86_64-linux/latexmk{}",
                std::env::consts::EXE_SUFFIX
            ))
        );

        // An engine the install does not provide still falls back to `PATH`.
        let other = SystemEngine::resolve("xelatex", &installs);
        assert_eq!(other.binary, Utf8PathBuf::from("xelatex"));
    }

    #[test]
    fn resolve_does_not_borrow_latexmk_from_an_install_that_lacks_it() {
        let installs = [LatexInstall {
            path: Utf8PathBuf::from("/opt/texlive/2024/bin/x86_64-linux"),
            engines: vec!["pdflatex".to_owned()],
            version: None,
        }];
        let engine = SystemEngine::resolve("pdflatex", &installs);
        assert_eq!(engine.latexmk_binary, Utf8PathBuf::from("latexmk"));
    }
}
