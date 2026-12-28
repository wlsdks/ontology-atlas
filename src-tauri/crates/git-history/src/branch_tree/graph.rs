//! Commits and their parents, and what each line of them holds.

use std::collections::HashMap;

/// A commit's place in [`Graph`].
pub(super) type At = usize;

struct Commit<'a> {
    hash: &'a str,
    /// In seconds.
    made: i64,
    is_merge: bool,
    /// The parents that are in the graph too, and those that are not.
    parents: Vec<At>,
    outside: Vec<&'a str>,
    /// The first parent, where it is in the graph.
    before: Option<At>,
}

/// Commits, every child before its parents.
pub(super) struct Graph<'a> {
    commits: Vec<Commit<'a>>,
    places: HashMap<&'a str, At>,
}

/// What a line holds, by each commit's place in the graph: the commit of the line that first brought
/// it, which for the line's own is that commit.
pub(super) struct Brought {
    by: Vec<Option<At>>,
    /// By a commit of the line, whether it brought a commit that is no merge.
    has_news: Vec<bool>,
}

impl Brought {
    pub(super) fn by(&self, at: At) -> Option<At> {
        self.by.get(at).copied().flatten()
    }
}

impl<'a> Graph<'a> {
    /// As `git rev-list --topo-order --timestamp --parents` prints them.
    pub(super) fn read(printed: &'a str) -> Self {
        let rows = || {
            printed.lines().filter_map(|row| {
                let mut words = row.split_ascii_whitespace();
                Some((words.next()?.parse().ok()?, words.next()?, words))
            })
        };
        let places: HashMap<&str, At> = rows()
            .enumerate()
            .map(|(at, (_, hash, _))| (hash, at))
            .collect();
        let commits = rows().map(|(made, hash, parents)| {
            let (inside, outside): (Vec<&str>, Vec<&str>) =
                parents.clone().partition(|of| places.contains_key(of));
            Commit {
                hash,
                made,
                is_merge: parents.clone().count() > 1,
                before: parents
                    .clone()
                    .next()
                    .and_then(|of| places.get(of).copied()),
                parents: inside
                    .iter()
                    .filter_map(|of| places.get(of).copied())
                    .collect(),
                outside,
            }
        });
        Self {
            commits: commits.collect(),
            places,
        }
    }

    pub(super) fn find(&self, hash: &str) -> Option<At> {
        self.places.get(hash).copied()
    }

    pub(super) fn hash(&self, at: At) -> &'a str {
        self.commits.get(at).map_or("", |commit| commit.hash)
    }

    pub(super) fn made(&self, at: At) -> i64 {
        self.commits.get(at).map_or(0, |commit| commit.made)
    }

    pub(super) fn is_merge(&self, at: At) -> bool {
        self.commits.get(at).is_some_and(|commit| commit.is_merge)
    }

    /// `tip` and what comes before it along first parents, as far as the graph goes.
    pub(super) fn line(&self, tip: At) -> impl Iterator<Item = At> + '_ {
        std::iter::successors(Some(tip), |at| self.commits.get(*at)?.before)
    }

    /// Whether another commit of the graph holds it, by its place.
    pub(super) fn held(&self) -> Vec<bool> {
        let mut held = vec![false; self.commits.len()];
        for of in self.commits.iter().flat_map(|commit| &commit.parents) {
            if let Some(held) = held.get_mut(*of) {
                *held = true;
            }
        }
        held
    }

    /// For each commit the least that `place` gives a commit it holds or is. Linear.
    pub(super) fn least(&self, place: impl Fn(&str) -> Option<usize>) -> Vec<Option<usize>> {
        let mut least: Vec<Option<usize>> = vec![None; self.commits.len()];
        for (at, commit) in self.commits.iter().enumerate().rev() {
            let inside = commit.parents.iter().filter_map(|of| *least.get(*of)?);
            let outside = commit.outside.iter().filter_map(|of| place(of));
            let found = inside.chain(outside).chain(place(commit.hash)).min();
            if let Some(least) = least.get_mut(at) {
                *least = found;
            }
        }
        least
    }

    /// What the line from `tip` holds that `is_known` does not say is known before. Linear in that.
    pub(super) fn brought(&self, tip: At, is_known: impl Fn(At) -> bool) -> Brought {
        let mut brought = Brought {
            by: vec![None; self.commits.len()],
            has_news: vec![false; self.commits.len()],
        };
        let mut line: Vec<At> = self.line(tip).take_while(|at| !is_known(*at)).collect();
        for at in &line {
            if let Some(by) = brought.by.get_mut(*at) {
                *by = Some(*at);
            }
        }
        line.reverse();
        let mut open = Vec::new();
        for by in line {
            open.extend(self.parents(by));
            while let Some(at) = open.pop() {
                let Some(first @ None) = brought.by.get_mut(at) else {
                    continue;
                };
                if is_known(at) {
                    continue;
                }
                *first = Some(by);
                if !self.is_merge(at)
                    && let Some(has_news) = brought.has_news.get_mut(by)
                {
                    *has_news = true;
                }
                open.extend(self.parents(at));
            }
        }
        brought
    }

    fn parents(&self, at: At) -> &[At] {
        self.commits.get(at).map_or(&[], |commit| &commit.parents)
    }

    /// The line's commits that have a row: a merge has one only where it brought a commit that is no
    /// merge and that the line did not hold.
    pub(super) fn rows(&self, tip: At, brought: &Brought) -> Vec<At> {
        let has_news = |at: At| brought.has_news.get(at).copied().unwrap_or(false);
        self.line(tip)
            .take_while(|at| brought.by(*at) == Some(*at))
            .filter(|at| !self.is_merge(*at) || has_news(*at))
            .collect()
    }
}
