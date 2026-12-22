//! Settings schema, persistence and migration.
//!
//! The schema is the source of truth for the generated settings reference in the
//! docs site, so every setting needs a description key. See
//! [ADR-0016](https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0016-documentation-strategy.md).

use camino::{Utf8Path, Utf8PathBuf};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// How many projects the recent list remembers.
///
/// Ten because it is a menu: a list long enough to scroll stops being faster
/// than opening the folder.
pub const RECENT_LIMIT: usize = 10;

/// How the application resolves light and dark appearance.
///
/// See [ADR-0010](https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0010-theming.md).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ColourMode {
    /// Follow the operating system.
    #[default]
    System,
    /// Always light.
    Light,
    /// Always dark.
    Dark,
}

/// Top-level application settings.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    /// Active theme identifier, e.g. `yaz`. A theme provides both modes.
    pub theme: String,
    /// Light/dark resolution strategy.
    pub colour_mode: ColourMode,
    /// Interface locale — independent of the document locale.
    pub interface_locale: String,
    /// Whether the updater may check for application updates. Opt-in on first
    /// run; see [ADR-0013](https://github.com/GeneralPawz/yaz/blob/main/docs/adr/0013-update-distribution.md).
    pub check_for_updates: bool,

    /// Recently opened project roots, most recent first.
    ///
    /// Application-wide rather than per project, for the obvious reason that a
    /// project cannot record that it was opened before it is opened.
    #[serde(default)]
    pub recent_projects: Vec<Utf8PathBuf>,

    /// What the user changed about the keyboard.
    #[serde(default)]
    pub keys: KeyPreferences,

    /// Which optional text formats have their own support switched on.
    #[serde(default)]
    pub formats: FormatPreferences,

    /// How the document is shown: the switches under View in the ribbon.
    ///
    /// Per install rather than per project. Whether somebody reads with the
    /// comments on is a fact about them, not about the paper — and a preference
    /// that had to be set again in every project would be one nobody sets.
    #[serde(default)]
    pub view: ViewPreferences,

    /// A plugin directory being worked on, loaded from disk as it is.
    ///
    /// The developer's way in, and deliberately not the user's: yaz reads this
    /// plugin from wherever it is and never updates it, because the version on
    /// disk is the one being edited and an update that overwrote it would
    /// destroy work ([ADR-0021]).
    ///
    /// [ADR-0021]: https://github.com/texyaz/yaz/blob/main/docs/adr/0021-plugin-distribution.md
    #[serde(default)]
    pub development_plugin: Option<Utf8PathBuf>,

    /// What each plugin has stored, keyed by plugin id.
    ///
    /// Opaque here on purpose. A plugin's settings are its own — this side
    /// cannot know what a Zotero bridge or a Citavi bridge wants to remember —
    /// so they are carried as JSON and never interpreted. What this file does
    /// own is that they are *namespaced*: a plugin reads and writes under its
    /// own id and cannot reach another's, which is the same boundary every
    /// other capability is drawn on ([ADR-0006]).
    ///
    /// [ADR-0006]: https://github.com/texyaz/yaz/blob/main/docs/adr/0006-plugin-runtime-and-capabilities.md
    #[serde(default)]
    pub plugins: BTreeMap<String, serde_json::Value>,

    /// LaTeX distributions the user has pointed yaz at, beyond what `PATH`
    /// finds on its own.
    ///
    /// Application-wide rather than per project, for the same reason
    /// `recent_projects` is: an install is a fact about the machine, not about
    /// any one paper, and a system TeX distribution is frequently not on
    /// `PATH` at all (common on Windows), so yaz needs somewhere durable to
    /// remember where the user showed it one.
    #[serde(default)]
    pub latex_installs: Vec<LatexInstall>,
}

/// A LaTeX distribution the user pointed yaz at, beyond what `PATH` finds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LatexInstall {
    /// The directory containing the engine binaries — a TeX Live or MiKTeX
    /// `bin` directory, not the distribution's install root.
    pub path: Utf8PathBuf,
    /// Engine binaries found there, e.g. `xelatex`, `lualatex`, `pdflatex`,
    /// `latexmk`. Bare names, without a platform executable extension.
    #[serde(default)]
    pub engines: Vec<String>,
    /// First line of `--version` output from whichever engine responded,
    /// for display only — not parsed or compared against anywhere.
    #[serde(default)]
    pub version: Option<String>,
}

/// Text formats whose support the user switched off.
///
/// Only the ones switched *off*, and for the same reason the keyboard stores
/// only what changed: a format added in a later version has to arrive switched
/// on for someone who already has a settings file, and a stored list of what is
/// on could never do that.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatPreferences {
    /// Format identifiers — `markdown`, `toml`, `yaml`, `bibtex` — that are off.
    #[serde(default)]
    pub disabled: Vec<String>,
}

/// Changes to the shipped keyboard shortcuts.
///
/// Only the differences. The shortcuts themselves are declared in the frontend
/// registry, so storing the whole set here would mean a shortcut added in a
/// later version never reaching anyone who had customised another.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyPreferences {
    /// Groups of shortcuts switched off wholesale, by tag.
    #[serde(default)]
    pub disabled_suites: Vec<String>,
    /// Bindings the user replaced, by command. An empty string means unbound.
    #[serde(default)]
    pub overrides: std::collections::BTreeMap<String, String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            // One theme, both modes: which one shows is `colour_mode`, not a
            // second theme (ADR-0010).
            theme: "yaz".to_owned(),
            colour_mode: ColourMode::System,
            interface_locale: "en-US".to_owned(),
            check_for_updates: false,
            recent_projects: Vec::new(),
            keys: KeyPreferences::default(),
            // Empty means every format's own support is on, which is what a
            // format added in a later version has to arrive as.
            formats: FormatPreferences::default(),
            view: ViewPreferences::default(),
            development_plugin: None,
            plugins: BTreeMap::new(),
            latex_installs: Vec::new(),
        }
    }
}

impl Settings {
    /// The settings file name inside the configuration directory.
    pub const FILE_NAME: &'static str = "settings.toml";

    /// Load settings, falling back to defaults.
    ///
    /// Unlike project settings, a malformed file here is **not** an error. A
    /// project's settings decide what gets compiled, so quietly ignoring a typo
    /// would build the wrong thing; these decide which theme is active and which
    /// folders appear in a menu, and refusing to start over them would be a
    /// worse failure than losing them.
    pub fn load(config_dir: &Utf8Path) -> Self {
        let path = config_dir.join(Self::FILE_NAME);
        let Ok(text) = std::fs::read_to_string(path.as_std_path()) else {
            return Self::default();
        };
        toml::from_str(&text).unwrap_or_default()
    }

    /// Write settings, creating the configuration directory if needed.
    pub fn save(&self, config_dir: &Utf8Path) -> crate::Result<()> {
        std::fs::create_dir_all(config_dir.as_std_path()).map_err(|source| crate::Error::Io {
            path: config_dir.to_owned(),
            source,
        })?;
        let path = config_dir.join(Self::FILE_NAME);
        let text = toml::to_string_pretty(self).map_err(|error| crate::Error::Io {
            path: path.clone(),
            source: std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string()),
        })?;
        std::fs::write(path.as_std_path(), text).map_err(|source| crate::Error::Io {
            path: config_dir.join(Self::FILE_NAME),
            source,
        })
    }

    /// Record a project as most recently opened.
    ///
    /// Moves an already-known project to the front rather than adding it twice,
    /// which is what makes the list useful after the same few projects have been
    /// opened repeatedly.
    pub fn remember_project(&mut self, root: &Utf8Path) {
        self.recent_projects.retain(|existing| existing != root);
        self.recent_projects.insert(0, root.to_owned());
        self.recent_projects.truncate(RECENT_LIMIT);
    }

    /// Drop a project from the list, e.g. after it has been moved or deleted.
    pub fn forget_project(&mut self, root: &Utf8Path) {
        self.recent_projects.retain(|existing| existing != root);
    }
}

/// Where application settings live on this platform.
///
/// Hand-rolled rather than pulling in a directories crate: this is one path per
/// platform, and the crate would be a dependency, a licence and a supply-chain
/// entry for three `env::var` calls.
pub fn config_dir() -> Option<Utf8PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let appdata = std::env::var("APPDATA").ok()?;
        Some(Utf8PathBuf::from(appdata).join("yaz"))
    }

    #[cfg(target_os = "macos")]
    {
        Some(
            home_dir()?
                .join("Library")
                .join("Application Support")
                .join("yaz"),
        )
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
            if !xdg.is_empty() {
                return Some(Utf8PathBuf::from(xdg).join("yaz"));
            }
        }
        Some(home_dir()?.join(".config").join("yaz"))
    }
}

/// The user's home directory as UTF-8.
#[cfg(not(target_os = "windows"))]
fn home_dir() -> Option<Utf8PathBuf> {
    let raw = std::env::var_os("HOME")?;
    Utf8PathBuf::from_path_buf(std::path::PathBuf::from(raw)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> (tempfile::TempDir, Utf8PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let path = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        (dir, path)
    }

    #[test]
    fn settings_round_trip() {
        let (_guard, dir) = temp();
        let mut settings = Settings::default();
        settings.remember_project(Utf8Path::new("/projects/thesis"));
        settings.save(&dir).unwrap();

        let loaded = Settings::load(&dir);
        assert_eq!(loaded.recent_projects, settings.recent_projects);
        assert_eq!(loaded.theme, settings.theme);
    }

    #[test]
    fn absent_settings_are_defaults_rather_than_an_error() {
        let (_guard, dir) = temp();
        assert_eq!(Settings::load(&dir).recent_projects.len(), 0);
    }

    #[test]
    fn a_corrupt_file_does_not_stop_the_application_starting() {
        // The opposite of project settings, deliberately: these decide which
        // folders appear in a menu, and refusing to start over them would be a
        // worse failure than losing them.
        let (_guard, dir) = temp();
        std::fs::write(
            dir.join(Settings::FILE_NAME).as_std_path(),
            "not ] valid [ toml",
        )
        .unwrap();
        assert_eq!(Settings::load(&dir).theme, Settings::default().theme);
    }

    #[test]
    fn reopening_a_project_moves_it_to_the_front_rather_than_duplicating() {
        let mut settings = Settings::default();
        settings.remember_project(Utf8Path::new("/a"));
        settings.remember_project(Utf8Path::new("/b"));
        settings.remember_project(Utf8Path::new("/a"));

        assert_eq!(
            settings.recent_projects,
            vec![Utf8PathBuf::from("/a"), Utf8PathBuf::from("/b")],
            "the same project opened twice must appear once, at the top"
        );
    }

    #[test]
    fn the_list_is_bounded() {
        let mut settings = Settings::default();
        for n in 0..(RECENT_LIMIT + 5) {
            settings.remember_project(Utf8Path::new(&format!("/project-{n}")));
        }
        assert_eq!(settings.recent_projects.len(), RECENT_LIMIT);
        // Most recent first.
        assert_eq!(
            settings.recent_projects[0],
            Utf8PathBuf::from(format!("/project-{}", RECENT_LIMIT + 4))
        );
    }

    #[test]
    fn a_project_can_be_forgotten() {
        let mut settings = Settings::default();
        settings.remember_project(Utf8Path::new("/gone"));
        settings.forget_project(Utf8Path::new("/gone"));
        assert!(settings.recent_projects.is_empty());
    }

    #[test]
    fn latex_installs_round_trip() {
        let (_guard, dir) = temp();
        let mut settings = Settings::default();
        settings.latex_installs.push(LatexInstall {
            path: Utf8PathBuf::from("/opt/texlive/2024/bin/x86_64-linux"),
            engines: vec!["xelatex".to_owned(), "pdflatex".to_owned()],
            version: Some("XeTeX 3.141592653-2.6-0.999996".to_owned()),
        });
        settings.save(&dir).unwrap();

        let loaded = Settings::load(&dir);
        assert_eq!(loaded.latex_installs, settings.latex_installs);
    }

    #[test]
    fn a_settings_file_without_latex_installs_defaults_to_empty() {
        let (_guard, dir) = temp();
        std::fs::write(
            dir.join(Settings::FILE_NAME).as_std_path(),
            "theme = \"yaz\"\ncolour_mode = \"system\"\ninterface_locale = \"en-US\"\ncheck_for_updates = false\n",
        )
        .unwrap();
        assert!(Settings::load(&dir).latex_installs.is_empty());
    }
}

/**
 * The switches under View, remembered.
 *
 * Every one of them defaults to what a first run should look like rather than
 * to the type's own default, which is why they are spelled out: `false` for
 * `comments` would hide the author's own notes on a fresh install, and nobody
 * would know they had been hidden.
 */
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewPreferences {
    /// Whether LaTeX is drawn as styled text rather than shown as source.
    pub rich_text: bool,
    /// How the text is set: `plain`, `continuous` or `page`.
    pub document_view: String,
    /// How the gutter numbers lines: `absolute`, `relative` or `none`.
    pub line_numbering: String,
    /// Whether a line too long for the pane comes back round.
    pub wrap: bool,
    /// Whether the author's own comments are on screen.
    pub comments: bool,
    /// Whether an explicit line break shows as itself.
    pub line_breaks: bool,
    /// Whether the document's machinery is on screen.
    pub machinery: bool,
    /// Whether a table stays drawn while the caret is inside it.
    pub tables_locked: bool,
    /// Whether the page is drawn as white paper whatever the interface is.
    pub paper_light: bool,
    /// How large the text is drawn, as a percentage.
    pub zoom: u32,
    /// Whether the editor takes Vim keys.
    ///
    /// Not a view at all, and neither are the four below it. They are here
    /// because the question they answer is the same one — "how is yaz set up
    /// for me" — and splitting that across two files would mean two files to
    /// read before anybody could say whether a preference survives a restart.
    pub vim_mode: bool,
    /// Whether a save also records a version.
    pub autosave: bool,
    /// Whether build artefacts are drawn quietly rather than hidden.
    pub dim_build: bool,
    /// Whether dotted folders appear in the file list.
    pub show_hidden: bool,
    /// Whether formats yaz has no use for appear in the file list.
    pub show_other: bool,
    /// Whether what a compile produced appears in the file list.
    pub show_build: bool,
    /// Whether what `.gitignore` or `hide` leave out appears in the file list.
    /// Defaulted on its own: a settings file from before it has none, and a
    /// missing field would otherwise cost every other preference.
    #[serde(default)]
    pub show_ignored: bool,
    /// Whether the ribbon is expanded rather than collapsed to its tabs.
    pub ribbon_open: bool,
    /// How tall the ribbon's controls are: `regular` or `compact`.
    pub ribbon_height: String,
    /// Whether the ribbon runs down the side rather than across the top.
    pub ribbon_vertical: bool,
}

impl Default for ViewPreferences {
    fn default() -> Self {
        Self {
            rich_text: false,
            document_view: "continuous".to_owned(),
            line_numbering: "absolute".to_owned(),
            wrap: true,
            comments: true,
            vim_mode: false,
            autosave: false,
            dim_build: true,
            show_hidden: false,
            show_other: true,
            show_build: true,
            show_ignored: false,
            ribbon_open: true,
            ribbon_height: "regular".to_owned(),
            ribbon_vertical: false,
            line_breaks: false,
            machinery: false,
            tables_locked: false,
            paper_light: false,
            zoom: 100,
        }
    }
}
