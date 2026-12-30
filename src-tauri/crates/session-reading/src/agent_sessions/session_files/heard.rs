//! Which sessions wrote to one session in the last hour, and when; never what they said.

use std::collections::BTreeSet;

use super::super::session_facts::HeardFrom;
use super::records::Record;

const KEPT_MS: i64 = 60 * 60 * 1000;
const MOST_KEPT: usize = 200;

/// By time, then sender.
#[derive(Default)]
pub(crate) struct Heard(BTreeSet<(i64, u32)>);

impl Heard {
    /// O(log messages).
    pub(crate) fn take(&mut self, record: &Record) {
        if let Some((at_ms, from_pid)) = record.at_ms.zip(record.sent_by) {
            self.0.insert((at_ms, from_pid));
            if self.0.len() > MOST_KEPT {
                self.0.pop_first();
            }
        }
    }

    /// Those of the hour before `now_ms`, oldest first; older ones are forgotten. O(messages).
    pub(crate) fn read(&mut self, now_ms: i64) -> Vec<HeardFrom> {
        self.0 = self.0.split_off(&(now_ms - KEPT_MS, 0));
        self.0
            .iter()
            .map(|(at_ms, from_pid)| HeardFrom {
                from_pid: *from_pid,
                at_ms: *at_ms,
            })
            .collect()
    }
}
