//! Which of the rows a check finds are written out. Every row is counted; a row costs its words
//! only when it is wanted.

use crate::compiled_graph::NodeId;
use crate::query::node_mask::NodeMask;

/// The first `limit` rows, of all of them or only of those about some nodes. The nodes are looked
/// at before the limit, so a row about one of them is never lost behind rows about others.
#[derive(Clone, Copy)]
pub struct WantedRows<'n> {
    limit: usize,
    about: Option<&'n NodeMask>,
}

impl<'n> WantedRows<'n> {
    pub(crate) fn first(limit: usize) -> Self {
        Self { limit, about: None }
    }

    pub(crate) fn first_about(nodes: &'n NodeMask, limit: usize) -> Self {
        Self {
            limit,
            about: Some(nodes),
        }
    }

    pub(crate) fn limit(self) -> usize {
        self.limit
    }

    /// Whether a row that names `nodes` is about one that was asked for.
    pub(crate) fn is_about_any(self, nodes: &[NodeId]) -> bool {
        self.about
            .is_none_or(|asked| nodes.iter().any(|node| asked.contains(*node)))
    }

    /// The rows to write of `found`, where `node_of` says which node each is about.
    pub(crate) fn of<T>(
        self,
        found: &[T],
        node_of: impl Fn(&T) -> NodeId,
    ) -> impl Iterator<Item = &T> {
        found
            .iter()
            .filter(move |row| self.is_about_any(&[node_of(row)]))
            .take(self.limit)
    }
}
