//! The names Git tracks in each listed worktree, so a step's path can be told from any other path
//! without opening it.

mod lists;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::Serialize;

#[cfg(test)]
pub(super) use lists::Unlisted;
#[cfg(any(target_os = "macos", all(test, not(windows))))]
pub(super) use lists::current;
pub(super) use lists::{Lists, forget, held, hold};

/// The most worktrees listed; the bits of a mask in `TrackedFiles::names`.
const WORKTREES_LISTED: usize = u64::BITS as usize;

/// What a step did to a file it opened.
#[cfg_attr(
    not(any(test, target_os = "macos")),
    expect(dead_code, reason = "only macOS reads steps")
)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(rename = "StepFileAct"))]
#[serde(rename_all = "camelCase")]
pub(crate) enum Act {
    Read,
    Change,
}

#[cfg_attr(
    not(any(test, target_os = "macos")),
    expect(dead_code, reason = "only macOS reads steps")
)]
#[derive(Clone, PartialEq, Eq)]
pub(super) struct TrackedPath {
    pub(super) worktree_id: String,
    /// Relative to that worktree, in Git's `/` spelling.
    pub(super) path: String,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for TrackedPath {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("TrackedPath")
            .finish_non_exhaustive()
    }
}

struct Worktree {
    folder: PathBuf,
    id: String,
    /// The worktree's own bit in the masks of `TrackedFiles::names`.
    bit: u64,
}

/// What a new `TrackedFiles` takes for one worktree.
pub(super) enum Names {
    Read(Vec<String>),
    /// Those the `TrackedFiles` before it holds for this worktree's id.
    Kept,
}

#[derive(Default)]
pub(super) struct TrackedFiles {
    /// Deepest folder first, so the first that holds a path is the one it belongs to.
    worktrees: Vec<Worktree>,
    /// Each name once, however many worktrees track it, with a bit per worktree that does.
    names: HashMap<Arc<str>, u64>,
}

impl TrackedFiles {
    /// Each worktree's folder, id and tracked names, as Git spells them.
    #[cfg(test)]
    pub(super) fn from_names(worktrees: Vec<(PathBuf, String, Vec<String>)>) -> Self {
        Self::default().followed_by(
            worktrees
                .into_iter()
                .map(|(folder, id, names)| (folder, id, Names::Read(names)))
                .collect(),
        )
    }

    /// The first `WORKTREES_LISTED` of these worktrees. O(names held × worktrees + names read).
    fn followed_by(&self, worktrees: Vec<(PathBuf, String, Names)>) -> Self {
        let mut kept_bits = Vec::new();
        let mut read = Vec::new();
        let mut listed = Vec::new();
        for (index, (folder, id, names)) in worktrees.into_iter().take(WORKTREES_LISTED).enumerate()
        {
            let bit = 1_u64 << index;
            match names {
                Names::Read(names) => read.push((bit, names)),
                Names::Kept => kept_bits.extend(
                    self.worktrees
                        .iter()
                        .find(|held| held.id == id)
                        .map(|held| (held.bit, bit)),
                ),
            }
            listed.push(Worktree { folder, id, bit });
        }
        let kept = |held: u64| {
            kept_bits
                .iter()
                .filter(|(before, _)| held & before != 0)
                .fold(0, |bits, (_, now)| bits | now)
        };
        let mut names: HashMap<Arc<str>, u64> = self
            .names
            .iter()
            .map(|(name, held)| (Arc::clone(name), kept(*held)))
            .collect();
        for (bit, read) in read {
            for name in read {
                if let Some(bits) = names.get_mut(name.as_str()) {
                    *bits |= bit;
                } else {
                    names.insert(name.into(), bit);
                }
            }
        }
        names.retain(|_, bits| *bits != 0);
        names.shrink_to_fit();
        listed
            .sort_by_cached_key(|worktree| std::cmp::Reverse(worktree.folder.components().count()));
        Self {
            worktrees: listed,
            names,
        }
    }

    /// Every name some listed worktree tracks, once, in no order.
    pub(super) fn names(&self) -> impl Iterator<Item = &Arc<str>> {
        self.names.keys()
    }

    pub(super) fn worktrees_tracking(&self, name: &str) -> u32 {
        self.names.get(name).map_or(0, |bits| bits.count_ones())
    }

    /// The tracked file `absolute` names in the deepest listed worktree, never one of a worktree
    /// around it; a path that climbs with `..` names none, since a link may stand before it.
    /// O(worktrees) folder comparisons and one map lookup. Never opens it.
    #[cfg_attr(
        not(any(test, target_os = "macos")),
        expect(dead_code, reason = "only macOS reads steps")
    )]
    pub(super) fn resolve(&self, absolute: &Path) -> Option<TrackedPath> {
        let (worktree, relative) = self.worktrees.iter().find_map(|worktree| {
            let relative = absolute.strip_prefix(&worktree.folder).ok()?;
            Some((worktree, relative))
        })?;
        let path = git_spelling(relative)?;
        let bits = self.names.get(path.as_str())?;
        (bits & worktree.bit != 0).then(|| TrackedPath {
            worktree_id: worktree.id.clone(),
            path,
        })
    }
}

fn git_spelling(relative: &Path) -> Option<String> {
    let names: Option<Vec<&str>> = relative
        .components()
        .map(|component| match component {
            Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect();
    Some(names?.join("/"))
}
