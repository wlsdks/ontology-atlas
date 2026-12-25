//! The names Git tracks in each listed worktree, one dot each in the field of files.

mod lists;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::sync::Arc;

#[cfg(test)]
pub(super) use lists::Unlisted;
pub(super) use lists::{Lists, forget, held, hold};

/// The most worktrees listed; the bits of a mask in `TrackedFiles::names`.
const WORKTREES_LISTED: usize = u64::BITS as usize;

struct Worktree {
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
    worktrees: Vec<Worktree>,
    /// Each name once, however many worktrees track it, with a bit per worktree that does.
    names: HashMap<Arc<str>, u64>,
}

impl TrackedFiles {
    /// These names with those of the first `WORKTREES_LISTED` of `worktrees`, by id. O(names held × worktrees + names read).
    fn followed_by(&self, worktrees: Vec<(String, Names)>) -> Self {
        let mut kept_bits = Vec::new();
        let mut read = Vec::new();
        let mut listed = Vec::new();
        for (index, (id, names)) in worktrees.into_iter().take(WORKTREES_LISTED).enumerate() {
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
            listed.push(Worktree { id, bit });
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
}
