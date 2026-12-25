//! Each cited file at a commit and in the working tree, as text, to tell
//! whether only comments, imports or layout changed since a concept's document was written.
//! Reading, bounds and name refusals are `source-scan`'s, which the MCP server also uses; the
//! comparison itself is `source-scan`'s too (`crates/source-scan/src/comparable_code.rs`).
//! This side adds the app's own refusal of names the code reader will not open.

use std::path::{Path, PathBuf};

use confined_files::{DiskSource, MAX_EVIDENCE_TEXT_BYTES, ReadBudget, ScanRoots};
use hardened_git::RepoPath;
use source_scan::{EvidenceFiles, EvidenceReading, EvidenceRequest, read_evidence_pairs};

use super::super::runner::hardened_repository;
use connected_code::code_reader::refusal::path_refusal;

#[cfg(test)]
mod tests;

/// The working tree as the app reads it: the shared reader inside the repository, and the code
/// reader's refusal of a name, as asked and as its link resolves.
struct AppEvidenceFiles {
    root: PathBuf,
    disk: Option<DiskSource>,
}

impl AppEvidenceFiles {
    fn new(repo_root: &Path) -> Self {
        let root = confined_files::real_path(repo_root).unwrap_or_else(|_| repo_root.to_path_buf());
        let disk = ScanRoots::new(root.clone(), root.clone())
            .ok()
            .and_then(|roots| roots.allow(&root, "repository").ok())
            .map(|source| DiskSource::new(&source, MAX_EVIDENCE_TEXT_BYTES));
        Self { root, disk }
    }
}

impl EvidenceFiles for AppEvidenceFiles {
    fn refuses(&self, path: &RepoPath) -> bool {
        path_refusal(path.as_str()).is_some()
    }

    fn working_text(&self, path: &RepoPath, budget: &mut ReadBudget) -> Option<String> {
        let real = confined_files::real_path(&self.root.join(path.as_str())).ok()?;
        let resolved: Vec<&str> = real
            .strip_prefix(&self.root)
            .ok()?
            .components()
            .map(|part| part.as_os_str().to_str())
            .collect::<Option<_>>()?;
        if resolved.is_empty() || path_refusal(&resolved.join("/")).is_some() {
            return None;
        }
        self.disk
            .as_ref()?
            .read_evidence_text(Path::new(path.as_str()), budget)
    }
}

/// Reads each (commit, repository path) pair, in the order asked. A path that could climb out of
/// the repository, read as an option, reach outside it through a link, or name a hidden or
/// key-holding file, as asked or as its link resolves, is refused and answers `None` on both sides,
/// as one that is absent, binary, not UTF-8 or over 1 MiB does.
pub(super) fn read_text_pairs(
    repo_root: &Path,
    pairs: &[EvidenceRequest<'_>],
) -> Vec<EvidenceReading> {
    read_evidence_pairs(
        &hardened_repository(repo_root),
        &RepoPath::root(),
        &AppEvidenceFiles::new(repo_root),
        pairs,
    )
}
