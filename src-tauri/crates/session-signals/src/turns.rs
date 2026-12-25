use std::time::{Duration, Instant};

/// A session writes its file a few times as it begins: one list for all of them.
const SETTLES: Duration = Duration::from_millis(200);
/// Between two lists of one settings folder, whatever happens.
const APART: Duration = Duration::from_secs(10);
/// A list no change asked for, while a session runs: a killed one leaves its file as it was, and a
/// newer Claude Code may write none.
const UNPROMPTED: Duration = Duration::from_mins(5);
/// After this many failures in a row the next try waits longer.
const QUICK_RETRIES: u32 = 2;
const SLOW_RETRY: Duration = Duration::from_mins(1);

/// How one list went.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asked {
    SomeRun,
    NoneRuns,
    Failed,
}

/// When the list of one settings folder is due. It keeps no clock: who calls it says what time it is
/// and sleeps until `due_at`.
#[derive(Debug, Clone, Copy)]
pub struct Turns {
    due_at: Option<Instant>,
    asked_at: Option<Instant>,
    failures: u32,
}

impl Turns {
    /// The first list is due at once.
    pub const fn from(now: Instant) -> Self {
        Self {
            due_at: Some(now),
            asked_at: None,
            failures: 0,
        }
    }

    /// `None` while no session runs: then only a change makes a list due.
    pub const fn due_at(&self) -> Option<Instant> {
        self.due_at
    }

    /// A session's file was written, or a notice of one may have been lost.
    pub fn changed(&mut self, now: Instant) {
        let settled = now + SETTLES;
        let soonest = self
            .asked_at
            .map_or(settled, |asked| settled.max(asked + APART));
        self.due_at = Some(self.due_at.map_or(soonest, |due| due.min(soonest)));
    }

    /// The list is being asked for now. A change told from here on may not be in it.
    pub const fn begins(&mut self) {
        self.due_at = None;
    }

    /// The list asked for last has ended.
    pub fn ended(&mut self, how: Asked, now: Instant) {
        self.asked_at = Some(now);
        self.failures = match how {
            Asked::Failed => self.failures.saturating_add(1),
            Asked::SomeRun | Asked::NoneRuns => 0,
        };
        let has_changed_since = self.due_at.is_some();
        self.due_at = match how {
            _ if has_changed_since => Some(now + APART),
            Asked::SomeRun => Some(now + UNPROMPTED),
            Asked::NoneRuns => None,
            Asked::Failed if self.failures <= QUICK_RETRIES => Some(now + APART),
            Asked::Failed => Some(now + SLOW_RETRY),
        };
    }
}
