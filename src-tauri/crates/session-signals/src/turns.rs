use std::time::{Duration, Instant};

/// A state that held for less was not a person's to answer: a request that a hook answers stood for
/// 0.24 to 0.38 s. It also makes one list of the few writes with which a session begins.
const SETTLES: Duration = Duration::from_secs(1);
/// Sessions that never settle do not put off the list for the others any longer.
const AT_THE_LATEST: Duration = Duration::from_secs(5);
/// Between two lists of one settings folder, whatever happens.
const APART: Duration = Duration::from_secs(10);
/// A list no change asked for, while a session runs: a killed one leaves its file as it was.
const UNPROMPTED: Duration = Duration::from_mins(5);
/// After this many failures in a row the next try waits longer, whatever changes.
const QUICK_RETRIES: u32 = 2;
const SLOW_RETRY: Duration = Duration::from_mins(1);

/// How one list went.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Asked {
    SomeRun,
    NoneRuns,
    Failed,
}

/// Changes that no list was asked about yet.
#[derive(Debug, Clone, Copy)]
struct Changes {
    first: Instant,
    last: Instant,
}

/// When the list of one settings folder is due. It keeps no clock: who calls it says what time it is
/// and sleeps until `due_at`, or until a change is told.
#[derive(Debug, Clone, Copy)]
pub struct Turns {
    changes: Option<Changes>,
    /// The soonest a change may be asked about.
    from: Instant,
    unprompted: Option<Instant>,
    is_being_read: bool,
    failures: u32,
}

impl Turns {
    /// The first list is due at once.
    pub const fn from(now: Instant) -> Self {
        Self {
            changes: None,
            from: now,
            unprompted: Some(now),
            is_being_read: false,
            failures: 0,
        }
    }

    /// `None` while the list is being read, and once a list named no session. After that only a
    /// change makes one due, so that a Claude Code that writes no such file, or a folder that `Watch`
    /// could not watch, needs another sign that a session began: `changed` takes that one too.
    pub fn due_at(&self) -> Option<Instant> {
        if self.is_being_read {
            return None;
        }
        let prompted = self.changes.map(|Changes { first, last }| {
            let settled = (last + SETTLES).min(first + AT_THE_LATEST);
            settled.max(self.from)
        });
        [prompted, self.unprompted].into_iter().flatten().min()
    }

    /// A session's file was written, or a notice of one may have been lost.
    pub fn changed(&mut self, now: Instant) {
        let first = self.changes.map_or(now, |changes| changes.first);
        self.changes = Some(Changes { first, last: now });
    }

    /// The list is being asked for. A change told from here on, or one that had not settled, may not
    /// be in it as it stays: it is asked about again.
    pub fn begins(&mut self, now: Instant) {
        self.is_being_read = true;
        self.changes = self
            .changes
            .filter(|changes| changes.last + SETTLES > now)
            .map(|Changes { last, .. }| Changes { first: now, last });
    }

    /// The list asked for last has ended.
    pub fn ended(&mut self, how: Asked, now: Instant) {
        self.is_being_read = false;
        self.failures = match how {
            Asked::Failed => self.failures.saturating_add(1),
            Asked::SomeRun | Asked::NoneRuns => 0,
        };
        self.from = now
            + if self.failures > QUICK_RETRIES {
                SLOW_RETRY
            } else {
                APART
            };
        self.unprompted = match how {
            Asked::SomeRun => Some(now + UNPROMPTED),
            Asked::NoneRuns => None,
            Asked::Failed => Some(self.from),
        };
    }
}
