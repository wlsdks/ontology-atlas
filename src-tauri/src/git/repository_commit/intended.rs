//! New files, which `git commit --only` takes once the index knows their names (`git add -N`). No
//! text of them is staged, and the names go again when no commit is made.

use std::path::Path;

use act_door::Turn;

use super::entries::{Entry, Index, index, put_in_the_index};
use super::{is_locked_out, while_locked, with_names};
use crate::git::runner::{GitRun, run_git_write_with_input};

pub(super) struct Intended<'a> {
    names: Vec<&'a str>,
    /// What the index holds where one of the names cannot stand beside it: a folder's files under
    /// the name of a new file, or a file under the name of a folder. The staged text of such a file
    /// may be nowhere else.
    in_their_way: Vec<(&'a str, &'a [Entry])>,
}

impl<'a> Intended<'a> {
    /// Those of `names` that `index` does not have.
    pub(super) fn of(names: &[&'a str], index: &'a Index) -> Self {
        let new = names.iter().filter(|name| !index.contains_key(**name));
        let new: Vec<&str> = new.copied().collect();
        let in_their_way = new.iter().flat_map(|name| in_the_way_of(name, index));
        Self {
            in_their_way: in_their_way.collect(),
            names: new,
        }
    }

    /// Makes the names known, once more for a moment while another Git holds the index.
    pub(super) fn add(&self, turn: &Turn, repo_root: &Path) -> Result<GitRun, String> {
        if self.names.is_empty() {
            return Ok(GitRun {
                success: true,
                stdout: String::new(),
                stderr: String::new(),
            });
        }
        let (args, stdin) = with_names(repo_root, vec!["add", "-N"], &self.names)?;
        while_locked(
            || run_git_write_with_input(turn, repo_root, &args, &stdin).map(GitRun::from),
            |run| run.as_ref().is_ok_and(is_locked_out),
        )
    }

    /// Takes the names out again, and says which still stand because another Git holds the index. A
    /// name whose text somebody staged since is theirs.
    pub(super) fn undo(&self, turn: &Turn, repo_root: &Path) -> Vec<String> {
        if self.names.is_empty() {
            return Vec::new();
        }
        let undone = index(repo_root).and_then(|now| {
            let mut lines = Vec::new();
            for name in &self.names {
                if let Some([entry]) = now.get(*name).map(Vec::as_slice)
                    && entry.is_empty()
                {
                    lines.extend(Entry::nothing(entry.id_length()).line(name));
                }
            }
            for (name, entries) in &self.in_their_way {
                if !now.contains_key(*name) {
                    lines.extend(entries.iter().flat_map(|entry| entry.line(name)));
                }
            }
            if lines.is_empty() {
                return Ok(());
            }
            put_in_the_index(turn, repo_root, &lines)
        });
        if undone.is_ok() {
            return Vec::new();
        }
        let theirs = self.in_their_way.iter().map(|(name, _)| name);
        let names = self.names.iter().chain(theirs);
        names.map(|name| (*name).to_string()).collect()
    }
}

/// What `index` holds where `name` cannot stand beside it.
pub(super) fn in_the_way_of<'a>(
    name: &str,
    index: &'a Index,
) -> impl Iterator<Item = (&'a str, &'a [Entry])> + use<'a> {
    let folders = name.match_indices('/').filter_map(|(at, _)| name.get(..at));
    let above: Vec<_> = folders
        .filter_map(|folder| index.get_key_value(folder))
        .collect();
    let folder = format!("{name}/");
    let below = index
        .range(folder.clone()..)
        .take_while(move |(held, _)| held.starts_with(&folder));
    above
        .into_iter()
        .chain(below)
        .map(|(name, entries)| (name.as_str(), entries.as_slice()))
}
