//! The one pass every log is read with.

use std::collections::VecDeque;
use std::io::{self, Read};

use serde::de::DeserializeOwned;

/// A longer line is one no writer of Atlas's makes, and is never held whole.
pub const LINE_MAX_BYTES: usize = 1024 * 1024;

/// How much is read between two looks at the time.
const CHUNK_BYTES: usize = 256 * 1024;

/// One line of a log, without its newline. A blank line is none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LogLine<'a> {
    Whole(&'a [u8]),
    /// Over [`LINE_MAX_BYTES`].
    TooLong,
    /// The last line, without a newline: someone is writing it, or was cut off as they did. At most
    /// [`LINE_MAX_BYTES`] of it.
    Unended(&'a [u8]),
}

/// What one pass over a log came to. A pass cut short tells nothing: a count of a part would read
/// as the count of the whole.
#[derive(Debug, PartialEq, Eq)]
pub enum Pass<T> {
    ToTheEnd(T),
    OutOfTime,
}

/// Gives `line` every line of `from` in order. O(bytes) time, O(longest line) memory.
pub fn each_line(
    mut from: impl Read,
    mut is_out_of_time: impl FnMut() -> bool,
    mut line: impl FnMut(LogLine<'_>),
) -> io::Result<Pass<()>> {
    let mut chunk = vec![0; CHUNK_BYTES];
    let mut begun = Begun::default();
    loop {
        if is_out_of_time() {
            return Ok(Pass::OutOfTime);
        }
        let read = match from.read(&mut chunk) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        let mut rest = chunk.get(..read).unwrap_or_default();
        while let Some((ended, after)) =
            memchr::memchr(b'\n', rest).and_then(|end| rest.split_at_checked(end))
        {
            begun.end_with(ended, &mut line);
            rest = after.get(1..).unwrap_or_default();
        }
        begun.push(rest);
    }
    if !is_blank(&begun.held) {
        line(LogLine::Unended(&begun.held));
    }
    Ok(Pass::ToTheEnd(()))
}

/// The fields of a line that is one JSON object. serde would also read them from an array, in order.
pub(crate) fn fields_of<Line: DeserializeOwned>(line: &[u8]) -> Option<Line> {
    if !line.trim_ascii_start().starts_with(b"{") {
        return None;
    }
    serde_json::from_slice(&whole_characters::in_json(line)).ok()
}

/// What the last `most` lines of a pass said, each with the bytes of its line.
pub(crate) struct LastLines<Entry> {
    kept: VecDeque<(Entry, usize)>,
    most: usize,
    max_bytes: usize,
    weight: usize,
    has_let_go: bool,
}

impl<Entry> LastLines<Entry> {
    /// At most `most` lines, which weigh at most `max_bytes` together.
    pub(crate) fn of(most: usize, max_bytes: usize) -> Self {
        Self {
            kept: VecDeque::with_capacity(most),
            most,
            max_bytes,
            weight: 0,
            has_let_go: false,
        }
    }

    pub(crate) fn push(&mut self, entry: Entry, weight: usize) {
        self.kept.push_back((entry, weight));
        self.weight += weight;
        while self.kept.len() > self.most || self.weight > self.max_bytes {
            let Some((_, weight)) = self.kept.pop_front() else {
                return;
            };
            self.weight -= weight;
            self.has_let_go = true;
        }
    }

    /// Fails when a line was let go for its weight: a shorter list would not say what it lacks.
    pub(crate) fn whole(self) -> io::Result<impl Iterator<Item = Entry>> {
        if self.has_let_go && self.kept.len() < self.most {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "the last entries of the log are over the size an answer may have",
            ));
        }
        Ok(self.kept.into_iter().map(|(entry, _)| entry))
    }
}

/// The line that began in an earlier chunk.
#[derive(Default)]
struct Begun {
    held: Vec<u8>,
    is_too_long: bool,
}

impl Begun {
    fn push(&mut self, more: &[u8]) {
        let room = LINE_MAX_BYTES - self.held.len();
        self.is_too_long |= more.len() > room;
        self.held
            .extend_from_slice(more.get(..room).unwrap_or(more));
    }

    /// Hands on the line that `last` ends. One that began in this chunk is never copied.
    fn end_with(&mut self, last: &[u8], line: &mut impl FnMut(LogLine<'_>)) {
        if self.held.is_empty() {
            hand_on(last, line);
            return;
        }
        self.push(last);
        if self.is_too_long {
            line(LogLine::TooLong);
        } else {
            hand_on(&self.held, line);
        }
        self.held.clear();
        self.is_too_long = false;
    }
}

fn hand_on(whole: &[u8], line: &mut impl FnMut(LogLine<'_>)) {
    if !is_blank(whole) {
        line(LogLine::Whole(whole));
    }
}

fn is_blank(line: &[u8]) -> bool {
    line.trim_ascii().is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gives `bytes` in pieces of `piece`, and stops a signal's way before the first.
    struct InPieces<'a> {
        bytes: &'a [u8],
        piece: usize,
        is_interrupted: bool,
    }

    impl Read for InPieces<'_> {
        fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
            if std::mem::take(&mut self.is_interrupted) {
                return Err(io::ErrorKind::Interrupted.into());
            }
            let most = self.piece.min(into.len());
            self.bytes.read(&mut into[..most])
        }
    }

    fn told(line: LogLine<'_>) -> String {
        match line {
            LogLine::Whole(line) => format!("whole {}", String::from_utf8_lossy(line)),
            LogLine::TooLong => "too long".into(),
            LogLine::Unended(line) => format!("unended {}", String::from_utf8_lossy(line)),
        }
    }

    fn lines_of(bytes: &[u8], piece: usize) -> Vec<String> {
        let from = InPieces {
            bytes,
            piece,
            is_interrupted: true,
        };
        let mut lines = Vec::new();
        let pass = each_line(from, || false, |line| lines.push(told(line)));
        assert_eq!(pass.expect("reads"), Pass::ToTheEnd(()));
        lines
    }

    #[test]
    fn the_lines_are_the_same_however_the_file_arrives() {
        let bytes = b"one\n\n \r\ntwo\r\nthree";
        for piece in 1..=bytes.len() {
            assert_eq!(
                lines_of(bytes, piece),
                ["whole one", "whole two\r", "unended three"],
                "in pieces of {piece}"
            );
        }
        assert_eq!(lines_of(b"one\n", 9), ["whole one"]);
        assert!(lines_of(b"", 9).is_empty());
    }

    #[test]
    fn a_line_over_the_limit_is_passed_over_and_the_next_one_is_read() {
        let mut bytes = vec![b'a'; LINE_MAX_BYTES];
        bytes.extend_from_slice(b"\n");
        bytes.extend(vec![b'b'; LINE_MAX_BYTES + 1]);
        bytes.extend_from_slice(b"\nnext\n");
        let lines = lines_of(&bytes, usize::MAX);
        assert_eq!(lines[0].len(), "whole ".len() + LINE_MAX_BYTES);
        assert_eq!(lines[1..], ["too long", "whole next"]);
    }

    #[test]
    fn a_pass_looks_at_the_time_before_each_chunk_and_ends_when_it_is_up() {
        let mut looks = 0;
        let pass = each_line(
            io::repeat(b'a'),
            || {
                looks += 1;
                looks > 20
            },
            |_| panic!("no line ended"),
        );
        assert_eq!(pass.expect("reads"), Pass::OutOfTime);
        assert_eq!(looks, 21);
    }
}
