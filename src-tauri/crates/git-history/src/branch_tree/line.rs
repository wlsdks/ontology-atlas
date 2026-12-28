//! One line of commits beside the trunk, and what each of its commits brought.

use super::graph::{At, Graph, Marks};
use super::{Own, Row};

/// Used again for each line, so that a line costs what it holds and not what the graph does.
pub(super) struct Lines<'g> {
    graph: &'g Graph,
    /// The line that marked a commit last, and its commit that first brought that one.
    brought: Marks<(usize, At)>,
    drawn: usize,
}

impl<'g> Lines<'g> {
    pub(super) fn new(graph: &'g Graph) -> Self {
        Self {
            brought: Marks::of(graph, (0, 0)),
            graph,
            drawn: 0,
        }
    }

    /// The commits along first parents from `tip` until one that `is_known` before, and those of them
    /// that have a row: a merge has one only where it brought a commit that is no merge and that the
    /// line did not hold.
    pub(super) fn draw(&mut self, tip: At, is_known: impl Fn(At) -> bool) -> (Vec<At>, Own) {
        self.drawn += 1;
        let line: Vec<At> = self
            .graph
            .line(tip)
            .take_while(|at| !is_known(*at))
            .collect();
        for at in &line {
            self.brought.set(*at, (self.drawn, *at));
        }
        let mut own = Own::default();
        let graph = self.graph;
        let look_at = |at: At, own: &mut Own| {
            own.is_cut |= !graph.is_read(at);
            own.reaches_a_first_commit |= graph.is_read(at) && graph.parents(at).is_empty();
        };
        // Of merges without a row that stand below every row.
        let mut below = 0;
        let mut open = Vec::new();
        for by in line.iter().rev() {
            let (mut news, mut commits) = (0, 1);
            look_at(*by, &mut own);
            open.extend(self.graph.parents(*by));
            while let Some(at) = open.pop() {
                if self.by(at).is_some() || is_known(at) {
                    continue;
                }
                self.brought.set(at, (self.drawn, *by));
                commits += 1;
                look_at(at, &mut own);
                news += u64::from(!self.graph.is_merge(at));
                open.extend(self.graph.parents(at));
            }
            own.commits += commits;
            let is_merge = self.graph.is_merge(*by);
            if !is_merge || news > 0 {
                own.rows.push(Row {
                    at: *by,
                    brought: is_merge.then_some(news),
                    commits: commits + std::mem::take(&mut below),
                });
            } else if let Some(older) = own.rows.last_mut() {
                older.commits += commits;
            } else {
                below += commits;
            }
        }
        own.rows.reverse();
        (line, own)
    }

    /// The commit of the line drawn last that brought `at`.
    pub(super) fn by(&self, at: At) -> Option<At> {
        let (drawn, by) = self.brought.get(at);
        (drawn == self.drawn).then_some(by)
    }
}
