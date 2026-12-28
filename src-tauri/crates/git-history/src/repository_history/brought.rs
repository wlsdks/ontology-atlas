//! What each merge brought onto the branch: how many commits, and for a commit that a search found
//! which merge it came with.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::Duration;

use super::{BroughtBy, GitPastCommit};
use crate::runner::run_git_while;
use atlas_contract::Count;

/// The parents of each commit that was read, as `git rev-list --parents` prints them.
type Parents<'a> = HashMap<&'a str, Vec<&'a str>>;

/// The most that is read to tell what came with which merge, about 190,000 commits. Past it, and where
/// Git fails, that stays untold: the commits themselves are what was asked for.
const LONGEST_WALK: usize = 16 * 1024 * 1024;
/// The commits wait for the walk, and Git may print nothing before it has walked everything.
const WALK_WAIT: Duration = Duration::from_secs(2);

/// Counts them in one walk over what the page reaches, linear in those commits. `page` is a run of
/// first parents, newest first.
pub(super) fn brought_by_merges(repo_root: &Path, page: &mut [GitPastCommit]) {
    if !page.iter().any(|commit| commit.merge) {
        return;
    }
    let (Some(newest), Some(oldest)) = (page.first(), page.last()) else {
        return;
    };
    let Some(printed) = history_between(repo_root, &newest.hash, Some(&oldest.hash)) else {
        return;
    };
    let parents = parents_of(&printed);
    let landed: Vec<&str> = page
        .iter()
        .rev()
        .filter_map(|commit| Some(*parents.get_key_value(commit.hash.as_str())?.0))
        .collect();
    let mut counts: HashMap<&str, u64> = HashMap::new();
    each_brought(&parents, &landed, |merge, _| {
        *counts.entry(merge).or_default() += 1;
    });
    for commit in page.iter_mut().filter(|commit| commit.merge) {
        if parents.contains_key(commit.hash.as_str()) {
            commit.brought = Some(count_in(&counts, &commit.hash));
        }
    }
}

/// Says of each commit that a search from `from` found how many it brought, or which merge brought it.
/// `subjects` are those of the merges the search went past. Linear in the whole history.
pub(super) fn place_found(
    repo_root: &Path,
    from: &str,
    found: &mut [GitPastCommit],
    subjects: &HashMap<String, String>,
) {
    if found.is_empty() {
        return;
    }
    let Some(printed) = history_between(repo_root, from, None) else {
        return;
    };
    let parents = parents_of(&printed);
    let mut landed: Vec<&str> = Vec::new();
    let mut next = Some(from);
    while let Some((hash, of)) = next.and_then(|hash| parents.get_key_value(hash)) {
        landed.push(hash);
        next = of.first().copied();
    }
    landed.reverse();
    let mut counts: HashMap<&str, u64> = HashMap::new();
    let mut merge_of: HashMap<&str, &str> = HashMap::new();
    let looked_for: HashSet<&str> = found.iter().map(|commit| commit.hash.as_str()).collect();
    each_brought(&parents, &landed, |merge, commit| {
        *counts.entry(merge).or_default() += 1;
        if looked_for.contains(commit) {
            merge_of.insert(commit, merge);
        }
    });
    let landed: HashSet<&str> = landed.into_iter().collect();
    for commit in found.iter_mut() {
        if commit.merge && landed.contains(commit.hash.as_str()) {
            commit.brought = Some(count_in(&counts, &commit.hash));
        }
        commit.brought_by = merge_of.get(commit.hash.as_str()).and_then(|merge| {
            Some(BroughtBy {
                hash: (*merge).to_string(),
                subject: subjects.get(*merge)?.clone(),
                brought: count_in(&counts, merge),
            })
        });
    }
}

fn count_in(counts: &HashMap<&str, u64>, merge: &str) -> Count {
    Count::of(counts.get(merge).copied().unwrap_or_default())
}

/// Tells `bring` of each merge in `landed`, a run of first parents from the oldest on, and of each
/// commit, merges aside, that it was the first to bring.
fn each_brought<'a>(
    parents: &Parents<'a>,
    landed: &[&'a str],
    mut bring: impl FnMut(&'a str, &'a str),
) {
    let mut held: HashSet<&str> = HashSet::new();
    for merge in landed {
        let mut open: Vec<&str> = parents[merge].iter().skip(1).copied().collect();
        while let Some(hash) = open.pop() {
            let Some(of) = parents.get(hash) else {
                continue;
            };
            if held.insert(hash) {
                if of.len() < 2 {
                    bring(merge, hash);
                }
                open.extend(of);
            }
        }
        held.insert(merge);
    }
}

/// A line for each commit that `newest` reaches and what stands before `oldest` does not. `None` where
/// that is more than [`LONGEST_WALK`] or cannot be read.
fn history_between(repo_root: &Path, newest: &str, oldest: Option<&str>) -> Option<String> {
    let without = oldest.map(|oldest| format!("^{oldest}^1"));
    let read = |without: Option<&str>| {
        let mut args = vec!["rev-list", "--parents", "--end-of-options", newest];
        args.extend(without);
        args.push("--");
        let mut printed = Vec::new();
        let is_read = run_git_while(repo_root, &args, Some(WALK_WAIT), |part| {
            printed.extend_from_slice(part);
            printed.len() <= LONGEST_WALK
        });
        is_read.map(|is_read| is_read.then_some(printed)).ok()
    };
    let printed = match read(without.as_deref())? {
        Some(printed) => printed,
        // The first commit has nothing before it, and Git refuses to name that.
        None if without.is_some() => read(None)??,
        None => return None,
    };
    (printed.len() <= LONGEST_WALK).then(|| String::from_utf8_lossy(&printed).into_owned())
}

fn parents_of(printed: &str) -> Parents<'_> {
    let of_line = |line| {
        let mut hashes = str::split_ascii_whitespace(line);
        Some((hashes.next()?, hashes.collect()))
    };
    printed.lines().filter_map(of_line).collect()
}
