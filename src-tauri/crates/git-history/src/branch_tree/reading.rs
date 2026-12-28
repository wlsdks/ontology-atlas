//! Reads as much of the history as the tree needs, and no more: the walk ends where nothing below can
//! change it, and a tree that was read before goes on from there.

use super::graph::{Graph, Name};
use super::trunk::Trunk;
use super::{Stand, Tree, lay_out};

/// After this many commits the walk is looked at for the first time, then each time there are so many times
/// as many. A test looks after each commit.
#[cfg(not(test))]
const LOOKS: (usize, usize) = (512, 2);
#[cfg(test)]
const LOOKS: (usize, usize) = (1, 1);

/// Where the repository stands, by names.
#[derive(Clone, Default)]
pub(super) struct Tips {
    pub(super) trunk: Option<Name>,
    pub(super) mine: Option<Name>,
    pub(super) heads: Vec<(String, Name)>,
    pub(super) also: Vec<Name>,
}

impl Tips {
    pub(super) fn all(&self) -> impl Iterator<Item = Name> + '_ {
        let heads = self.heads.iter().map(|(_, name)| *name);
        let lines = self.trunk.into_iter().chain(self.mine).chain(heads);
        lines.chain(self.also.iter().copied())
    }

    pub(super) fn in_graph(&self, graph: &mut Graph) -> Stand {
        Stand {
            trunk: self.trunk.map(|name| graph.place(name)),
            mine: self.mine.map(|name| graph.place(name)),
            heads: self
                .heads
                .iter()
                .map(|(of, name)| (of.clone(), graph.place(*name)))
                .collect(),
            also: self.also.iter().map(|name| graph.place(*name)).collect(),
        }
    }
}

pub(super) enum Walked {
    /// To the end, or until `take` had enough.
    Enough,
    /// Out of time.
    Cut,
}

/// The repository's own history, a row of `git rev-list --timestamp --parents` for each commit.
pub(super) trait History {
    /// Every commit that `tips` hold, newest first, until `take` has enough.
    fn walk(&mut self, tips: &Tips, take: &mut dyn FnMut(&str) -> bool) -> Result<Walked, String>;

    /// Every commit that one of `new` holds and none of `known` does.
    fn since(&mut self, new: &[Name], known: &[Name]) -> Result<String, String>;
}

pub(super) struct Read {
    pub(super) graph: Graph,
    pub(super) tips: Tips,
    /// Time ran out before enough was read.
    pub(super) is_cut: bool,
}

impl Read {
    pub(super) fn whole(history: &mut impl History, tips: Tips) -> Result<Self, String> {
        let mut graph = Graph::default();
        let stand = tips.in_graph(&mut graph);
        let mut read = 0;
        let (mut next_look, times) = LOOKS;
        let mut is_enough = false;
        let walked = history.walk(&tips, &mut |row| {
            let Some(made) = graph.take(row) else {
                return true;
            };
            graph.read_down_to = Some(made);
            read += 1;
            if read >= next_look {
                next_look *= times;
                is_enough = Trunk::of(&graph, &stand).is_enough(&graph, &stand);
            }
            !is_enough
        })?;
        let is_cut = matches!(walked, Walked::Cut);
        if !is_enough && !is_cut {
            graph.read_down_to = None;
        }
        Ok(Self {
            graph,
            tips,
            is_cut,
        })
    }

    /// The same for `tips` as they are now. What they hold that the ones before did not is all that is
    /// read, unless one went back below where the walk had ended.
    pub(super) fn moved_to(
        mut self,
        history: &mut impl History,
        tips: Tips,
    ) -> Result<Self, String> {
        let is_read =
            |graph: &Graph, name: Name| graph.find(name).is_some_and(|at| graph.is_read(at));
        let mut new: Vec<Name> = tips
            .all()
            .filter(|name| !is_read(&self.graph, *name))
            .collect();
        new.sort_unstable();
        new.dedup();
        if !new.is_empty() {
            let known: Vec<Name> = self.tips.all().collect();
            let Ok(rows) = history.since(&new, &known) else {
                return Self::whole(history, tips);
            };
            for row in rows.lines() {
                self.graph.take(row);
            }
        }
        if !self.is_enough_for(&tips) {
            return Self::whole(history, tips);
        }
        self.tips = tips;
        Ok(self)
    }

    /// Whether the tree of `tips` can be told of what is read. Not where most of that is of branches that
    /// are gone, so that they are let go.
    pub(super) fn is_enough_for(&mut self, tips: &Tips) -> bool {
        let stand = tips.in_graph(&mut self.graph);
        let trunk = Trunk::of(&self.graph, &stand);
        !self.is_cut
            && trunk.is_enough(&self.graph, &stand)
            && trunk.order.len() * 2 >= self.graph.len()
    }

    pub(super) fn has_every_tip(&self) -> bool {
        let is_read = |name| {
            self.graph
                .find(name)
                .is_some_and(|at| self.graph.is_read(at))
        };
        self.tips.all().all(is_read)
    }

    pub(super) fn tree(&mut self) -> Tree {
        let stand = self.tips.in_graph(&mut self.graph);
        lay_out(&self.graph, &stand)
    }
}
