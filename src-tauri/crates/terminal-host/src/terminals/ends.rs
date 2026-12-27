use std::sync::Arc;
use std::time::Instant;

use machine_calls::processes::{Processes, Unlisted};

use super::Terminal;
use crate::end_rule::{Ending, Root, terminate};
use crate::pseudo_terminal::AtlasSide;

/// What ran in terminals as they were about to close, each program told once to end.
pub(super) struct Ends {
    ending: Ending,
    /// Without a listing the closed terminal still hangs up its shell, and nothing is signalled.
    is_listed: bool,
}

impl Ends {
    pub(super) fn of(listing: &impl Processes, terminals: &[&Arc<Terminal>]) -> Self {
        let mut ending = Ending::default();
        let is_listed = find_what_runs_in(listing, terminals, &mut ending).is_ok();
        Self { ending, is_listed }
    }

    pub(super) const fn is_listed(&self) -> bool {
        self.is_listed
    }

    /// `None` when nobody can say.
    pub(super) fn still_run(&mut self, listing: &impl Processes, _until: Instant) -> Option<usize> {
        let signals = || self.ending.signal(listing, terminate).ok();
        self.is_listed.then(signals).flatten()
    }
}

pub(super) fn find_what_runs_in(
    listing: &impl Processes,
    terminals: &[&Arc<Terminal>],
    ending: &mut Ending,
) -> Result<(), Unlisted> {
    // Kept open until all are listed, so each number is still that terminal's.
    let open: Vec<Option<Arc<AtlasSide>>> = terminals
        .iter()
        .map(|terminal| terminal.side.upgrade())
        .collect();
    let roots: Vec<Root> = terminals
        .iter()
        .zip(&open)
        .map(|(terminal, side)| Root {
            key: terminal.root,
            device: side.as_ref().map(|side| side.device),
        })
        .collect();
    ending.find(listing, &roots)
}
