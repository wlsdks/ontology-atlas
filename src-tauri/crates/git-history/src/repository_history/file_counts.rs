//! How many files each commit of a page changed.

use std::collections::BTreeMap;
use std::time::Duration;

use super::super::repo::{find_repo_root, valid_hash};
use super::super::runner::run_git_while_within;
use atlas_contract::Count;
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;
use shown_changes::withheld::{RENAMES, UNPAIRED};

/// The files of each of `commits` against its first parent and by its hash. A commit Git could not tell
/// of is left out. `None` outside a repository.
pub(crate) fn changed_file_counts(
    vault: &GrantedVault,
    commits: &[&str],
    limit: Duration,
) -> Result<Option<BTreeMap<String, Count>>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    if !commits.iter().all(|commit| valid_hash(commit)) {
        return Err(coded("git-command-failed", "not a page of commits"));
    }
    if commits.is_empty() {
        return Ok(Some(BTreeMap::new()));
    }
    let read = |pairs: &[&str]| {
        let log = [
            "-c",
            "log.showRoot=true",
            "log",
            "--no-walk=unsorted",
            "--diff-merges=first-parent",
            "--format=tformat:%x00%H",
            "--name-only",
            "-z",
        ];
        let args = [&log[..], pairs, &["--end-of-options"], commits, &["--"]].concat();
        let mut counted = Counted::default();
        let is_read = run_git_while_within(&repo_root, &args, Some(limit), |printed| {
            counted.take(printed);
            true
        });
        is_read.map(|is_read| is_read.then_some(counted.files))
    };
    // A renamed file is told by the texts, which a partial clone does not hold.
    let files = match read(&RENAMES)? {
        Some(files) => files,
        None => read(&UNPAIRED)?.ok_or_else(|| coded("git-command-failed", "git log"))?,
    };
    let counts = files
        .into_iter()
        .map(|(hash, files)| (hash, Count::of(files)));
    Ok(Some(counts.collect()))
}

/// Counts as Git prints: each commit an empty text and its hash, then its files, every one ended by a
/// NUL. No file has an empty name.
#[derive(Default)]
struct Counted {
    files: BTreeMap<String, u64>,
    commit: Option<String>,
    text: Vec<u8>,
    names_commit: bool,
}

impl Counted {
    fn take(&mut self, printed: &[u8]) {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            self.text.extend_from_slice(part);
            if self.text.pop_if(|last| *last == 0).is_none() {
                break;
            }
            let text = std::mem::take(&mut self.text);
            if text.is_empty() {
                self.names_commit = true;
            } else if self.names_commit {
                let hash = String::from_utf8_lossy(&text).into_owned();
                self.files.insert(hash.clone(), 0);
                self.commit = Some(hash);
                self.names_commit = false;
            } else if let Some(count) = self
                .commit
                .as_ref()
                .and_then(|hash| self.files.get_mut(hash))
            {
                *count += 1;
            }
        }
    }
}
