//! What the history and the working tree say of one folder's notes and of the code they cite, in
//! one read: the dates `kept_dates` holds, walked only for paths not dated yet, and the notes that
//! changed since their last commit. The answers made of it are `folder-answers`'s.

use std::collections::HashSet;
use std::path::{Path, PathBuf};

use confined_files::{FileStamp, now_nanoseconds};
use folder_answers::evidence::GitFacts;
use hardened_git::RepoPath;
use source_scan::{
    DATING_WINDOW_COMMITS, EvidenceRequest, MAX_EVIDENCE_PAIRS, WantedPath, date_paths,
};
use vault_validation::{EvidencePair, PathChange, is_same_code};

use super::super::changes::get_folder_changes;
use super::super::kept_dates::{DatesUnder, KeptDates, Walk};
use super::super::repo::vault_pathspec;
use super::super::runner::{hardened_repository, validate_vault_dir};
use super::text::read_text_pairs;
use super::{EvidencePlaces, MAX_ASKED_PATHS, PathLastChange, WorkingFiles, is_document};
use crate::coded_error::coded;

#[cfg(test)]
mod kept_reads_tests;
#[cfg(test)]
mod tests;

/// How often history may move under one read, as in a rebase, before the read is given up.
const MAX_ATTEMPTS: usize = 4;

/// One folder's history as it stood while it was read.
pub(crate) struct FolderHistory {
    pub(crate) facts: GitFacts,
    repo_root: PathBuf,
    /// What `kept_dates` knows it by; `None` when nothing read under it may be kept.
    history: Option<u64>,
}

/// Dates `documents`, paths under the granted folder `root`, and `cited`, paths under its
/// repository. `None` when history moved under every attempt. Fails for a folder in no repository
/// and a computer without Git.
pub(crate) fn folder_history(
    kept: &KeptDates,
    root: &Path,
    documents: &[String],
    cited: &[String],
) -> Result<Option<FolderHistory>, String> {
    folder_history_by(kept, root, documents, cited, &|repository, from, wanted| {
        date_paths(repository, Some(from), wanted, DATING_WINDOW_COMMITS)
    })
}

fn folder_history_by(
    kept: &KeptDates,
    root: &Path,
    documents: &[String],
    cited: &[String],
    walk: Walk<'_>,
) -> Result<Option<FolderHistory>, String> {
    let root = root
        .to_str()
        .ok_or_else(|| coded("vault-path-unresolvable", ""))?;
    let places = EvidencePlaces::of(root)?;
    let documents = documents.iter().filter_map(|raw| places.document(raw));
    let cited = cited.iter().filter_map(|raw| EvidencePlaces::code(raw));
    let mut wanted: Vec<WantedPath> = documents.chain(cited).take(MAX_ASKED_PATHS).collect();
    // One `git log` takes 512 paths in this order: neighbours share folders, so it opens a few of
    // them in every commit and not nearly all.
    wanted.sort_unstable_by(|a, b| {
        (!is_document(a), a.resolved.as_str()).cmp(&(!is_document(b), b.resolved.as_str()))
    });
    let repository = hardened_repository(&places.repo_root);
    for _ in 0..MAX_ATTEMPTS {
        // Status first: a commit in between leaves a note dated by its file, never by the commit
        // before.
        let uncommitted = uncommitted_documents(&places, root);
        let under = kept
            .dates_under(&repository, &wanted, walk)
            .map_err(|error| coded("git-not-runnable", error))?;
        if let Some(under) = under {
            return Ok(Some(places.history(&wanted, &under, uncommitted)));
        }
    }
    Ok(None)
}

/// The paths under the folder that differ from the last commit, or may: one Git could not compare
/// has no date a commit can vouch for. `None` when Git could not say.
fn uncommitted_documents(places: &EvidencePlaces, root: &str) -> Option<HashSet<String>> {
    let vault_dir = validate_vault_dir(root).ok()?;
    let pathspec = vault_pathspec(&places.repo_root, &vault_dir);
    let read = get_folder_changes(&places.repo_root, &pathspec).ok()?;
    let vault = places.vault.as_ref()?;
    let below = |path: &str| -> Option<String> {
        if *vault == RepoPath::root() {
            return Some(path.to_string());
        }
        let rest = path.strip_prefix(vault.as_str())?.strip_prefix('/')?;
        Some(rest.to_string())
    };
    let changed = read.rows.iter().map(|row| &row.path);
    let differing = changed.chain(&read.uncompared);
    Some(differing.filter_map(|path| below(path)).collect())
}

impl EvidencePlaces {
    fn history(
        self,
        wanted: &[WantedPath],
        under: &DatesUnder,
        uncommitted: Option<HashSet<String>>,
    ) -> FolderHistory {
        let mut facts = GitFacts {
            uncommitted,
            ..GitFacts::default()
        };
        for (path, dated) in wanted.iter().zip(&under.dates) {
            if is_document(path) {
                // The held folder has just read it, so the disk is not asked again.
                let change = PathChange {
                    exists: true,
                    is_dir: false,
                    last_changed_at: dated.as_ref().map(|commit| commit.committed_at.clone()),
                    last_commit: dated
                        .as_ref()
                        .map(|commit| commit.commit.as_str().to_string()),
                };
                facts.documents.insert(path.key.clone(), change);
            } else {
                let change = self.last_change(path, dated.as_deref());
                facts.cited.insert(path.key.clone(), change.into());
            }
        }
        FolderHistory {
            facts,
            repo_root: self.repo_root,
            history: under.history,
        }
    }
}

impl From<PathLastChange> for PathChange {
    fn from(change: PathLastChange) -> Self {
        Self {
            exists: change.exists,
            is_dir: change.is_dir,
            last_changed_at: change.last_changed_at,
            last_commit: change.last_commit,
        }
    }
}

impl FolderHistory {
    /// The `moved` pairs whose file differs only in comments, imports or layout from the commit's.
    /// A pair read before is read again only when its file changed or history moved; one that
    /// cannot be read stays moved.
    pub(crate) fn unchanged(
        &self,
        kept: &KeptDates,
        moved: Vec<EvidencePair>,
    ) -> HashSet<EvidencePair> {
        let disk = WorkingFiles::of(&self.repo_root);
        let mut unchanged = HashSet::new();
        let mut unread: Vec<(EvidencePair, Option<FileStamp>)> = Vec::new();
        for pair in moved {
            // Stamped before the file is read: a write in between gives another stamp.
            let stamp =
                RepoPath::new(&pair.1).and_then(|path| disk.stamp_at(&path, now_nanoseconds()));
            let known = self
                .history
                .zip(stamp)
                .and_then(|(history, stamp)| kept.verdict(history, &pair, stamp));
            match known {
                Some(true) => {
                    unchanged.insert(pair);
                }
                Some(false) => {}
                None => unread.push((pair, stamp)),
            }
        }
        let mut verdicts = Vec::new();
        for chunk in unread.chunks(MAX_EVIDENCE_PAIRS) {
            let requests: Vec<EvidenceRequest<'_>> = chunk
                .iter()
                .map(|((commit, path), _)| EvidenceRequest { path, commit })
                .collect();
            for ((pair, stamp), reading) in chunk
                .iter()
                .zip(read_text_pairs(&self.repo_root, &requests))
            {
                let (Some(before), Some(after)) = (reading.before, reading.after) else {
                    continue;
                };
                let is_unchanged = is_same_code(&pair.1, &before, &after);
                if is_unchanged {
                    unchanged.insert(pair.clone());
                }
                if let Some(stamp) = *stamp {
                    verdicts.push((pair.clone(), stamp, is_unchanged));
                }
            }
        }
        if let Some(history) = self.history {
            kept.keep_verdicts(history, verdicts);
        }
        unchanged
    }
}
