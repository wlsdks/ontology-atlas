//! The change behind each stale concept: the subject and time of the commit that last moved its
//! cited code, so Recheck can group concepts by that change and tell a tidy-up from a behaviour
//! change by the commit's own type (`docs/specs/2026-12-17-recheck-page.md`).
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::time::Duration;

use super::{CodeRoots, is_commit_name};
use crate::runner::{LocalReadFailure, local_git_read};
use atlas_contract::{Budget, Halt};
use shown_changes::withheld::RENAMES;

/// Commits one call names at most: a screen asks once for the causes of every stale concept.
pub(super) const CAUSES_MAX: usize = 512;
/// Moves of one file followed to the commit that removed it.
const MOVES_MAX: usize = 8;
/// Parts the fields of a record; a subject never holds a NUL, which parts the records.
const FIELD: char = '\u{1f}';

const LONGEST_READ: Duration = Duration::from_mins(2);

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecheckCause {
    pub commit: String,
    pub subject: String,
    pub committed_at: String,
}

/// Subject and commit time of each named commit, from the repository around the vault or the
/// connected code folder that has it. A name that is not a full commit name, or that none of them
/// has, is left out.
#[tauri::command(async)]
pub fn git_recheck_causes(
    vault_path: String,
    commits: Vec<String>,
) -> Result<Vec<RecheckCause>, String> {
    let budget = Budget::of(LONGEST_READ);
    actor_kit::blocking::in_place(|| causes_across(&vault_path, &commits, &budget))
}

/// [`git_recheck_causes`] for a caller whose answer has a deadline: a Git still running then is ended.
pub fn causes_across(
    vault_path: &str,
    commits: &[String],
    budget: &Budget,
) -> Result<Vec<RecheckCause>, String> {
    let code = CodeRoots::of(vault_path)?;
    let mut causes = causes_within(&code.around, commits, budget)?;
    for folder in code.sources.reached_folders() {
        let missing: Vec<String> = commits
            .iter()
            .filter(|commit| !causes.iter().any(|cause| cause.commit == **commit))
            .cloned()
            .collect();
        causes.extend(causes_within(folder, &missing, budget)?);
    }
    Ok(causes)
}

pub(super) fn commit_causes(
    repo_root: &Path,
    commits: &[String],
) -> Result<Vec<RecheckCause>, String> {
    causes_within(repo_root, commits, &Budget::of(LONGEST_READ))
}

fn causes_within(
    repo_root: &Path,
    commits: &[String],
    budget: &Budget,
) -> Result<Vec<RecheckCause>, String> {
    let mut seen = HashSet::new();
    let named: Vec<&str> = commits
        .iter()
        .map(String::as_str)
        .filter(|commit| is_commit_name(commit) && seen.insert(*commit))
        .take(CAUSES_MAX)
        .collect();
    if named.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec![
        "log",
        "--no-walk=unsorted",
        "--ignore-missing",
        "-z",
        "--format=%H%x1f%cI%x1f%s",
    ];
    args.extend(named);
    let printed = match local_git_read(repo_root, &args, budget) {
        Ok(printed) => printed,
        Err(halt) if LocalReadFailure::is_refusal(&halt) => return Ok(Vec::new()),
        Err(Halt::Late) => return Err("git-read-timeout".into()),
        Err(Halt::Refused(_)) => return Err("git-command-failed".into()),
    };
    Ok(printed.split('\0').filter_map(parse_cause).collect())
}

/// What `git` prints for these arguments; an error when it answered none of it or not all.
type ReadGit<'a> = &'a dyn Fn(&[&str]) -> Result<String, String>;

/// The commit after `from`, up to `head`, that took the file away: not one that only moved it.
/// At most two reads for each of [`MOVES_MAX`] moves, and one.
pub(super) fn removal_of(
    read: ReadGit<'_>,
    from: &str,
    head: &str,
    path: &str,
) -> Result<Option<RecheckCause>, String> {
    let Some(mut removal) = last_commit_without(read, from, head, path)? else {
        return Ok(None);
    };
    let mut name = path.to_string();
    for _ in 0..MOVES_MAX {
        let Some(moved_to) = name_after_move(read, &removal.commit, &name)? else {
            break;
        };
        let Some(later) = last_commit_without(read, &removal.commit, head, &moved_to)? else {
            break;
        };
        (removal, name) = (later, moved_to);
    }
    Ok(Some(removal))
}

fn last_commit_without(
    read: ReadGit<'_>,
    from: &str,
    head: &str,
    path: &str,
) -> Result<Option<RecheckCause>, String> {
    if !is_commit_name(from) || !is_commit_name(head) {
        return Ok(None);
    }
    let range = format!("{from}..{head}");
    let args = [
        "log",
        "-1",
        "--no-renames",
        "--diff-filter=D",
        "--format=%H%x1f%cI%x1f%s",
        &range,
        "--",
        path,
    ];
    Ok(parse_cause(&read(&args)?))
}

/// The name `commit` gave the file it took from `path`; `None` when it moved it nowhere.
fn name_after_move(read: ReadGit<'_>, commit: &str, path: &str) -> Result<Option<String>, String> {
    let [renames, limit] = RENAMES;
    let args = [
        "show",
        renames,
        limit,
        "-m",
        "--first-parent",
        "--diff-filter=R",
        "--name-status",
        "-z",
        "--format=",
        commit,
    ];
    let printed = read(&args)?;
    let mut fields = printed.split('\0');
    while let (Some(_likeness), Some(old), Some(new)) =
        (fields.next(), fields.next(), fields.next())
    {
        if old == path {
            return Ok(Some(new.to_string()));
        }
    }
    Ok(None)
}

fn parse_cause(record: &str) -> Option<RecheckCause> {
    let record = record.trim_start_matches('\n');
    let mut fields = record.splitn(3, FIELD);
    let (commit, committed_at, subject) = (fields.next()?, fields.next()?, fields.next()?);
    is_commit_name(commit).then(|| RecheckCause {
        commit: commit.to_string(),
        subject: subject.trim_end().to_string(),
        committed_at: committed_at.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use shown_changes::test_support::Scratch;

    #[test]
    fn each_known_commit_answers_its_subject_and_an_unknown_one_is_left_out() {
        let scratch = Scratch::new("recheck-causes");
        scratch.commit("pay.rs", "fn pay() {}");
        let first = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();
        scratch.commit("ship.rs", "fn ship() {}");
        let second = scratch.git(&["rev-parse", "HEAD"]).trim().to_string();
        let unknown = "1".repeat(40);
        let asked = vec![
            second.clone(),
            unknown,
            first.clone(),
            "--all".into(),
            first.clone(),
        ];
        let causes = commit_causes(&scratch.work, &asked).unwrap();
        let commits: Vec<&str> = causes.iter().map(|cause| cause.commit.as_str()).collect();
        assert_eq!(commits, [second.as_str(), first.as_str()]);
        assert!(causes.iter().all(|cause| !cause.subject.is_empty()));
        assert!(causes.iter().all(|cause| cause.committed_at.contains('T')));
    }

    #[test]
    fn nothing_named_asks_git_nothing() {
        let scratch = Scratch::new("recheck-causes-none");
        assert!(
            commit_causes(&scratch.work, &["HEAD".into()])
                .unwrap()
                .is_empty()
        );
    }
}
