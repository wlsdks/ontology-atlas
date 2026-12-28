//! Commits and their parents, as far as a walk of Git has read them.

use std::collections::HashMap;
use std::fmt;

/// A commit's place in [`Graph`].
pub(super) type At = usize;

/// The name of a commit, by SHA-1 or SHA-256.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct Name {
    bytes: [u8; 32],
    is_long: bool,
}

impl Name {
    pub(super) fn read(hex: &str) -> Option<Self> {
        let is_long = hex.len() == 64;
        if !is_long && hex.len() != 40 {
            return None;
        }
        let digit = |letter: &u8| {
            char::from(*letter)
                .to_digit(16)
                .and_then(|it| u8::try_from(it).ok())
        };
        let mut bytes = [0; 32];
        for (byte, pair) in bytes.iter_mut().zip(hex.as_bytes().chunks_exact(2)) {
            *byte = pair
                .iter()
                .try_fold(0, |so_far, letter| Some(so_far * 16 + digit(letter)?))?;
        }
        Some(Self { bytes, is_long })
    }
}

impl fmt::Display for Name {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        let length = if self.is_long { 32 } else { 20 };
        self.bytes
            .iter()
            .take(length)
            .try_for_each(|byte| write!(to, "{byte:02x}"))
    }
}

impl fmt::Debug for Name {
    fn fmt(&self, to: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(self, to)
    }
}

struct Commit {
    name: Name,
    /// In seconds.
    made: i64,
    /// `None` for one that only a child of it named so far.
    parents: Option<Box<[At]>>,
}

/// A commit never changes, so what was read of one holds for good.
#[derive(Default)]
pub(super) struct Graph {
    commits: Vec<Commit>,
    places: HashMap<Name, At>,
    /// The time the walk has come down to; `None` once it reached the end.
    pub(super) read_down_to: Option<i64>,
}

impl Graph {
    pub(super) fn len(&self) -> usize {
        self.commits.len()
    }

    /// The place of a commit that may not be read yet.
    pub(super) fn place(&mut self, name: Name) -> At {
        *self.places.entry(name).or_insert_with(|| {
            self.commits.push(Commit {
                name,
                made: 0,
                parents: None,
            });
            self.commits.len() - 1
        })
    }

    pub(super) fn find(&self, name: Name) -> Option<At> {
        self.places.get(&name).copied()
    }

    /// A row of `git rev-list --timestamp --parents`; the commit's time, or `None` for another row.
    pub(super) fn take(&mut self, row: &str) -> Option<i64> {
        let mut words = row.split_ascii_whitespace();
        let made = words.next()?.parse().ok()?;
        let at = self.place(Name::read(words.next()?)?);
        let parents: Option<Box<[At]>> =
            words.map(|of| Some(self.place(Name::read(of)?))).collect();
        let commit = self.commits.get_mut(at)?;
        (commit.made, commit.parents) = (made, Some(parents?));
        Some(made)
    }

    pub(super) fn name(&self, at: At) -> Option<Name> {
        self.commits.get(at).map(|commit| commit.name)
    }

    pub(super) fn made(&self, at: At) -> i64 {
        self.commits.get(at).map_or(0, |commit| commit.made)
    }

    pub(super) fn is_read(&self, at: At) -> bool {
        self.commits
            .get(at)
            .is_some_and(|commit| commit.parents.is_some())
    }

    pub(super) fn parents(&self, at: At) -> &[At] {
        let parents = self
            .commits
            .get(at)
            .and_then(|commit| commit.parents.as_deref());
        parents.unwrap_or_default()
    }

    pub(super) fn is_merge(&self, at: At) -> bool {
        self.parents(at).len() > 1
    }

    /// `tip` and what comes before it along first parents, the first that is not read among them.
    pub(super) fn line(&self, tip: At) -> impl Iterator<Item = At> + '_ {
        std::iter::successors(Some(tip), |at| self.parents(*at).first().copied())
    }

    /// All that `tips` hold as far as it is read, every child before its parents.
    pub(super) fn held_by(&self, tips: impl Iterator<Item = At>) -> Vec<At> {
        let mut is_seen = Marks::of(self, false);
        let mut order = Vec::new();
        // Of each commit on the way down, how many of its parents were looked at.
        let mut open: Vec<(At, usize)> = Vec::new();
        for tip in tips {
            if !is_seen.get(tip) {
                is_seen.set(tip, true);
                open.push((tip, 0));
            }
            while let Some((at, looked_at)) = open.last_mut() {
                match self.parents(*at).get(*looked_at) {
                    Some(parent) => {
                        *looked_at += 1;
                        if !is_seen.get(*parent) {
                            is_seen.set(*parent, true);
                            open.push((*parent, 0));
                        }
                    }
                    None => {
                        order.push(*at);
                        open.pop();
                    }
                }
            }
        }
        order.reverse();
        order
    }

    /// Whether `newer` is or holds `older`, as far as the graph is read.
    pub(super) fn holds(&self, newer: At, older: At) -> bool {
        self.held_by(std::iter::once(newer)).contains(&older)
    }
}

/// Something about each commit of a graph.
pub(super) struct Marks<T>(Vec<T>);

impl<T: Copy + Default> Marks<T> {
    pub(super) fn of(graph: &Graph, value: T) -> Self {
        Self(vec![value; graph.len()])
    }

    pub(super) fn get(&self, at: At) -> T {
        self.0.get(at).copied().unwrap_or_default()
    }

    pub(super) fn set(&mut self, at: At, value: T) {
        if let Some(mark) = self.0.get_mut(at) {
            *mark = value;
        }
    }
}
