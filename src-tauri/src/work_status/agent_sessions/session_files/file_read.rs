//! One session's or subagent's own file as far as it has been read: onward from its cursor and,
//! with the steps read on, back through what an onward read passed over, newest first, until the
//! last 15 minutes are covered.

use std::cmp::Reverse;
use std::ops::Range;
use std::path::Path;

use super::Reading;
use super::records::{Record, read_record};
use super::steps::ToolUseSteps;
use super::tail::{Cursor, READ_CAP_BYTES, read_back, read_within};
use super::trail::Trail;
use crate::work_status::step_trail::{HandKey, KnownHand, WINDOW_MS};

#[derive(Default)]
pub(crate) struct FileRead {
    cursor: Cursor,
    /// Every record from here on was read; `None`: from the file's first.
    known_from_ms: Option<i64>,
    /// With steps: the stretches passed over and still to read, the newest last.
    gaps: Vec<Gap>,
    pub(crate) tool_uses: ToolUseSteps,
    pub(crate) trail: Trail,
}

/// A stretch of the file an onward read passed over.
struct Gap {
    unread: Range<u64>,
    /// What `known_from_ms` was before it, and is again once it is read.
    below_ms: Option<i64>,
    /// Steps found in it take the numbers under this one.
    before_seq: i64,
    /// Its last line did not fit what was left of a read; it goes first in the next one.
    long_line: bool,
}

impl FileRead {
    pub(crate) fn known_from_ms(&self) -> Option<i64> {
        self.known_from_ms
    }

    /// What the step trail answers from for this file's session or subagent.
    pub(crate) fn known_hand(&self, hand: HandKey) -> KnownHand {
        let steps = self.trail.known_steps();
        let first_seq = steps.keys().next().copied();
        KnownHand {
            hand,
            trail: self.trail.id(),
            known_since_ms: self
                .known_from_ms
                .max(self.trail.cut_ms())
                .unwrap_or_default(),
            first_seq: first_seq.unwrap_or_else(|| self.trail.next_seq()),
            steps,
        }
    }

    /// Records before `ms` were read and not used.
    pub(crate) fn known_only_from(&mut self, ms: i64) {
        self.known_from_ms = Some(ms);
    }

    /// The records appended since the last read, not yet taken; `None` when nothing could be read.
    pub(crate) fn onward(
        &mut self,
        path: &Path,
        budget: &mut u64,
        reading: &Reading,
    ) -> Option<Vec<Record>> {
        let appended = read_within(path, &mut self.cursor, budget)?;
        if appended.first {
            self.stop_going_back();
            self.known_from_ms = None;
        }
        let records = records_of(&appended.lines, reading.steps);
        if let Some(unread) = appended.skipped {
            if reading.steps {
                self.pass_over(unread);
            }
            self.known_from_ms = Some(first_time(&records).unwrap_or(reading.now_ms));
        }
        Some(records)
    }

    /// A stretch passed over is read back later; one that only grew by the rest of a long line
    /// keeps its place.
    fn pass_over(&mut self, unread: Range<u64>) {
        if let Some(gap) = self.gaps.last_mut()
            && gap.unread.start == unread.start
        {
            gap.unread = unread;
            return;
        }
        self.gaps.push(Gap {
            unread,
            below_ms: self.known_from_ms,
            before_seq: self.trail.leave_room(),
            long_line: false,
        });
    }

    /// Takes one appended record's tool uses and steps. O(uses × log steps + results × steps).
    pub(crate) fn take(&mut self, record: &Record, now_ms: i64) {
        self.count_tool_uses(record, now_ms);
        self.trail.take(record);
    }

    fn count_tool_uses(&mut self, record: &Record, now_ms: i64) {
        if let Some(at_ms) = record.at_ms {
            for _ in 0..record.tool_uses {
                self.tool_uses.add(at_ms, now_ms);
            }
        }
    }

    /// Lets go of what is past the window or the most kept, and of the stretches behind that.
    pub(crate) fn settle(&mut self, now_ms: i64) {
        self.trail.settle(now_ms);
        if self.is_known_far_enough(now_ms) {
            self.stop_going_back();
        }
    }

    /// Whether nothing the window or the most kept would hold is missing.
    fn is_known_far_enough(&self, now_ms: i64) -> bool {
        self.known_from_ms <= self.trail.cut_ms().max(Some(now_ms - WINDOW_MS))
    }

    /// Whether its last 15 minutes are all read: a stretch given up counts until it is that old.
    pub(crate) fn is_covered(&self, now_ms: i64) -> bool {
        self.gaps.is_empty() && self.is_known_far_enough(now_ms)
    }

    /// Gives up the stretches still unread: what is known starts after the newest of them.
    pub(crate) fn stop_going_back(&mut self) {
        if let Some(newest) = self.gaps.last() {
            self.trail.end_earlier(Some(newest.before_seq));
            self.gaps.clear();
        }
    }

    /// Whose turn it is to be read back, the greatest first: a long line left over, then the file
    /// known for the shortest time. `None`: nothing to read back.
    pub(crate) fn turn(&self) -> Option<impl Ord + use<>> {
        let gap = self.gaps.last().filter(|_| !self.cursor.is_in_line())?;
        Some((gap.long_line, self.known_from_ms, Reverse(gap.unread.start)))
    }

    /// Takes the newest records passed over, within `budget`, and returns them for what else their
    /// file's owner reads there; `None` when `budget` has too little left for a read.
    pub(crate) fn back(
        &mut self,
        path: &Path,
        budget: &mut u64,
        reading: &Reading,
    ) -> Option<Vec<Record>> {
        let gap = self.gaps.last_mut()?;
        if *budget < READ_CAP_BYTES.min(gap.unread.end - gap.unread.start) {
            return None;
        }
        let Some(read) = read_back(path, &self.cursor, &mut gap.unread, *budget) else {
            self.stop_going_back();
            return Some(vec![]);
        };
        *budget = budget.saturating_sub(read.bytes_read);
        if read.lines.is_empty() {
            if gap.long_line {
                self.stop_going_back();
            } else {
                gap.long_line = true;
            }
            return Some(vec![]);
        }
        gap.long_line = false;
        let records = records_of(&read.lines, reading.steps);
        self.trail.take_earlier(&records, &mut gap.before_seq);
        if gap.unread.is_empty() {
            self.known_from_ms = gap.below_ms;
            self.gaps.pop();
            if self.gaps.is_empty() {
                self.trail.end_earlier(None);
            }
        } else if let Some(first_ms) = first_time(&records) {
            self.known_from_ms = Some(first_ms);
        }
        for record in &records {
            self.count_tool_uses(record, reading.now_ms);
        }
        self.settle(reading.now_ms);
        Some(records)
    }
}

fn records_of(lines: &[u8], steps: bool) -> Vec<Record> {
    lines
        .split(|byte| *byte == b'\n')
        .filter_map(|line| read_record(line, steps))
        .collect()
}

pub(crate) fn first_time(records: &[Record]) -> Option<i64> {
    records.iter().find_map(|record| record.at_ms)
}
