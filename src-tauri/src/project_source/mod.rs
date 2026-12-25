#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod continuity;
pub(crate) mod screen;

use serde::Serialize;
use std::path::Path;

use crate::git::run_source_git;
use crate::vault::GrantedSource;

use project_source::source_digest;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectSourceInspection {
    root_path: String,
    source_id: String,
    kind: String,
    revision: String,
    fingerprint: String,
    dirty: Option<bool>,
    truncated: bool,
    files: Vec<String>,
}

/// `vault_root`, when given and inside the source, is left out of the probe. The probe is the
/// `project-source` crate's, the one the Rust MCP server measures a folder with, so a receipt either
/// side minted reads as current on the other.
#[tauri::command(async)]
pub(crate) fn inspect_project_source(
    root_path: String,
    vault_root: Option<String>,
) -> Result<ProjectSourceInspection, String> {
    crate::blocking::in_place(|| {
        let selected_root = GrantedSource::named(&root_path)?;
        let probe = project_source::inspect_project_source(
            &selected_root,
            vault_root.as_deref().map(Path::new),
        )
        .map_err(|error| error.to_string())?;
        Ok(ProjectSourceInspection {
            root_path: probe.root_path,
            source_id: probe.source_id,
            kind: probe.kind.word().to_string(),
            revision: probe.revision,
            fingerprint: probe.fingerprint,
            dirty: probe.dirty,
            truncated: probe.truncated,
            files: probe.files,
        })
    })
}

#[cfg(test)]
mod tests;
