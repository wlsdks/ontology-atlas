//! The end of a log of lines, each with its `v`: what the last ones say, and how many of the whole
//! file did not read.

use std::collections::VecDeque;
use std::io::{self, Read};

use atlas_contract::Count;
use confined_files::{FormatStanding, number_standing};

use crate::fields::Fields;
use crate::log::{LogLine, Pass, each_line};

/// How a log is written, and how much of its end is told.
#[derive(Clone, Copy)]
pub(crate) struct LogFormat {
    /// The `v` this build writes.
    pub(crate) own: u32,
    pub(crate) written: Written,
    /// As many of its last lines.
    pub(crate) most: usize,
    /// The most those may weigh together.
    pub(crate) max_bytes: usize,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Written {
    /// By adding a line, so a last one without its newline may still be growing and is no damage.
    LineByLine,
    /// Whole, each time.
    Whole,
}

pub(crate) struct LastLines<Entry> {
    /// The newest at the end.
    pub(crate) entries: Vec<Entry>,
    /// Lines of the whole file a newer Atlas wrote.
    pub(crate) newer: Count,
    /// Lines of the whole file that do not read.
    pub(crate) damaged: Count,
}

impl<Entry> LastLines<Entry> {
    /// Reads a whole log, each line of this build's format with `entry`. Fails when the lines told
    /// are too heavy: a shorter list would not say what it lacks. O(bytes) time, O(`max_bytes` +
    /// longest line) memory.
    pub(crate) fn read(
        from: impl Read,
        format: LogFormat,
        is_out_of_time: impl FnMut() -> bool,
        entry: impl Fn(Fields) -> Option<Entry>,
    ) -> io::Result<Pass<Self>> {
        let mut last = Kept::of(format);
        let (mut newer, mut damaged) = (0_u64, 0_u64);
        let pass = each_line(from, is_out_of_time, |line| {
            let text = match line {
                LogLine::Whole(text) | LogLine::Unended(text) => text,
                LogLine::TooLong => {
                    damaged += 1;
                    return;
                }
            };
            match Line::of(text, format.own, &entry) {
                Line::Own(entry) => last.push(entry, text.len()),
                Line::Newer => newer += 1,
                Line::Damaged => {
                    let may_grow = format.written == Written::LineByLine
                        && matches!(line, LogLine::Unended(_));
                    damaged += u64::from(!may_grow);
                }
            }
        })?;
        match pass {
            Pass::OutOfTime => Ok(Pass::OutOfTime),
            Pass::ToTheEnd(()) => Ok(Pass::ToTheEnd(Self {
                entries: last.whole()?,
                newer: Count::of(newer),
                damaged: Count::of(damaged),
            })),
        }
    }
}

enum Line<Entry> {
    Own(Entry),
    Newer,
    Damaged,
}

impl<Entry> Line<Entry> {
    fn of(text: &[u8], own: u32, entry: impl Fn(Fields) -> Option<Entry>) -> Self {
        let Some(fields) = Fields::read(text) else {
            return Self::Damaged;
        };
        match number_standing(fields.get("v"), own) {
            FormatStanding::Own => entry(fields).map_or(Self::Damaged, Self::Own),
            FormatStanding::Newer => Self::Newer,
            FormatStanding::Absent | FormatStanding::Older | FormatStanding::NotANumber => {
                Self::Damaged
            }
        }
    }
}

/// The last entries, each with the bytes of its line.
struct Kept<Entry> {
    entries: VecDeque<(Entry, usize)>,
    most: usize,
    max_bytes: usize,
    weight: usize,
    has_let_go: bool,
}

impl<Entry> Kept<Entry> {
    fn of(format: LogFormat) -> Self {
        Self {
            entries: VecDeque::with_capacity(format.most),
            most: format.most,
            max_bytes: format.max_bytes,
            weight: 0,
            has_let_go: false,
        }
    }

    fn push(&mut self, entry: Entry, weight: usize) {
        self.entries.push_back((entry, weight));
        self.weight += weight;
        while self.entries.len() > self.most || self.weight > self.max_bytes {
            let Some((_, weight)) = self.entries.pop_front() else {
                return;
            };
            self.weight -= weight;
            self.has_let_go = true;
        }
    }

    /// Fails when a line was let go for its weight.
    fn whole(self) -> io::Result<Vec<Entry>> {
        if self.has_let_go && self.entries.len() < self.most {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "the last entries of the log are over the size an answer may have",
            ));
        }
        Ok(self.entries.into_iter().map(|(entry, _)| entry).collect())
    }
}
