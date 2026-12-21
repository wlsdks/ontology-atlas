#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod access;
pub(crate) mod continuity;
pub(crate) mod screen;

use crate::vault::scope::canonical_source_root;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;

pub(crate) use project_source::source_digest;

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

/// A source on a volume that stops answering, or one holding millions of untracked files, would
/// otherwise hold a blocking worker for good; the bound is the hardened reader's own.
const SOURCE_GIT_DEADLINE: Duration = Duration::from_secs(120);
/// Past the continuity file count (16,000) a listing is refused anyway; this only keeps a runaway
/// listing from being held whole first.
const SOURCE_GIT_MAX_OUTPUT: usize = 64 * 1024 * 1024;

pub(crate) fn run_source_git(root: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    run_source_git_within(root, args, SOURCE_GIT_DEADLINE)
}

/// A connected project source is untrusted repo content; the hardened runner refuses an embedded
/// bare repo, disables fsmonitor and hooks, and neutralises the source's own filters before git
/// reads it. It starts from the process environment, as the receipt probe of the same folder does.
fn run_source_git_within(
    root: &Path,
    args: &[&str],
    deadline: Duration,
) -> Result<Vec<u8>, String> {
    let owned: Vec<String> = args
        .iter()
        .map(|argument| (*argument).to_string())
        .collect();
    let mut invocation = hardened_git::GitInvocation::new(root, &owned);
    invocation.max_output = SOURCE_GIT_MAX_OUTPUT;
    invocation.timeout = Some(deadline);
    let output = hardened_git::run_git(invocation)
        .map_err(|err| format!("git source inspection failed: {err}"))?;
    if !output.success() {
        let detail = output
            .stderr_text()
            .lines()
            .find(|line| !line.trim().is_empty())
            .unwrap_or("unknown git error")
            .trim()
            .to_string();
        return Err(format!("git source inspection failed: {detail}"));
    }
    Ok(output.stdout)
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
        let selected_root = canonical_source_root(&root_path)?;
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
