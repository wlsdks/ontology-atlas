//! What the screens ask about a project's connected code folder (`project_source::read_project_source`
//! and its neighbours). The vault and the code folder are checked against the person's grants here;
//! the folder a binding names is measured only through that check.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use answer_format::iso_time::to_iso_string;
use confined_files::VaultRoot;
use project_source::{
    ProjectSourceBindings, ProjectSourceFailure, ProjectSourceMeasurement, ProjectSourceReading,
    ProjectSourceScope, ProposedProjectSource, SourceProbe,
};

use crate::vault::scope::canonical_source_root;

/// The vault as the person granted it; `None` answers as a folder that cannot be read.
fn open_vault(vault_path: &str) -> Option<VaultRoot> {
    VaultRoot::open(&crate::canonical_root(vault_path).ok()?).ok()
}

/// The probe of a granted folder; `None` when it is not granted or cannot be measured now.
fn probe_granted(vault: &VaultRoot, folder: &Path) -> Option<SourceProbe> {
    let folder = canonical_source_root(&folder.to_string_lossy()).ok()?;
    project_source::inspect_project_source(&folder, Some(vault.path())).ok()
}

/// Every project's bound code folder. O(the binding file).
#[tauri::command(async)]
pub(crate) fn read_project_source_bindings(vault_path: String) -> ProjectSourceBindings {
    crate::blocking::in_place(|| {
        open_vault(&vault_path).map_or_else(ProjectSourceBindings::unavailable, |vault| {
            project_source::read_project_source_bindings(vault.path())
        })
    })
}

/// The receipt of `project_slug`, judged. O(the project's notes), and one walk of the bound folder
/// when the stored receipt still matches the ontology.
#[tauri::command(async)]
pub(crate) fn read_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
) -> ProjectSourceReading {
    crate::blocking::in_place(|| {
        let Some(vault) = open_vault(&vault_path) else {
            return ProjectSourceReading::unavailable(&project_slug);
        };
        project_source::read_project_source(&vault, &project_slug, &scope, |folder| {
            probe_granted(&vault, folder)
        })
    })
}

/// The repository around the vault as a folder to connect, or `null`. One walk of that repository
/// and O(the project's notes); nothing is written.
#[tauri::command(async)]
pub(crate) fn propose_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
) -> Option<ProposedProjectSource> {
    crate::blocking::in_place(|| {
        let vault = open_vault(&vault_path)?;
        let probe = probe_granted(&vault, vault.path())?;
        let declared = project_source::declared_source(&vault, &project_slug, &scope);
        project_source::propose_project_source(&declared, &project_slug, &probe)
    })
}

/// Measures `root_path`, or the folder the project is bound to, and stores the receipt. One walk of
/// the folder and O(the project's notes).
#[tauri::command(async)]
pub(crate) fn measure_project_source(
    vault_path: String,
    project_slug: String,
    scope: ProjectSourceScope,
    root_path: Option<String>,
) -> ProjectSourceMeasurement {
    crate::blocking::in_place(|| {
        let Some(vault) = open_vault(&vault_path) else {
            return ProjectSourceMeasurement::Failed {
                failure: ProjectSourceFailure::SidecarUnavailable,
            };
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
            |folder| probe_granted(&vault, folder),
        )
    })
}

#[cfg(test)]
#[path = "screen_tests.rs"]
mod tests;
