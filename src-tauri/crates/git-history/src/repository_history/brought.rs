//! How many commits each merge of a page brought onto the branch.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use super::GitPastCommit;
use crate::runner::run_git_while;
use atlas_contract::coded_error::coded;

/// The parents of each commit that a page of the branch reaches and the commits before it do not.
type Parents = HashMap<String, Vec<String>>;

/// Counts them in one walk over what the page reaches, linear in those commits. `page` is a run of
/// first parents, newest first.
pub(super) fn brought_by_merges(
    repo_root: &Path,
    page: &mut [GitPastCommit],
) -> Result<(), String> {
    if !page.iter().any(|commit| commit.merge) {
        return Ok(());
    }
    let (Some(newest), Some(oldest)) = (page.first(), page.last()) else {
        return Ok(());
    };
    let parents = parents_between(repo_root, &newest.hash, &oldest.hash)?;
    count_brought(&parents, page);
    Ok(())
}

fn count_brought(parents: &Parents, page: &mut [GitPastCommit]) {
    let mut held: HashSet<&str> = HashSet::new();
    for commit in page.iter_mut().rev() {
        let Some((own, of)) = parents.get_key_value(&commit.hash) else {
            continue;
        };
        if commit.merge {
            let mut brought = 0;
            let mut open: Vec<&str> = of.iter().skip(1).map(String::as_str).collect();
            while let Some(hash) = open.pop() {
                let Some((hash, of)) = parents.get_key_value(hash) else {
                    continue;
                };
                if held.insert(hash) {
                    brought += usize::from(of.len() < 2);
                    open.extend(of.iter().map(String::as_str));
                }
            }
            commit.brought = Some(brought);
        }
        held.insert(own);
    }
}

fn parents_between(repo_root: &Path, newest: &str, oldest: &str) -> Result<Parents, String> {
    let before = format!("{oldest}^1");
    let has_before = run_git_while(
        repo_root,
        &[
            "rev-parse",
            "--quiet",
            "--verify",
            "--end-of-options",
            &before,
        ],
        |_| true,
    )?;
    let before = format!("^{before}");
    let mut args = vec!["rev-list", "--parents", "--end-of-options", newest];
    if has_before {
        args.push(&before);
    }
    args.push("--");
    let mut printed = Vec::new();
    let is_read = run_git_while(repo_root, &args, |part| {
        printed.extend_from_slice(part);
        true
    })?;
    if !is_read {
        return Err(coded("git-command-failed", "git rev-list"));
    }
    let printed = String::from_utf8_lossy(&printed);
    let line = |line: &str| {
        let mut hashes = line.split_ascii_whitespace().map(str::to_string);
        Some((hashes.next()?, hashes.collect()))
    };
    Ok(printed.lines().filter_map(line).collect())
}
