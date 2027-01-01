//! Which commits lie between two others, asked of Git once for any number of pairs.

use std::cmp::Reverse;
use std::collections::hash_map::Entry;
use std::collections::{BinaryHeap, HashMap};

use hardened_git::CommitId;

use crate::git::{Git, GitFailed};

/// Some five million commits.
const MOST_OUTPUT: usize = 512 * 1024 * 1024;

/// Where a commit stands in the list: behind every commit that came after it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(super) struct Place(usize);

/// What Git prints of the commits that lead up to the ones it is asked for, each behind all its children.
pub(super) struct Listed(String);

impl Listed {
    /// A commit that Git lacks is passed over.
    pub(super) fn up_to<'c>(
        git: &Git<'_>,
        commits: impl Iterator<Item = &'c CommitId>,
    ) -> Result<Self, GitFailed> {
        let asked: String = commits.flat_map(|one| [one.as_str(), "\n"]).collect();
        let args = [
            "rev-list",
            "--topo-order",
            "--parents",
            "--ignore-missing",
            "--stdin",
        ];
        git.text(&args, &asked, MOST_OUTPUT).map(Self)
    }

    /// `None` where Git names a parent and does not list it.
    pub(super) fn history(&self) -> Option<History<'_>> {
        let ids: Vec<&str> = self
            .0
            .lines()
            .map(|line| line.split(' ').next().unwrap_or(line))
            .collect();
        let places: HashMap<&str, Place> = ids.iter().copied().zip((0..).map(Place)).collect();
        let parents_of = |line: &str| {
            let parents = line.split(' ').skip(1);
            parents.map(|id| places.get(id).copied()).collect()
        };
        let parents = self.0.lines().map(parents_of).collect::<Option<_>>()?;
        Some(History {
            ids,
            places,
            parents,
        })
    }
}

pub(super) struct History<'l> {
    ids: Vec<&'l str>,
    places: HashMap<&'l str, Place>,
    parents: Vec<Vec<Place>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Base {
    /// The commits lead back to it, so that what lies between is their work alone.
    Below,
    /// It has changes of its own that they never had.
    Aside,
}

/// The commits that lead up to one commit and not to another; merges are left out.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Between {
    /// Those that lie on the line of first parents.
    pub chain: Vec<Place>,
    pub beside: Vec<Place>,
    pub base: Base,
    /// Where the line of first parents left what came before the base.
    pub fork: Option<Place>,
}

impl Between {
    pub(super) fn is_empty(&self) -> bool {
        self.chain.is_empty() && self.beside.is_empty()
    }

    pub(super) fn has(&self, place: Place) -> bool {
        self.chain.contains(&place) || self.beside.contains(&place)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Side {
    Between,
    Before,
}

impl History<'_> {
    pub(super) fn place(&self, commit: &CommitId) -> Option<Place> {
        self.places.get(commit.as_str()).copied()
    }

    /// Of every id of the repository; `None` where Git listed none.
    pub(super) fn id_length(&self) -> Option<usize> {
        self.ids.first().map(|id| id.len())
    }

    pub(super) fn id(&self, place: Place) -> &str {
        self.ids.get(place.0).copied().unwrap_or_default()
    }

    pub(super) fn parents(&self, place: Place) -> &[Place] {
        self.parents.get(place.0).map_or(&[], Vec::as_slice)
    }

    /// Looks at the commits between the two and, of those before `base`, at the ones listed until the last
    /// commit between: all children of a commit are seen before it, so its side is final by then.
    pub(super) fn between(&self, base: Place, commit: Place) -> Between {
        let mut told = Between {
            chain: Vec::new(),
            beside: Vec::new(),
            base: Base::Aside,
            fork: None,
        };
        if base == commit {
            told.base = Base::Below;
            return told;
        }
        let mut sides = HashMap::from([(base, Side::Before), (commit, Side::Between)]);
        let mut next = BinaryHeap::from([Reverse(base), Reverse(commit)]);
        let mut left_between = 1_usize;
        let mut on_the_chain = Some(commit);
        while left_between > 0
            && let Some(Reverse(place)) = next.pop()
        {
            let Some(side) = sides.get(&place).copied() else {
                continue;
            };
            let parents = self.parents(place);
            if side == Side::Between {
                left_between -= 1;
                let is_on_the_chain = on_the_chain == Some(place);
                if is_on_the_chain {
                    on_the_chain = parents.first().copied();
                }
                match (parents.len(), is_on_the_chain) {
                    (2.., _) => {}
                    (_, true) => told.chain.push(place),
                    (_, false) => told.beside.push(place),
                }
                if parents.contains(&base) {
                    told.base = Base::Below;
                }
            }
            for parent in parents {
                match sides.entry(*parent) {
                    Entry::Vacant(unseen) => {
                        unseen.insert(side);
                        next.push(Reverse(*parent));
                        left_between += usize::from(side == Side::Between);
                    }
                    Entry::Occupied(mut seen) => {
                        if side == Side::Before && seen.insert(Side::Before) == Side::Between {
                            left_between -= 1;
                        }
                    }
                }
            }
        }
        told.fork = on_the_chain;
        told
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_was_merged_in_lies_beside_and_what_came_before_the_base_lies_nowhere() {
        // `m` merges `b` into `a`; `x`, which it never had, comes from the same `r`.
        let listed = Listed("m a b\na r\nb r\nx r\nr o\no".to_string());
        let history = listed.history().unwrap();
        let [merge, a, b, aside, root, old] = [0, 1, 2, 3, 4, 5].map(Place);
        let told = history.between(root, merge);
        assert_eq!((told.chain, told.beside), (vec![a], vec![b]));
        assert_eq!(told.base, Base::Below);
        let told = history.between(aside, merge);
        assert_eq!((told.chain, told.beside), (vec![a], vec![b]));
        assert_eq!((told.base, told.fork), (Base::Aside, Some(root)));
        let told = history.between(b, merge);
        assert_eq!((told.chain, told.beside), (vec![a], vec![]));
        let told = history.between(old, merge);
        assert_eq!((told.chain, told.beside), (vec![a, root], vec![b]));
        let told = history.between(merge, old);
        assert_eq!((told.chain, told.beside), (vec![], vec![]));
    }

    #[test]
    fn a_parent_that_is_not_listed_spoils_the_answer() {
        assert!(Listed("a b".to_string()).history().is_none());
    }
}
