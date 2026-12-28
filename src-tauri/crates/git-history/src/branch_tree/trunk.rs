//! What the trunk holds, and whether a walk has read enough of the history for the tree.

use super::graph::{At, Graph, Marks};
use super::{Stand, TRUNK_ROWS};

/// Commits come by the time their computers told, so a parent may come later than a child of it. One
/// that is off by more than this is not looked for, as Git itself does not.
#[cfg(not(test))]
const CLOCKS_APART: i64 = 24 * 60 * 60;
#[cfg(test)]
const CLOCKS_APART: i64 = 0;

pub(super) struct Trunk {
    /// Every commit the tree may need, each child before its parents.
    pub(super) order: Vec<At>,
    /// The first-parent path, newest first. Its last may not be read.
    pub(super) line: Vec<At>,
    /// The place in `line` of a commit that is on it.
    pub(super) places: Marks<Option<usize>>,
    /// The commit of the line that first brought it; of one on the line, that commit.
    taken_by: Marks<Option<At>>,
}

impl Trunk {
    pub(super) fn of(graph: &Graph, stand: &Stand) -> Self {
        let mut trunk = Self {
            order: graph.held_by(stand.starts()),
            line: stand
                .trunk
                .map_or_else(Vec::new, |tip| graph.line(tip).collect()),
            places: Marks::of(graph, None),
            taken_by: Marks::of(graph, None),
        };
        for (place, at) in trunk.line.iter().enumerate() {
            trunk.places.set(*at, Some(place));
            trunk.taken_by.set(*at, Some(*at));
        }
        let mut open: Vec<At> = Vec::new();
        for by in trunk.line.iter().rev() {
            open.extend(graph.parents(*by));
            while let Some(at) = open.pop() {
                if trunk.taken_by.get(at).is_none() {
                    trunk.taken_by.set(at, Some(*by));
                    open.extend(graph.parents(at));
                }
            }
        }
        trunk
    }

    pub(super) fn taken_by(&self, at: At) -> Option<At> {
        self.taken_by.get(at)
    }

    pub(super) fn holds(&self, at: At) -> bool {
        self.taken_by.get(at).is_some()
    }

    /// Whether what is not read yet can change nothing in the tree: every tip is read, each line is
    /// followed until the trunk's, and so is what the listed merges of the trunk brought.
    pub(super) fn is_enough(&self, graph: &Graph, stand: &Stand) -> bool {
        let Some(down_to) = graph.read_down_to else {
            return true;
        };
        if !stand
            .starts()
            .chain(stand.also.iter().copied())
            .all(|at| graph.is_read(at))
        {
            return false;
        }
        let listed = || self.line.iter().take(TRUNK_ROWS).copied();
        if !listed().all(|at| graph.is_read(at)) {
            return false;
        }
        let tips = stand.starts().chain(stand.also.iter().copied());
        let mut oldest = tips.map(|at| graph.made(at)).min().unwrap_or(i64::MAX);
        let mut is_seen = Marks::of(graph, false);
        let mut follow = |tips: Vec<At>, ends_at: &dyn Fn(At) -> bool| {
            let mut open = tips;
            while let Some(at) = open.pop() {
                if self.places.get(at).is_some() || is_seen.get(at) || ends_at(at) {
                    continue;
                }
                if !graph.is_read(at) {
                    return false;
                }
                is_seen.set(at, true);
                oldest = oldest.min(graph.made(at));
                open.extend(graph.parents(at));
            }
            true
        };
        let beside = stand.starts().filter(|at| !self.holds(*at));
        if !follow(beside.collect(), &|_| false) {
            return false;
        }
        for by in listed() {
            if !follow(graph.parents(by).to_vec(), &|at| {
                self.taken_by(at) != Some(by)
            }) {
                return false;
            }
        }
        down_to < oldest.saturating_sub(CLOCKS_APART)
    }
}
