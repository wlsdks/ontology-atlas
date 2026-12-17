//! `scan_agent_files`, answered by the crate the app's command calls, over a repository the caller
//! sends as text instead of one bound on disk.

use std::collections::BTreeMap;

use agent_file_scan::{scan_agent_files, AgentFileScan, FileTree, ScanProgress};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ScanAsked {
    /// Each file's whole text by its path in the repository.
    files: BTreeMap<String, String>,
    /// Paths the app's read refuses, with the code it refuses them with.
    #[serde(default)]
    refused: BTreeMap<String, String>,
    /// The ontology folder inside the checkout, as the app finds it from the vault's place.
    excluded_folder: Option<String>,
}

/// The scan, and each step the app's command sends before it.
#[derive(Debug, Serialize)]
pub(super) struct ScanAnswer {
    scan: AgentFileScan,
    progress: Vec<ScanProgress>,
}

/// O(the agent files read, and their bytes).
pub(super) fn answer_scan(asked: ScanAsked) -> Result<ScanAnswer, String> {
    let tree = FileTree {
        files: asked.files,
        refused: asked.refused,
    };
    let mut progress = Vec::new();
    let scan = scan_agent_files(&tree, asked.excluded_folder.as_deref(), |step| {
        progress.push(step)
    })
    .map_err(|refusal| refusal.0)?;
    Ok(ScanAnswer { scan, progress })
}
