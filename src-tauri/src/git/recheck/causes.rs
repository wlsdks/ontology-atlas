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

use super::{CodeRoots, is_commit_name};
use crate::git::runner::run_git;

/// Commits one call names at most: a screen asks once for the causes of every stale concept.
const CAUSES_MAX: usize = 512;
/// Parts the fields of a record; a subject never holds a NUL, which parts the records.
const FIELD: char = '\u{1f}';

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RecheckCause {
    pub(super) commit: String,
    subject: String,
    pub(super) committed_at: String,
}

/// Subject and commit time of each named commit, from the repository around the vault or the
/// connected code folder that has it. A name that is not a full commit name, or that none of them
/// has, is left out.
#[tauri::command(async)]
pub fn git_recheck_causes(
    vault_path: String,
    commits: Vec<String>,
) -> Result<Vec<RecheckCause>, String> {
    crate::blocking::in_place(|| {
        let code = CodeRoots::of(&vault_path)?;
        let mut causes = commit_causes(&code.around, &commits)?;
        for folder in code.sources.reached_folders() {
            let missing: Vec<String> = commits
                .iter()
                .filter(|commit| !causes.iter().any(|cause| cause.commit == **commit))
                .cloned()
                .collect();
            causes.extend(commit_causes(folder, &missing)?);
        }
        Ok(causes)
    })
}

pub(super) fn commit_causes(
    repo_root: &Path,
    commits: &[String],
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
    let out = run_git(repo_root, &args)?;
    if !out.success {
        return Ok(Vec::new());
    }
    Ok(out.stdout.split('\0').filter_map(parse_cause).collect())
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
    use crate::git::test_support::Scratch;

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
