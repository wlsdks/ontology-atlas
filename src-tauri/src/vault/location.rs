use super::grants;
use super::scope::{canonical_root, may_look_at, vault_root_rejection};
use crate::blocking::run_blocking;
use std::fs;
use std::path::{Path, PathBuf};

#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
/// Not `async`: `NSOpenPanel` must run on the macOS main thread with its own modal
/// loop, so moving it to a worker would break it.
#[tauri::command]
pub(crate) fn pick_vault_directory(dialog_title: String) -> Result<Option<String>, String> {
    // The window's title comes from the screen, which knows the reader's language.
    let Some(picked) = rfd::FileDialog::new()
        .set_title(&dialog_title)
        .pick_folder()
    else {
        return Ok(None);
    };
    let resolved = folder_to_look_through(&picked)?;
    // The native picker is a genuine user choice, so this is where a vault becomes a
    // granted root; the redirect into `<project>/atlas` stays inside it.
    choose(&resolved);
    Ok(Some(picked.to_string_lossy().to_string()))
}

/// As [`pick_vault_directory`], for a code folder: reading it is granted, and no write.
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
#[tauri::command(async)]
pub(crate) fn pick_source_directory(
    dialog_title: Option<String>,
) -> Result<Option<String>, String> {
    crate::blocking::in_place(|| {
        let title = dialog_title
            .as_deref()
            .unwrap_or("Select connected code folder");
        rfd::FileDialog::new()
            .set_title(title)
            .pick_folder()
            .map(|path| grant_selected_source(&path))
            .transpose()
    })
}

fn grant_selected_source(path: &Path) -> Result<String, String> {
    let root = crate::verbatim::canonicalize(path).map_err(|error| error.to_string())?;
    if !root.is_dir() {
        return Err("source root must be a directory".into());
    }
    if let Some(reason) = vault_root_rejection(&root) {
        return Err(format!("source-root-rejected:{reason}"));
    }
    grants::grant_source_root(&root);
    Ok(root.to_string_lossy().into_owned())
}

/// The real place of a folder the person picked to look through, past the picker's refusals. It grants
/// nothing: what they then open of it does. A path that does not resolve is judged as picked, and a
/// refusal is a stable code, so translation stays on the screen.
pub(crate) fn folder_to_look_through(picked: &Path) -> Result<PathBuf, String> {
    let resolved = crate::verbatim::canonicalize(picked).unwrap_or_else(|_| picked.to_path_buf());
    match vault_root_rejection(&resolved) {
        Some(reason) => Err(format!("vault-root-rejected:{reason}")),
        None => Ok(resolved),
    }
}

/// Whether a project of a picked folder may be opened: a real place that a picker accepts, so not one
/// that a link took the place of.
pub(crate) fn may_open_project(project: &Path) -> bool {
    // In whichever spelling Windows gives a long path.
    let is_itself = confined_files::real_path(project).is_ok_and(|real| {
        confined_files::is_within(&real, project) && confined_files::is_within(project, &real)
    });
    is_itself && project.is_dir() && vault_root_rejection(project).is_none()
}

/// The folder at `path`, where Atlas may read it.
pub(crate) fn open_granted(path: &Path) -> Option<confined_files::VaultRoot> {
    let granted = super::GrantedVault::named(&path.to_string_lossy()).ok()?;
    granted.open().ok()
}

/// Lets Atlas open each of `projects`, which [`may_open_project`] accepted, until it quits.
pub(crate) fn allow_chosen_projects(projects: &[PathBuf]) {
    grants::grant_chosen_projects(projects);
    for project in projects {
        super::undo_store::chosen_again(project);
    }
}

/// Lets Atlas open the folder at `place`, which [`may_open_project`] accepted, as one. Opening it then
/// records it, as after the system's panel.
pub(crate) fn allow_as_one(place: &Path) {
    choose(place);
}

/// The person picked `resolved`, a real path past the picker's refusals.
pub(super) fn choose(resolved: &Path) {
    grants::grant_picked_root(resolved);
}

/// The person opened the folder at `root`, by picking `picked` when it is given. The pick is recorded
/// only now: one turned down, as at "Create an atlas folder?", has no row to take it back by.
pub(crate) fn opened(root: &Path, picked: Option<&Path>) {
    let kept = picked
        .filter(|picked| may_look_at(picked))
        .and_then(|picked| grants::keep_picked_root(picked, root));
    if let Some(picked) = kept {
        super::undo_store::chosen_again(&picked);
    }
}

#[tauri::command]
pub(crate) async fn open_vault_in_finder(root_path: String) -> Result<(), String> {
    run_blocking(move || open_vault_in_finder_blocking(&root_path)).await
}

pub(crate) fn open_vault_in_finder_blocking(root_path: &str) -> Result<(), String> {
    vault_in_finder(root_path).map_err(crate::app_shell::reveal_failure)
}

fn vault_in_finder(root_path: &str) -> Result<(), String> {
    // Only reveal a folder the user granted; an XSS must not open Finder anywhere.
    let root = canonical_root(root_path)?;
    // A `.app` passes `is_dir()` and `open` would launch it; the same gate as the vault
    // root, so the looser copy cannot win.
    if let Some(reason) = vault_root_rejection(&root) {
        return Err(format!("refusing to open this path: {reason}"));
    }

    #[cfg(target_os = "macos")]
    {
        // `-a Finder` also stops a bundle launching; both guards stay in case one comes loose.
        crate::app_shell::open_folder_in_finder(&root)
    }

    // Explorer and Linux file managers open the parent with the vault folder selected.
    #[cfg(not(target_os = "macos"))]
    {
        crate::app_shell::reveal_in_file_manager(&root)
    }
}

/// The "just start" container under `$HOME`, not Documents, which TCC protects with a
/// permission dialog. Pure for testing. Project vaults go to `<project>/atlas`
/// (`src/shared/lib/vault-folder/project-vault-dir.ts`).
pub(crate) fn default_vault_parent_dir(home: &Path) -> PathBuf {
    home.join("Ontology Atlas")
}

#[tauri::command]
pub(crate) fn ensure_default_vault_parent_dir() -> Result<String, String> {
    let home =
        crate::home::home_folder().ok_or_else(|| "the home folder is not known".to_string())?;
    let parent = default_vault_parent_dir(&home);
    fs::create_dir_all(&parent).map_err(|err| err.to_string())?;
    let canonical = crate::verbatim::canonicalize(&parent).map_err(|err| err.to_string())?;
    // Creating a vault under the app's own "just start" container is a granted operation, so the
    // create/list/write commands that follow are allowed.
    grants::grant_app_container(&canonical);
    Ok(canonical.to_string_lossy().to_string())
}

/// The app's "just start" container (`~/Ontology Atlas`), as the file system resolves it: a folder
/// made there is named by the person, and the container above it holds other folders, never one
/// project.
pub(crate) fn just_start_container() -> Option<PathBuf> {
    let home = crate::home::home_folder()?;
    crate::verbatim::canonicalize(default_vault_parent_dir(&home)).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_source_selection_grants_reading_without_vault_writes_or_parent_access() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-source-access");
        let source = root.join("source");
        fs::create_dir_all(&source).unwrap();
        let _scope = grants::EnforcedScope::granting(&[]);
        let chosen = grant_selected_source(&source).unwrap();
        assert!(crate::vault::GrantedSource::named(&chosen).is_ok());
        assert_eq!(
            crate::vault::GrantedVault::named(&chosen).unwrap_err(),
            "vault-root-not-granted"
        );
        assert_eq!(
            crate::vault::GrantedSource::named(root.to_str().unwrap()).unwrap_err(),
            "source-root-not-granted"
        );
    }

    #[test]
    fn open_vault_in_finder_rejects_non_directory_root() {
        let error = open_vault_in_finder_blocking("/path/that/does/not/exist").unwrap_err();
        assert!(error.starts_with("reveal-failed: "), "{error}");
    }

    #[test]
    fn just_start_container_sits_outside_the_protected_folders() {
        assert_eq!(
            default_vault_parent_dir(Path::new("/Users/me")),
            PathBuf::from("/Users/me/Ontology Atlas")
        );
        let path = default_vault_parent_dir(Path::new("/Users/me"));
        for protected in ["Documents", "Desktop", "Downloads"] {
            assert!(
                !path.iter().any(|part| part == protected),
                "just start would open a TCC prompt before the person has anything to consent about"
            );
        }
    }
}
