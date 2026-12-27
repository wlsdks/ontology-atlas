use std::sync::Arc;
use std::time::{Duration, Instant};

use machine_calls::job::TerminalJob;
use machine_calls::processes::Processes;

use super::Terminal;

/// A program is ended so long before nobody waits any more, so that its end is still seen.
const ENDED_WITHIN: Duration = Duration::from_millis(500);

/// What ran in terminals as they were about to close.
///
/// The close of its console tells a program to end, as a hang-up does on the other systems, and Windows ends one
/// that does not after a few seconds. One that has left the console hears nothing. So what still runs at
/// last is ended from here: there is no signal it could be asked with.
pub(super) struct Ends {
    jobs: Vec<Arc<TerminalJob>>,
    are_ended: bool,
}

impl Ends {
    pub(super) fn of(_: &impl Processes, terminals: &[&Arc<Terminal>]) -> Self {
        let sides = terminals.iter().filter_map(|one| one.side.upgrade());
        Self {
            jobs: sides.map(|side| Arc::clone(&side.job)).collect(),
            are_ended: false,
        }
    }

    #[expect(clippy::unused_self, reason = "a job needs no list to be ended")]
    pub(super) const fn is_listed(&self) -> bool {
        true
    }

    /// `None` when nobody can say.
    pub(super) fn still_run(&mut self, _: &impl Processes, until: Instant) -> Option<usize> {
        if !self.are_ended && Instant::now() + ENDED_WITHIN >= until {
            self.are_ended = true;
            for job in &self.jobs {
                let _ = job.end_programs();
            }
        }
        let count = |job: &Arc<TerminalJob>| {
            let programs = job.programs().ok()?;
            Some(programs.iter().filter(|one| !one.is_apart).count())
        };
        self.jobs.iter().map(count).sum()
    }
}
