//! The runs that no panel shows. The page that asked for one waits for it and ends it; where that page is gone, or
//! waits for something that never comes, nobody would.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use started_work::StartedWork;

use super::operations::TalkRun;
use super::reads::Reads;

/// How long each kind may run at most, whatever it does. The page ends its own a little earlier, and says so.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Ceilings {
    pub(crate) answer: Duration,
    pub(crate) round: Duration,
}

impl Default for Ceilings {
    fn default() -> Self {
        Self {
            answer: Duration::from_mins(11),
            round: Duration::from_mins(21),
        }
    }
}

/// How many pages have gone. A run that one asked for is not left to the next.
#[derive(Clone, Default)]
pub(crate) struct Pages(Arc<AtomicUsize>);

impl Pages {
    pub(super) fn gone(&self) -> usize {
        self.0.load(Ordering::SeqCst)
    }

    pub(super) fn one_goes(&self) {
        self.0.fetch_add(1, Ordering::SeqCst);
    }
}

impl Ceilings {
    /// `None` for a run that a panel shows.
    pub(super) const fn of(self, run: &TalkRun) -> Option<Duration> {
        match run {
            TalkRun::WithoutTools {} => Some(self.answer),
            TalkRun::OfARound { .. } => Some(self.round),
            TalkRun::InTheFolder {} | TalkRun::OnAFix { .. } => None,
        }
    }
}

/// Whatever stands in its terminal, for nobody is there to see it.
pub(super) fn end_unseen(work: &StartedWork, terminal: &str) {
    work.end_unseen(terminal, |has_ended| {
        if !has_ended {
            log::warn!("a run that nobody sees could not be ended");
        }
    });
}

impl Reads {
    /// Its window was closed, or another page begins, which knows nothing of the runs this one waited for.
    pub(crate) fn page_is_gone(&self) {
        self.pages.one_goes();
        for terminal in self.talks.on_no_list() {
            end_unseen(&self.work, &terminal);
        }
    }
}
