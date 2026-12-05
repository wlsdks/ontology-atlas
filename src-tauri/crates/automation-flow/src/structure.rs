//! The lines of an automation as a graph of block positions: what a block reaches, which blocks
//! sit on a loop, an order with every line pointing forward, what comes before a block on every
//! path, and a For each's body.

use std::collections::HashSet;

use crate::refusal::Exit;

/// A line between two block positions, with the index it has in the file.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Edge {
    pub from: usize,
    pub exit: Exit,
    pub to: usize,
    pub index: usize,
}

pub(crate) struct Graph {
    count: usize,
    /// The lines leaving each block, in file order.
    out: Vec<Vec<Edge>>,
    /// The lines reaching each block, in file order.
    into: Vec<Vec<Edge>>,
    /// The blocks whose way on waits for a person (Ask me): a "no" there stops what follows.
    asks: Vec<bool>,
}

impl Graph {
    pub(crate) fn new(count: usize, edges: &[Edge]) -> Self {
        let mut out = vec![Vec::new(); count];
        let mut into = vec![Vec::new(); count];
        for edge in edges {
            if let (Some(leaving), Some(reaching)) = (out.get_mut(edge.from), into.get_mut(edge.to))
            {
                leaving.push(*edge);
                reaching.push(*edge);
            }
        }
        Self {
            count,
            out,
            into,
            asks: vec![false; count],
        }
    }

    /// The same graph, with the blocks at `asks` waiting for a person.
    pub(crate) fn asking(mut self, asks: impl IntoIterator<Item = usize>) -> Self {
        for block in asks {
            if let Some(mark) = self.asks.get_mut(block) {
                *mark = true;
            }
        }
        self
    }

    /// Whether a line runs only on a choice: a branch's yes or no, a For each's body (a list with
    /// items), or any line on from an Ask me (the person said yes).
    fn decides(&self, edge: &Edge) -> bool {
        edge.exit.decides() || self.asks.get(edge.from).copied().unwrap_or(false)
    }

    /// The blocks `start` reaches by ways that never pass `avoid`: a block outside it, but reached
    /// from `start`, runs only after `avoid` has.
    pub(crate) fn reach_avoiding(&self, start: usize, avoid: usize) -> Vec<bool> {
        let mut seen = vec![false; self.count];
        let mut stack = vec![start];
        while let Some(block) = stack.pop() {
            if block == avoid {
                continue;
            }
            match seen.get_mut(block) {
                Some(mark) if !*mark => *mark = true,
                _ => continue,
            }
            stack.extend(self.out(block).iter().map(|edge| edge.to));
        }
        seen
    }

    pub(crate) fn out(&self, block: usize) -> &[Edge] {
        self.out.get(block).map_or(&[], Vec::as_slice)
    }

    pub(crate) fn reaching(&self, block: usize) -> &[Edge] {
        self.into.get(block).map_or(&[], Vec::as_slice)
    }

    /// The blocks the lines from `starts` reach, the starts included.
    pub(crate) fn reach(&self, starts: impl IntoIterator<Item = usize>) -> Vec<bool> {
        let mut seen = vec![false; self.count];
        let mut stack: Vec<usize> = starts.into_iter().collect();
        while let Some(block) = stack.pop() {
            match seen.get_mut(block) {
                Some(mark) if !*mark => *mark = true,
                _ => continue,
            }
            stack.extend(self.out(block).iter().map(|edge| edge.to));
        }
        seen
    }

    /// Whether each block can reach itself by its lines. Quadratic in the blocks, which the file
    /// caps.
    pub(crate) fn on_loop(&self) -> Vec<bool> {
        (0..self.count)
            .map(|block| {
                let after = self.reach(self.out(block).iter().map(|edge| edge.to));
                after.get(block).copied().unwrap_or(false)
            })
            .collect()
    }

    /// Every block, each after every block a line leads from (Kahn's order, ties by position);
    /// `None` when a loop leaves blocks out.
    pub(crate) fn forward_order(&self) -> Option<Vec<usize>> {
        let mut waiting: Vec<usize> = (0..self.count)
            .map(|block| self.reaching(block).len())
            .collect();
        let mut ready: std::collections::BTreeSet<usize> = (0..self.count)
            .filter(|block| waiting.get(*block) == Some(&0))
            .collect();
        let mut order = Vec::with_capacity(self.count);
        while let Some(block) = ready.pop_first() {
            order.push(block);
            for edge in self.out(block) {
                if let Some(left) = waiting.get_mut(edge.to) {
                    *left = left.saturating_sub(1);
                    if *left == 0 {
                        ready.insert(edge.to);
                    }
                }
            }
        }
        (order.len() == self.count).then_some(order)
    }

    /// For each block, the exits that decide whether it runs (a branch's yes or no, a For each's
    /// body, which runs only for a list with items, an Ask me's yes) and that every path from
    /// `start` to it takes;
    /// `None` for a block `start` does not reach. `order` is a forward order.
    pub(crate) fn deciding_exits(
        &self,
        start: usize,
        order: &[usize],
    ) -> Vec<Option<HashSet<(usize, Exit)>>> {
        let mut taken: Vec<Option<HashSet<(usize, Exit)>>> = vec![None; self.count];
        for &block in order {
            let mine = if block == start {
                Some(HashSet::new())
            } else {
                let mut common: Option<HashSet<(usize, Exit)>> = None;
                for edge in self.reaching(block) {
                    let Some(Some(theirs)) = taken.get(edge.from) else {
                        continue;
                    };
                    let mut through = theirs.clone();
                    if self.decides(edge) {
                        through.insert((edge.from, edge.exit));
                    }
                    common = Some(match common {
                        None => through,
                        Some(held) => held.intersection(&through).copied().collect(),
                    });
                }
                common
            };
            if let Some(slot) = taken.get_mut(block) {
                *slot = mine;
            }
        }
        taken
    }

    /// Whether `target` is reached from `start` by lines that are either undecided or among
    /// `chosen`.
    pub(crate) fn reaches_through(
        &self,
        start: usize,
        target: usize,
        chosen: &HashSet<(usize, Exit)>,
    ) -> bool {
        let mut seen = vec![false; self.count];
        let mut stack = vec![start];
        while let Some(block) = stack.pop() {
            if block == target {
                return true;
            }
            match seen.get_mut(block) {
                Some(mark) if !*mark => *mark = true,
                _ => continue,
            }
            stack.extend(
                self.out(block)
                    .iter()
                    .filter(|edge| !self.decides(edge) || chosen.contains(&(block, edge.exit)))
                    .map(|edge| edge.to),
            );
        }
        false
    }

    /// The blocks of a For each's body: everything its body exit reaches.
    pub(crate) fn body_of(&self, for_each: usize) -> Vec<bool> {
        self.reach(
            self.out(for_each)
                .iter()
                .filter(|edge| edge.exit == Exit::Body)
                .map(|edge| edge.to),
        )
    }
}
