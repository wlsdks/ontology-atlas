//! What a failed abort takes back. Git can end in the middle of one: a folder may not be written, a
//! disk is full. The files it had come to by then are the last commit's already, while its index and
//! the merge stand as they stood.

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use act_door::Turn;

use super::Plan;
use crate::git::discard::clear;
use crate::git::held_files::HeldFiles;
use crate::git::held_text::{Act, Left};
use crate::git::merge_stop::entries::Entries;
use crate::git::merge_stop::settle::write_staged;
use crate::git::merge_stop::stopped::{Stopped, edited, unlike_the_last_commit};
use crate::git::merge_stop::way_back::{SetAside, clear_folders};

/// Gives every file of the merge that Git had taken back the text that the index still has of it.
/// Answers the names of those that differ from before all the same. `is_own` tells the names that
/// the press had set aside, and gives back itself.
pub(super) fn take_back(
    turn: &Turn,
    repo_root: &Path,
    stopped: &Stopped,
    plan: &Plan,
    committed: &Entries,
    is_own: impl Fn(&str) -> bool,
) -> Result<BTreeSet<String>, String> {
    let Stopped { index, .. } = stopped;
    let is_unstaged = |path: &str| plan.unstaged.iter().any(|(own, _)| own == path);
    // Git writes no other: these are what the index has otherwise than the last commit.
    let is_brought = |path: &str| {
        !is_own(path) && !is_unstaged(path) && index.entries.get(path) != committed.get(path)
    };

    let mut not_back = BTreeSet::new();
    let held = HeldFiles::of(repo_root);
    // The merge had deleted these, and nothing stood in their place.
    for path in committed.keys().filter(|path| is_brought(path)) {
        let is_deleted = !index.entries.contains_key(path) && !index.unmerged.contains_key(path);
        if is_deleted && stopped.stands(&held, path) {
            clear(turn, repo_root, "HEAD", path);
            clear_folders(repo_root, path);
            if stopped.stands(&held, path) {
                not_back.insert(path.clone());
            }
        }
    }

    let differ = || -> Result<Vec<String>, String> {
        let now = edited(repo_root)?;
        let since = now.difference(&stopped.edited);
        Ok(since.filter(|path| is_brought(path)).cloned().collect())
    };
    let taken = differ()?;
    let seen = taken
        .iter()
        .map(|path| (path.as_str(), Left::read(repo_root, path)));
    let seen: BTreeMap<&str, Left> = seen.collect();
    let others = unlike_the_last_commit(repo_root)?;
    let mut aside = SetAside::of(turn, Act::Abort);
    let mut missing = Vec::new();
    for (path, seen) in &seen {
        let is_gone = *seen == Left::Nothing;
        if is_gone || !others.contains(*path) && aside.take(repo_root, path, seen)? {
            missing.push(*path);
        }
    }
    if !missing.is_empty()
        && let Err(error) = write_staged(turn, repo_root, &missing)
    {
        log::warn!("git: files of a merge are not back: {error}");
    }
    // They hold what the last commit has.
    aside.throw_away_where_replaced(repo_root);
    not_back.extend(differ()?);
    Ok(not_back)
}
