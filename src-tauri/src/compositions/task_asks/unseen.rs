//! The runs that no panel shows. The page that asked for one waits for it and ends it; where that page is gone, or
//! waits for something that never comes, nobody would.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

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

impl Reads {
    /// Its window was closed, or another page begins, which knows nothing of the runs this one waited for.
    pub(crate) fn page_is_gone(&self) {
        self.pages.0.fetch_add(1, Ordering::SeqCst);
        for terminal in self.talks.on_no_list() {
            self.ends_after(terminal, Duration::ZERO);
        }
    }

    /// Ends the run on a thread of its own, also where a question or words stand in its terminal: nobody sees them.
    pub(super) fn ends_after(&self, terminal: String, most: Duration) {
        let work = self.work.clone();
        let ends = std::thread::Builder::new()
            .name("unseen run".into())
            .spawn(move || {
                std::thread::sleep(most);
                if !work.end_agent_of_a_panel(&terminal) {
                    log::warn!("a run that nobody sees could not be ended");
                }
            });
        if let Err(why) = ends {
            log::warn!("nothing ends a run that nobody sees: {why}");
        }
    }
}
