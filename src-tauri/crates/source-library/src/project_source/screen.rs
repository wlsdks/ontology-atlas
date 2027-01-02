//! What the screens ask about a project's connected code folder (`project_source::read_project_source`
//! and its neighbours). The vault and the code folder are checked against the person's grants here;
//! the folder a binding names is measured only through that check.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::io::ErrorKind;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use answer_format::iso_time::to_iso_string;
use confined_files::VaultRoot;
use project_source::{
    ProjectSourceBindings, ProjectSourceFailure, ProjectSourceMeasurement, ProjectSourceReading,
    ProjectSourceScope, ProposedProjectSource, SourceFolderStanding, SourceProbe,
};

use granted_vault::{GrantedSource, may_look_at, vault_root_rejection};

/// The vault as the person granted it; `None` answers as a folder that cannot be read.
fn open_vault(vault_path: &str) -> Option<VaultRoot> {
    granted_vault::GrantedVault::named(vault_path)
        .ok()?
        .open()
        .ok()
}

/// The probe of a granted folder; `None` when it is not granted or cannot be measured now.
fn probe_granted(vault: &VaultRoot, folder: &Path) -> Option<SourceProbe> {
    if !may_look_at(folder) {
        return None;
    }
    let folder = GrantedSource::named(&folder.to_string_lossy()).ok()?;
    project_source::inspect_project_source(&folder, Some(vault.path())).ok()
}

/// Whether a recorded code folder is not on the disk any more. Only an answer that says so counts:
/// one the system will not describe is there and unread. The record is a file anyone may have
/// written, so a path that leads to another computer is not looked at unless the person granted it.
pub(crate) fn is_gone(folder: &Path) -> bool {
    if !may_look_at(folder) {
        return false;
    }
    match std::fs::metadata(folder) {
        Ok(found) => !found.is_dir(),
        Err(error) => matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory),
    }
}

/// What a screen may say of the recorded folder. Listing it tells a grant macOS still withholds
/// from one that reads.
fn standing(folder: &Path) -> SourceFolderStanding {
    if !may_look_at(folder) {
        return SourceFolderStanding::Unreadable;
    }
    if is_gone(folder) {
        return SourceFolderStanding::Gone;
    }
    let listed = GrantedSource::named(&folder.to_string_lossy())
        .is_ok_and(|root| std::fs::read_dir(root).is_ok());
    if listed {
        SourceFolderStanding::Readable
    } else {
        SourceFolderStanding::Unreadable
    }
}

/// Every project's bound code folder. O(the binding file), and one look at each folder.
#[tauri::command(async)]
pub fn read_project_source_bindings(vault_path: String) -> ProjectSourceBindings {
    actor_kit::blocking::in_place(|| {
        open_vault(&vault_path).map_or_else(ProjectSourceBindings::unavailable, |vault| {
            project_source::read_project_source_bindings(vault.path(), may_look_at, is_gone)
        })
    })
}

/// The receipt of `project_slug`, judged. O(the project's notes), and one walk of the bound folder
/// when the stored receipt still matches the ontology.
#[tauri::command(async)]
pub fn read_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
) -> ProjectSourceReading {
    actor_kit::blocking::in_place(|| {
        let Some(vault) = open_vault(&vault_path) else {
            return ProjectSourceReading::unavailable(&project_slug);
        };
        project_source::read_project_source(&vault, &project_slug, &scope, standing, |folder| {
            probe_granted(&vault, folder)
        })
    })
}

/// The repository around the vault as a folder to connect, or `null`. One walk of that repository
/// and O(the project's notes); nothing is written.
#[tauri::command(async)]
pub fn propose_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
) -> Option<ProposedProjectSource> {
    actor_kit::blocking::in_place(|| {
        let vault = open_vault(&vault_path)?;
        let probe = probe_granted(&vault, vault.path())?;
        // A home folder kept in Git surrounds every vault in it, and is no project's code.
        if vault_root_rejection(Path::new(&probe.root_path)).is_some() {
            return None;
        }
        let declared = project_source::declared_source(&vault, &project_slug, &scope);
        project_source::propose_project_source(&declared, &project_slug, &probe)
    })
}

/// Measures `root_path`, or the folder the project is bound to, and stores the receipt. One walk of
/// the folder and O(the project's notes).
#[tauri::command(async)]
pub fn measure_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
    root_path: Option<String>,
) -> ProjectSourceMeasurement {
    actor_kit::blocking::in_place(|| {
        let Some(vault) = open_vault(&vault_path) else {
            return ProjectSourceMeasurement::failed(ProjectSourceFailure::SidecarUnavailable);
        };
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| {
                i64::try_from(elapsed.as_millis()).unwrap_or(i64::MAX)
            });
        project_source::measure_project_source(
            &vault,
            &project_slug,
            &scope,
            root_path.as_deref().map(Path::new),
            &to_iso_string(now_ms),
            standing,
            |folder| probe_granted(&vault, folder),
        )
    })
}

#[cfg(test)]
#[path = "screen_tests.rs"]
mod tests;
