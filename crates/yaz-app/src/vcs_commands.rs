//! Version control commands.
//!
//! # Switching it off never destroys anything
//!
//! Deactivating stops yaz recording versions. It does **not** remove `.git` or
//! touch the history, and there is deliberately no command that does. A toggle
//! that deleted a repository would be a single misclick between a writer and
//! every draft they have — and if they used git before yaz, it would be *their*
//! repository, with their branches and remotes in it.
//!
//! So "off" is a line in `yaz.toml`, and turning it back on finds the history
//! exactly where it was left.

use camino::{Utf8Path, Utf8PathBuf};
use serde::Serialize;

use yaz_core::project::{FolderLocks, ProjectSettings};
use yaz_vcs::{Author, BackendKind, ChangeSummary, Commit, Descriptive, FileChange, message};

use crate::commands::CommandError;

type Result<T> = std::result::Result<T, CommandError>;

/// How many versions the history tab asks for.
///
/// Enough to scroll through a paper's worth of drafts without turning the tab
/// into a paging exercise.
const HISTORY_LIMIT: usize = 200;

fn vcs_error(error: yaz_vcs::Error) -> CommandError {
    CommandError::new(error.message_key(), error)
}

fn canonical(root: &str) -> Result<Utf8PathBuf> {
    crate::commands::canonical_root(Utf8Path::new(root))
}

/// The backend a project is configured to use, if any.
fn configured(root: &Utf8Path) -> Result<Option<BackendKind>> {
    let settings = ProjectSettings::load(root)?;
    Ok(settings
        .version_control
        .as_deref()
        .and_then(BackendKind::from_id))
}

/// The backend whose history can be read: the one configured, or the
/// project's own git repository when nothing is. Reading needs no switch: a
/// project that is a repository already has its history, and showing an empty
/// tab beside it would say that nothing was kept.
fn readable(root: &Utf8Path) -> Result<Option<BackendKind>> {
    if let Some(kind) = configured(root)? {
        return Ok(Some(kind));
    }
    let git = yaz_vcs::backend(BackendKind::Git);
    let found = root.join(".git").as_std_path().exists() && git.is_available();
    Ok(found.then_some(BackendKind::Git))
}

/// Who records versions, when it is somebody other than yaz.
fn keeper(root: &Utf8Path) -> Result<Option<String>> {
    Ok(ProjectSettings::load(root)?
        .commits
        .filter(|who| !who.trim().is_empty() && who.trim() != "yaz"))
}

/// A project-relative path that stays inside the project, or `None`.
fn inside(path: &str) -> Option<&Utf8Path> {
    let path = Utf8Path::new(path);
    let plain = !path.as_str().is_empty()
        && path.is_relative()
        && path
            .components()
            .all(|part| matches!(part, camino::Utf8Component::Normal(_)));
    plain.then_some(path)
}

/// A backend a user could choose.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendInfo {
    /// Stable identifier.
    id: String,
    /// Message key naming it.
    label_key: String,
    /// Whether it can actually be used on this machine.
    available: bool,
}

/// The version-control state of a project, as the interface shows it.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VcsStatus {
    /// Whether yaz is recording versions for this project.
    enabled: bool,
    /// The backend in use, or the one that would be used.
    backend: String,
    /// Whether that backend works on this machine.
    available: bool,
    /// Whether the project already has a history.
    initialised: bool,
    /// Whether anything differs from the last recorded version.
    dirty: bool,
    /// The most recent version.
    head: Option<Commit>,
    /// The branch the project is on.
    branch: Option<String>,
    /// Who records versions instead of yaz (`commits` in `yaz.toml`), when
    /// somebody does: yaz then only reads.
    keeper: Option<String>,
}

/// Every backend, whether or not it works here.
///
/// Unavailable ones stay listed rather than hidden, for the same reason engines
/// do: "git is not installed" is actionable, and its silent absence is not.
#[tauri::command]
pub fn vcs_backends() -> Vec<BackendInfo> {
    [BackendKind::Git, BackendKind::Builtin]
        .into_iter()
        .map(|kind| BackendInfo {
            id: kind.id().to_owned(),
            label_key: kind.label_key().to_owned(),
            available: yaz_vcs::backend(kind).is_available(),
        })
        .collect()
}

/// Whether a project is being recorded, and what state its history is in.
#[tauri::command]
pub fn vcs_status(root: String) -> Result<VcsStatus> {
    let root = canonical(&root)?;
    let configured = configured(&root)?;
    // With nothing configured, report against the backend that *would* be used,
    // so the interface can say "git is available" before anything is switched on.
    let kind = configured.unwrap_or_default();
    let backend = yaz_vcs::backend(kind);

    let status = backend.status(&root).map_err(vcs_error)?;
    Ok(VcsStatus {
        enabled: configured.is_some(),
        backend: kind.id().to_owned(),
        available: backend.is_available(),
        initialised: status.initialised,
        dirty: status.dirty,
        head: status.head,
        branch: status.branch,
        keeper: keeper(&root)?,
    })
}

/// Start recording versions, creating the repository if there is none.
#[tauri::command]
pub fn vcs_enable(root: String, backend: String) -> Result<VcsStatus> {
    let root_path = canonical(&root)?;
    let kind = BackendKind::from_id(&backend)
        .ok_or_else(|| CommandError::new("vcs-error-unknown-backend", &backend))?;

    let vcs = yaz_vcs::backend(kind);
    if !vcs.is_available() {
        return Err(vcs_error(yaz_vcs::Error::Unavailable {
            backend: kind.id(),
        }));
    }
    vcs.initialise(&root_path).map_err(vcs_error)?;

    ProjectSettings::update(&root_path, |settings| {
        settings.version_control = Some(kind.id().to_owned());
    })?;

    vcs_status(root)
}

/// Stop recording versions.
///
/// Leaves the repository and every recorded version untouched; see the module
/// docs for why there is no command that removes them.
#[tauri::command]
pub fn vcs_disable(root: String) -> Result<VcsStatus> {
    let root_path = canonical(&root)?;
    ProjectSettings::update(&root_path, |settings| settings.version_control = None)?;
    vcs_status(root)
}

/// Record a version.
///
/// `message` is what the author wrote. When it is absent or blank the message is
/// generated — today from the change list, later possibly by a model. That
/// precedence lives in [`yaz_vcs::message::resolve`] so nothing can quietly
/// overrule a person.
///
/// `paths` names the files to record, leaving every other change as it is;
/// without it, everything that changed. `author` is whom it is recorded in
/// the name of: the person signed in at a server, whose sandbox has no git
/// identity of its own. Refused where `yaz.toml` says somebody else records
/// versions (`commits`).
#[tauri::command]
pub fn vcs_commit(
    locks: tauri::State<'_, FolderLocks>,
    root: String,
    message: Option<String>,
    paths: Option<Vec<String>>,
    author: Option<Author>,
) -> Result<Option<Commit>> {
    commit(&locks, root, message, paths, author)
}

/// [`vcs_commit`] without the Tauri state.
fn commit(
    locks: &FolderLocks,
    root: String,
    message: Option<String>,
    paths: Option<Vec<String>>,
    author: Option<Author>,
) -> Result<Option<Commit>> {
    let root = canonical(&root)?;
    // Not while a compile is writing `build/` or a restore is rewriting files.
    let _folder = locks.lock(&root)?;
    if let Some(who) = keeper(&root)? {
        return Err(CommandError::new(
            "vcs-error-kept-elsewhere",
            format!("versions of this project are recorded by {who}"),
        ));
    }
    // Choosing files is recording into a repository that is there, switch or
    // no switch; recording everything on save needs the switch.
    let kind = match (&paths, configured(&root)?) {
        (_, Some(kind)) => kind,
        (Some(_), None) => match readable(&root)? {
            Some(kind) => kind,
            None => return Err(vcs_error(yaz_vcs::Error::NotInitialised)),
        },
        // Saving a project that is not being recorded is not an error; it is
        // simply a save.
        (None, None) => return Ok(None),
    };
    let author = author.filter(|author| !author.name.trim().is_empty());

    let backend = yaz_vcs::backend(kind);
    let mut changes = backend.changes(&root).map_err(vcs_error)?;
    let Some(paths) = paths else {
        let summary = ChangeSummary::new(changes);
        let text = message::resolve(message.as_deref(), &Descriptive, &summary);
        return backend.commit(&root, &text).map_err(vcs_error);
    };

    let mut chosen = Vec::with_capacity(paths.len());
    for given in &paths {
        chosen.push(
            inside(given).ok_or_else(|| CommandError::new("vcs-error-paths", given.clone()))?,
        );
    }
    if chosen.is_empty() {
        return Ok(None);
    }
    changes.retain(|change| chosen.iter().any(|path| path.as_str() == change.path));
    let summary = ChangeSummary::new(changes);
    let text = message::resolve(message.as_deref(), &Descriptive, &summary);
    backend
        .commit_files_as(&root, &text, &chosen, author.as_ref())
        .map_err(vcs_error)
}

/// The files that differ from the last version, in a project whose history
/// can be read (see [`readable`]). Empty in one that has none.
#[tauri::command]
pub fn vcs_changes(root: String) -> Result<Vec<FileChange>> {
    let root = canonical(&root)?;
    let Some(kind) = readable(&root)? else {
        return Ok(Vec::new());
    };
    yaz_vcs::backend(kind).changes(&root).map_err(vcs_error)
}

/// How one file differs from the last version, as a unified diff.
#[tauri::command]
pub fn vcs_diff(root: String, path: String) -> Result<String> {
    let root = canonical(&root)?;
    let relative =
        inside(&path).ok_or_else(|| CommandError::new("vcs-error-paths", path.clone()))?;
    let Some(kind) = readable(&root)? else {
        return Err(vcs_error(yaz_vcs::Error::NotInitialised));
    };
    yaz_vcs::backend(kind)
        .diff(&root, relative)
        .map_err(vcs_error)
}

/// Recorded versions, most recent first.
#[tauri::command]
pub fn vcs_history(root: String) -> Result<Vec<Commit>> {
    let root = canonical(&root)?;
    let Some(kind) = readable(&root)? else {
        return Ok(Vec::new());
    };
    yaz_vcs::backend(kind)
        .history(&root, HISTORY_LIMIT)
        .map_err(vcs_error)
}

/// The versions that changed one file, most recent first.
#[tauri::command]
pub fn vcs_history_of(root: String, path: String) -> Result<Vec<Commit>> {
    let root = canonical(&root)?;
    let relative =
        inside(&path).ok_or_else(|| CommandError::new("vcs-error-paths", path.clone()))?;
    let Some(kind) = readable(&root)? else {
        return Ok(Vec::new());
    };
    yaz_vcs::backend(kind)
        .history_of(&root, relative, HISTORY_LIMIT)
        .map_err(vcs_error)
}

/// The files a version changed against the one before it.
#[tauri::command]
pub fn vcs_files_changed(root: String, commit: String) -> Result<Vec<FileChange>> {
    let root = canonical(&root)?;
    let Some(kind) = readable(&root)? else {
        return Ok(Vec::new());
    };
    yaz_vcs::backend(kind)
        .files_changed(&root, &commit)
        .map_err(vcs_error)
}

/// One file's text as a version recorded it; `None` when that version has no
/// such file, or it is not text.
#[tauri::command]
pub fn vcs_file_at(root: String, commit: String, path: String) -> Result<Option<String>> {
    let root = canonical(&root)?;
    let relative =
        inside(&path).ok_or_else(|| CommandError::new("vcs-error-paths", path.clone()))?;
    let Some(kind) = readable(&root)? else {
        return Err(vcs_error(yaz_vcs::Error::NotInitialised));
    };
    yaz_vcs::backend(kind)
        .file_at(&root, &commit, relative)
        .map_err(vcs_error)
}

/// Put one file back to how a version recorded it.
#[tauri::command]
pub fn vcs_restore_file(
    locks: tauri::State<'_, FolderLocks>,
    root: String,
    commit: String,
    path: String,
) -> Result<()> {
    let root = canonical(&root)?;
    let relative =
        inside(&path).ok_or_else(|| CommandError::new("vcs-error-paths", path.clone()))?;
    let _folder = locks.lock(&root)?;
    let Some(kind) = readable(&root)? else {
        return Err(vcs_error(yaz_vcs::Error::NotInitialised));
    };
    yaz_vcs::backend(kind)
        .restore_file(&root, &commit, relative)
        .map_err(vcs_error)
}

/// Put the project back to a recorded version.
#[tauri::command]
pub fn vcs_restore(
    locks: tauri::State<'_, FolderLocks>,
    root: String,
    commit: String,
) -> Result<()> {
    let root = canonical(&root)?;
    let _folder = locks.lock(&root)?;
    let kind = configured(&root)?
        .ok_or_else(|| CommandError::new("vcs-error-not-initialised", "version control is off"))?;
    yaz_vcs::backend(kind)
        .restore(&root, &commit)
        .map_err(vcs_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_backend_is_listed_whether_or_not_it_works_here() {
        // Hiding an unavailable backend leaves somebody hunting for an option
        // the documentation mentions.
        let backends = vcs_backends();
        assert_eq!(backends.len(), 2);
        assert!(backends.iter().any(|b| b.id == "git"));
        assert!(backends.iter().any(|b| b.id == "builtin"));
    }

    #[test]
    fn the_builtin_backend_is_never_reported_as_available() {
        let backends = vcs_backends();
        let builtin = backends.iter().find(|b| b.id == "builtin").unwrap();
        assert!(
            !builtin.available,
            "the placeholder must not look usable, or somebody switches it on \
             and believes their work is being recorded"
        );
    }

    #[test]
    fn an_unknown_backend_is_refused_rather_than_substituted() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        let error = vcs_enable(root, "mercurial".to_owned()).unwrap_err();
        assert_eq!(error.message_key(), "vcs-error-unknown-backend");
    }

    #[test]
    fn disabling_leaves_the_history_in_place() {
        // The whole safety argument: off is a settings line, not a deletion.
        let dir = tempfile::tempdir().unwrap();
        let root_path = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        let root = root_path.to_string();

        let git = yaz_vcs::backend(BackendKind::Git);
        if !git.is_available() {
            return;
        }
        std::fs::write(root_path.join("main.tex").as_std_path(), "x\n").unwrap();

        vcs_enable(root.clone(), "git".to_owned()).unwrap();
        commit(
            &FolderLocks::default(),
            root.clone(),
            Some("First".to_owned()),
            None,
            None,
        )
        .unwrap()
        .unwrap();

        let after = vcs_disable(root.clone()).unwrap();
        assert!(!after.enabled);
        assert!(
            root_path.join(".git").as_std_path().is_dir(),
            "disabling deleted the repository"
        );

        // And switching back on finds the history where it was left.
        let again = vcs_enable(root.clone(), "git".to_owned()).unwrap();
        assert!(again.enabled);
        assert_eq!(vcs_history(root).unwrap().len(), 1);
    }

    #[test]
    fn committing_an_untracked_project_is_a_no_op_rather_than_an_error() {
        // Ctrl+S in a project that is not being recorded is just a save.
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        assert!(
            commit(&FolderLocks::default(), root.clone(), None, None, None)
                .unwrap()
                .is_none()
        );
        assert!(vcs_history(root).unwrap().is_empty());
    }

    #[test]
    fn a_repository_is_read_without_the_switch_and_a_keeper_stops_commits() {
        let dir = tempfile::tempdir().unwrap();
        let root_path = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        let root = root_path.to_string();
        if !yaz_vcs::backend(BackendKind::Git).is_available() {
            return;
        }
        std::fs::write(root_path.join("main.tex").as_std_path(), "x\n").unwrap();
        std::fs::write(root_path.join("data.csv").as_std_path(), "1,2\n").unwrap();
        let git = |args: &[&str]| {
            std::process::Command::new("git")
                .args(args)
                .current_dir(root_path.as_std_path())
                .status()
                .unwrap()
        };
        git(&["init", "-q"]);
        git(&[
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@x",
            "commit",
            "-q",
            "--allow-empty",
            "-m",
            "Start",
        ]);

        // Read without `version_control`.
        let status = vcs_status(root.clone()).unwrap();
        assert!(!status.enabled && status.initialised);
        assert_eq!(vcs_history(root.clone()).unwrap().len(), 1);
        assert_eq!(vcs_changes(root.clone()).unwrap().len(), 2);
        assert!(
            vcs_diff(root.clone(), "main.tex".to_owned())
                .unwrap()
                .contains("+x")
        );
        assert!(vcs_diff(root.clone(), "../x".to_owned()).is_err());

        // Chosen files only, in somebody's name.
        let author = Author {
            name: "Ada".to_owned(),
            email: "ada@x".to_owned(),
        };
        let made = commit(
            &FolderLocks::default(),
            root.clone(),
            Some("Text".to_owned()),
            Some(vec!["main.tex".to_owned()]),
            Some(author),
        )
        .unwrap()
        .unwrap();
        assert_eq!(made.author, "Ada");
        let left = vcs_changes(root.clone()).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].path, "data.csv");

        // Somebody else records versions: yaz only reads.
        ProjectSettings::update(&root_path, |settings| {
            settings.commits = Some("paper".to_owned())
        })
        .unwrap();
        assert_eq!(
            vcs_status(root.clone()).unwrap().keeper.as_deref(),
            Some("paper")
        );
        assert!(
            commit(
                &FolderLocks::default(),
                root.clone(),
                None,
                Some(vec!["data.csv".to_owned()]),
                None,
            )
            .is_err()
        );
    }
}
