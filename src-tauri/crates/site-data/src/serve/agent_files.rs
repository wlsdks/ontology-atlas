//! `scan_agent_files`, answered by the crate the app's command calls, over a repository the caller
//! sends as text instead of one bound on disk.

use std::collections::BTreeMap;

use agent_file_scan::experiments::{
    is_candidate_name, project_records, record_text, Candidate, CandidateText, ExperimentRecords,
    ExperimentText, EXPERIMENTS_FOLDER, RECORDS_READ_MAX, RECORD_MAX_BYTES,
};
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ExperimentsAsked {
    /// Each file's whole text by its path in the repository; only `docs/experiments/*.md` is read.
    files: BTreeMap<String, String>,
    /// The selected record's file name, for its text; absent for the list.
    file: Option<String>,
}

/// The candidates `files` holds directly in `docs/experiments`, greatest names first, and how many
/// past the newest the app reads.
fn candidates(files: &BTreeMap<String, String>) -> (Vec<(String, &String)>, usize) {
    let prefix = format!("{EXPERIMENTS_FOLDER}/");
    let mut found: Vec<(String, &String)> = files
        .iter()
        .filter_map(|(path, text)| {
            let name = path.strip_prefix(&prefix)?;
            is_candidate_name(name).then(|| (name.to_string(), text))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0));
    let more = found.len().saturating_sub(RECORDS_READ_MAX);
    found.truncate(RECORDS_READ_MAX);
    (found, more)
}

/// `read_harness_experiments`, by the projection the app's command calls. O(the records' bytes).
pub(super) fn answer_experiments(asked: ExperimentsAsked) -> ExperimentRecords {
    let (found, more) = candidates(&asked.files);
    let read = found
        .into_iter()
        .map(|(name, text)| {
            let text = if text.len() as u64 > RECORD_MAX_BYTES {
                CandidateText::TooLarge {
                    head: text.chars().take(4096).collect(),
                }
            } else {
                CandidateText::Text(text.clone())
            };
            Candidate { name, text }
        })
        .collect();
    project_records(read, more)
}

/// `read_harness_experiment_text`: the selected record's text, refused as the app refuses it.
pub(super) fn answer_experiment_text(asked: ExperimentsAsked) -> Result<ExperimentText, String> {
    let file = asked.file.unwrap_or_default();
    if !is_candidate_name(&file) {
        return Err("harness-path-invalid".into());
    }
    let text = asked
        .files
        .get(&format!("{EXPERIMENTS_FOLDER}/{file}"))
        .ok_or_else(|| "harness-path-missing".to_string())?;
    if text.len() as u64 > RECORD_MAX_BYTES {
        return Err("harness-file-too-large".into());
    }
    record_text(&file, text.clone(), text.len() as u64)
        .ok_or_else(|| "harness-experiment-not-a-record".to_string())
}
