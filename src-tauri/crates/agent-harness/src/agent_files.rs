//! The Harness tab's one pass over a project's connected repository (`agent-file-scan`), each
//! question answered through `harness_source`'s checked reads.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Path, PathBuf};

use agent_file_scan::experiments::{ExperimentRecords, ExperimentText};
use agent_file_scan::{
    AgentFileScan, AgentFileSource, EntryKind, FolderEntry, Refusal, ScanProgress, SkipReason,
    SourceText, scan_agent_files as scan,
};
use tauri::ipc::Channel;

use connected_code::harness_source::{
    CodeFolder, SourceEntryKind, authorized_source_root, list_directory, opened_source_root,
    own_folder_root, path_exists, read_experiment_records, read_experiment_text, read_text,
};

#[cfg(test)]
mod tests;

/// The repository a binding names, opened once for the scan.
struct Repository {
    folder: CodeFolder,
}

impl AgentFileSource for Repository {
    fn list(&self, path: &str) -> Result<Vec<FolderEntry>, Refusal> {
        let entries = list_directory(&self.folder, path).map_err(Refusal)?;
        Ok(entries
            .into_iter()
            .map(|entry| FolderEntry {
                name: entry.name,
                kind: match entry.kind {
                    SourceEntryKind::File => EntryKind::File,
                    SourceEntryKind::Directory => EntryKind::Directory,
                    SourceEntryKind::Link => EntryKind::LeftOut(SkipReason::Link),
                    SourceEntryKind::InTheCloud => EntryKind::LeftOut(SkipReason::InTheCloud),
                },
            })
            .collect())
    }

    fn read(&self, path: &str) -> Result<SourceText, Refusal> {
        let file = read_text(&self.folder, path).map_err(Refusal)?;
        Ok(SourceText {
            text: file.text,
            bytes: file.bytes,
        })
    }

    fn exists(&self, path: &str) -> bool {
        path_exists(&self.folder, path).unwrap_or(false)
    }
}

/// An ontology folder inside the checkout is not one of the repository's own top-level folders.
fn folder_of_vault(root: &Path, vault_path: &str) -> Option<String> {
    let vault = granted_vault::GrantedVault::named(vault_path).ok()?;
    let below = vault.strip_prefix(root).ok()?;
    connected_code::harness_source::relative_text(below).filter(|folder| !folder.is_empty())
}

/// Scans the repository bound to `project_slug` in the vault at `vault_path`, or with no project the
/// one opened around the vault, else the vault when it is code itself. The page sends no source path. O(the agent files read, and their bytes).
fn scan_repository(
    vault_path: &str,
    project_slug: Option<&str>,
    report: impl FnMut(ScanProgress),
) -> Result<AgentFileScan, String> {
    let root = match project_slug {
        Some(project) => authorized_source_root(vault_path, project),
        None => opened_source_root(vault_path),
    }
    .map_err(granted_vault::explain_refusal)?;
    scan_root(root, vault_path, report)
}

/// Scans the folder at `vault_path` itself, for a map with no code folder recorded.
fn scan_own_folder(
    vault_path: &str,
    report: impl FnMut(ScanProgress),
) -> Result<AgentFileScan, String> {
    let root = own_folder_root(vault_path).map_err(granted_vault::explain_refusal)?;
    scan_root(root, vault_path, report)
}

fn scan_root(
    root: PathBuf,
    vault_path: &str,
    report: impl FnMut(ScanProgress),
) -> Result<AgentFileScan, String> {
    let excluded = folder_of_vault(&root, vault_path);
    let folder = CodeFolder::open(&root)?;
    let repository = Repository { folder };
    scan(&repository, excluded.as_deref(), report).map_err(|refusal| refusal.0)
}

/// [`scan_own_folder`] or [`scan_repository`], each step sent to `progress` as it finishes.
#[tauri::command(async)]
pub fn scan_agent_files(
    vault_path: String,
    project_slug: Option<String>,
    own_folder: bool,
    progress: Channel<ScanProgress>,
) -> Result<AgentFileScan, String> {
    actor_kit::blocking::in_place(|| {
        let report = |step| {
            // A page that has gone has no use for the steps.
            let _ = progress.send(step);
        };
        if own_folder {
            scan_own_folder(&vault_path, report)
        } else {
            scan_repository(&vault_path, project_slug.as_deref(), report)
        }
    })
}

/// Harness › Experiments' list from the repository bound to `project_slug`: each declared
/// record's fields, never its text. Its own pass over `docs/experiments`, read beside the scan and
/// never failing it. O(the folder's names, and the newest 2,000 records' bytes).
#[tauri::command(async)]
pub fn read_harness_experiments(
    vault_path: String,
    project_slug: String,
) -> Result<ExperimentRecords, String> {
    actor_kit::blocking::in_place(|| {
        let root = authorized_source_root(&vault_path, &project_slug)?;
        read_experiment_records(&CodeFolder::open(&root)?)
    })
}

/// The text of the one record selected in Harness › Experiments, by its file name in
/// `docs/experiments`. O(the record, at most 256 KiB).
#[tauri::command(async)]
pub fn read_harness_experiment_text(
    vault_path: String,
    project_slug: String,
    file: String,
) -> Result<ExperimentText, String> {
    actor_kit::blocking::in_place(|| {
        let root = authorized_source_root(&vault_path, &project_slug)?;
        read_experiment_text(&CodeFolder::open(&root)?, &file)
    })
}
