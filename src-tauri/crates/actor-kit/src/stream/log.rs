use std::collections::VecDeque;
use std::sync::Arc;

use super::{Position, UNACKNOWLEDGED_BYTES};

/// How much an owner keeps for the attachments that are behind, all of them together. One further
/// behind is told the present instead.
const KEPT_BYTES: usize = 4 * UNACKNOWLEDGED_BYTES;

/// The newest items of a stream, each as its JSON: at most [`KEPT_BYTES`], or the newest alone.
#[derive(Debug, Default)]
pub(super) struct Log {
    kept: VecDeque<Arc<str>>,
    kept_bytes: usize,
    newest: Position,
}

/// What follows a place in a stream.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum After {
    Nothing,
    Item(Arc<str>),
    NotKept,
    /// Nothing, now and later.
    Ended,
}

impl Log {
    pub(super) fn newest(&self) -> Position {
        self.newest
    }

    pub(super) fn push(&mut self, item: Arc<str>) {
        self.newest = self.newest.next();
        self.kept_bytes += item.len();
        self.kept.push_back(item);
        while self.kept_bytes > KEPT_BYTES && self.kept.len() > 1 {
            if let Some(oldest) = self.kept.pop_front() {
                self.kept_bytes -= oldest.len();
            }
        }
    }

    /// Whoever is behind is told the present instead.
    pub(super) fn forget(&mut self) {
        self.kept.clear();
        self.kept_bytes = 0;
    }

    #[cfg(test)]
    pub(super) fn kept_bytes(&self) -> usize {
        self.kept_bytes
    }

    #[cfg(test)]
    pub(super) fn kept(&self) -> usize {
        self.kept.len()
    }

    pub(super) fn after(&self, told: Position) -> After {
        let behind = self.newest.0.saturating_sub(told.0);
        if behind == 0 {
            return After::Nothing;
        }
        usize::try_from(behind)
            .ok()
            .and_then(|behind| self.kept.len().checked_sub(behind))
            .and_then(|place| self.kept.get(place))
            .map_or(After::NotKept, |item| After::Item(Arc::clone(item)))
    }
}
