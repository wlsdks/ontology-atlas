//! How many files each commit of a page changed.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use super::super::repo::{find_repo_root, valid_hash};
use super::super::runner::run_git_while;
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
    let deadline = Instant::now() + limit;
    let read = |pairs: &[&str], commits: &[&str]| {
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
        let left = deadline.saturating_duration_since(Instant::now());
        let mut counted = Counted::default();
        let is_read = run_git_while(&repo_root, &args, Some(left), |printed| {
            counted.take(printed);
            true
        });
        is_read.map(|is_read| (counted.files, is_read))
    };
    let mut files = BTreeMap::new();
    let mut rest = commits;
    while !rest.is_empty() {
        let (told, is_read) = read(&RENAMES, rest)?;
        if is_read {
            files.extend(told);
            break;
        }
        // A renamed file is told by the texts, which a partial clone does not hold. Git stops at the
        // first commit whose texts it lacks, before it names that one.
        let named = rest.iter().rposition(|commit| told.contains_key(*commit));
        let unnamed = rest.get(named.map_or(0, |last| last + 1)..);
        let Some((unpaired, others)) = unnamed.and_then(<[&str]>::split_first) else {
            return Err(coded("git-command-failed", "git log"));
        };
        files.extend(told);
        let (told, is_read) = read(&UNPAIRED, &[unpaired])?;
        if !is_read {
            return Err(coded("git-command-failed", "git log"));
        }
        files.extend(told);
        rest = others;
    }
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
