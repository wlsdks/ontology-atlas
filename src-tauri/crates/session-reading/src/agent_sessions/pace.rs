//! When the session list may be read again: each read starts a 140 MB program, so it is paced.
//! The session files are read on their own, quicker pace (`a4745bcf`): a read of them starts no
//! program and takes only what was appended.

use std::time::{Duration, Instant};

/// With the same sessions running, one read in this long.
pub(crate) const STEADY_GAP: Duration = Duration::from_secs(10);
/// After a session appears or ends, the next read comes this soon.
pub(crate) const CHANGE_GAP: Duration = Duration::from_secs(1);

/// The session files of the last list's sessions are read at most once in this long.
pub(crate) const RECORDS_GAP: Duration = Duration::from_secs(5);

/// A Claude Code session as the process read shows it: its pid and start, in seconds.
pub(crate) type SeenSession = (u32, Option<i64>);

#[derive(Default)]
pub(crate) struct Pace {
    last_read: Option<Instant>,
    sessions_at_last_read: Vec<SeenSession>,
}

impl Pace {
    /// Whether a read is due at `now` for these sessions, given in one order; a due read is
    /// recorded as taken. Never due with no session running.
    pub(crate) fn take_turn(&mut self, now: Instant, sessions: &[SeenSession]) -> bool {
        if sessions.is_empty() {
            return false;
        }
        let due = match self.last_read {
            None => true,
            Some(last) => {
                let gap = now.saturating_duration_since(last);
                gap >= STEADY_GAP || (gap >= CHANGE_GAP && self.sessions_at_last_read != sessions)
            }
        };
        if due {
            self.last_read = Some(now);
            self.sessions_at_last_read = sessions.to_vec();
        }
        due
    }

    /// The same for a person's press, which goes by no list older than [`CHANGE_GAP`].
    pub(crate) fn take_press_turn(&mut self, now: Instant, sessions: &[SeenSession]) -> bool {
        let is_fresh = |last| now.saturating_duration_since(last) < CHANGE_GAP;
        if sessions.is_empty()
            || (self.last_read.is_some_and(is_fresh) && self.sessions_at_last_read == sessions)
        {
            return false;
        }
        self.last_read = Some(now);
        self.sessions_at_last_read = sessions.to_vec();
        true
    }

    /// Counts the gap to the next read from `now`, when the read taken ended, if a read was taken.
    pub(crate) fn read_ended(&mut self, now: Instant) {
        if let Some(last) = self.last_read.as_mut() {
            *last = (*last).max(now);
        }
    }

    /// The next ask reads as after a change: at least `CHANGE_GAP` after the last read, never at
    /// once. For a read the person switched off and on again.
    pub(crate) fn expect_change(&mut self) {
        self.sessions_at_last_read.clear();
    }
}

/// When the session files may be read again, apart from the list.
#[derive(Default)]
pub(crate) struct RecordsPace {
    last_read: Option<Instant>,
}

impl RecordsPace {
    /// Whether `RECORDS_GAP` has passed since the last read, or none was taken.
    pub(crate) fn due(&self, now: Instant) -> bool {
        self.last_read
            .is_none_or(|last| now.saturating_duration_since(last) >= RECORDS_GAP)
    }

    pub(crate) fn read_at(&mut self, now: Instant) {
        self.last_read = Some(now);
    }

    /// The next ask reads the files at once: after the steps read was switched.
    pub(crate) fn forget(&mut self) {
        self.last_read = None;
    }
}
