//! The text of a source file as the lines a read quotes: each line keeps its own terminator
//! (`\r\n`, `\n` or a lone `\r`), so what is served is the file's bytes, not a rewrite of them.
//!
//! A file is held as its text and where each line ends: two allocations, however many lines it
//! has, and a run of lines is a slice of the text, so serving or hashing one copies nothing.

use std::iter::FusedIterator;

/// The text of a file and the end of each of its lines. No line is empty.
pub struct SourceLines {
    text: Box<str>,
    /// `0`, then the byte offset after each line: line `i` (from 0) is `bounds[i]..bounds[i + 1]`.
    bounds: Vec<u32>,
}

impl SourceLines {
    /// `text` cut after each line terminator; the last line has none when the file does not end in
    /// one. A text of 4 GiB or more is cut at its first 4 GiB; a read opens far less than that.
    pub fn new(text: impl Into<Box<str>>) -> Self {
        let text: Box<str> = text.into();
        let bytes = text.as_bytes();
        let limit = bytes.len().min(u32::MAX as usize);
        let mut bounds = Vec::with_capacity(bytes.len() / 32 + 2);
        bounds.push(0);
        let mut start = 0;
        while let Some(found) = bytes
            .get(start..limit)
            .and_then(|rest| memchr::memchr2(b'\n', b'\r', rest))
        {
            let at = start + found;
            let end = if bytes.get(at) == Some(&b'\r') && bytes.get(at + 1) == Some(&b'\n') {
                at + 2
            } else {
                at + 1
            };
            bounds.push(offset(end.min(limit)));
            start = end;
        }
        if start < limit {
            bounds.push(offset(limit));
        }
        Self { text, bounds }
    }

    pub fn lines(&self) -> Lines<'_> {
        Lines {
            text: &self.text,
            bounds: &self.bounds,
        }
    }
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "every offset is clamped below u32::MAX first"
)]
fn offset(at: usize) -> u32 {
    at.min(u32::MAX as usize) as u32
}

/// A run of a file's lines, as a slice of the text it was cut from.
#[derive(Clone, Copy)]
pub struct Lines<'a> {
    text: &'a str,
    /// One more than the lines: the start of the first, then the end of each.
    bounds: &'a [u32],
}

impl<'a> Lines<'a> {
    pub fn len(&self) -> usize {
        self.bounds.len().saturating_sub(1)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The line at 0-based `index`, terminator and all.
    pub fn get(&self, index: usize) -> Option<&'a str> {
        let start = *self.bounds.get(index)? as usize;
        let end = *self.bounds.get(index + 1)? as usize;
        self.text.get(start..end)
    }

    /// The lines from 0-based `start` up to, not including, `end`, each clamped to the run.
    pub fn between(&self, start: usize, end: usize) -> Lines<'a> {
        let start = start.min(self.len());
        let end = end.clamp(start, self.len());
        Lines {
            text: self.text,
            bounds: self.bounds.get(start..=end).unwrap_or(&[]),
        }
    }

    /// The run's lines joined, as the file holds them.
    pub fn joined(&self) -> &'a str {
        match (self.bounds.first(), self.bounds.last()) {
            (Some(start), Some(end)) => self.text.get(*start as usize..*end as usize).unwrap_or(""),
            _ => "",
        }
    }

    pub fn iter(&self) -> LineIter<'a> {
        LineIter {
            lines: *self,
            front: 0,
            back: self.len(),
        }
    }
}

impl<'a> IntoIterator for Lines<'a> {
    type Item = &'a str;
    type IntoIter = LineIter<'a>;

    fn into_iter(self) -> LineIter<'a> {
        self.iter()
    }
}

/// The lines of a [`Lines`], in order.
#[derive(Clone)]
pub struct LineIter<'a> {
    lines: Lines<'a>,
    front: usize,
    back: usize,
}

impl<'a> Iterator for LineIter<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<&'a str> {
        if self.front >= self.back {
            return None;
        }
        let line = self.lines.get(self.front);
        self.front += 1;
        line
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        let left = self.back - self.front;
        (left, Some(left))
    }

    fn nth(&mut self, skip: usize) -> Option<&'a str> {
        self.front = self.front.saturating_add(skip).min(self.back);
        self.next()
    }
}

impl<'a> DoubleEndedIterator for LineIter<'a> {
    fn next_back(&mut self) -> Option<&'a str> {
        if self.front >= self.back {
            return None;
        }
        self.back -= 1;
        self.lines.get(self.back)
    }
}

impl ExactSizeIterator for LineIter<'_> {}

impl FusedIterator for LineIter<'_> {}

/// How many lines a read of `text` quotes: one after each `\r\n`, `\n` or lone `\r`, and one
/// for a last line without a terminator. `"x\ny\n"` has two, so a cite of `L3` names no line.
pub fn line_count(text: &str) -> usize {
    let bytes = text.as_bytes();
    let mut lines = 0;
    let mut start = 0;
    while let Some(found) = bytes
        .get(start..)
        .and_then(|rest| memchr::memchr2(b'\n', b'\r', rest))
    {
        let at = start + found;
        start = if bytes.get(at) == Some(&b'\r') && bytes.get(at + 1) == Some(&b'\n') {
            at + 2
        } else {
            at + 1
        };
        lines += 1;
    }
    lines + usize::from(start < bytes.len())
}

/// The text of `bytes`, or `None` when they are not UTF-8. A leading byte-order mark stays: a
/// quoted line must show what the file holds.
pub fn decode_source(bytes: &[u8]) -> Option<&str> {
    std::str::from_utf8(bytes).ok()
}

/// The indentation of a 1-based line: its leading spaces and tabs.
pub fn indent_at(lines: Lines<'_>, line: usize) -> usize {
    line.checked_sub(1)
        .and_then(|index| lines.get(index))
        .map_or(0, |text| {
            text.chars()
                .take_while(|character| matches!(character, ' ' | '\t'))
                .count()
        })
}

/// Counts the allocations the thread that runs a test makes, to show a file is cut into lines
/// with a fixed number of them, however many lines it has.
#[cfg(test)]
mod counted_allocations {
    use std::alloc::{GlobalAlloc, Layout, System};
    use std::cell::Cell;

    thread_local! {
        static MADE: Cell<usize> = const { Cell::new(0) };
    }

    struct Counting;

    #[expect(
        unsafe_code,
        reason = "a test allocator that forwards to the system's and counts"
    )]
    // SAFETY: every method forwards its arguments unchanged to `System`, which upholds the
    // `GlobalAlloc` contract; counting touches only a thread-local cell and never allocates.
    unsafe impl GlobalAlloc for Counting {
        unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
            let _ = MADE.try_with(|made| made.set(made.get() + 1));
            // SAFETY: forwarded unchanged to the system allocator.
            unsafe { System.alloc(layout) }
        }

        unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
            // SAFETY: forwarded unchanged to the system allocator that made it.
            unsafe { System.dealloc(pointer, layout) }
        }

        unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
            let _ = MADE.try_with(|made| made.set(made.get() + 1));
            // SAFETY: forwarded unchanged to the system allocator that made it.
            unsafe { System.realloc(pointer, layout, size) }
        }
    }

    #[global_allocator]
    static COUNTING: Counting = Counting;

    pub(super) fn made_by(work: impl FnOnce()) -> usize {
        let before = MADE.with(Cell::get);
        work();
        MADE.with(Cell::get) - before
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_of_ten_thousand_lines_is_cut_with_a_few_allocations() {
        let text = "let a = 1;\n".repeat(10_000);
        let made = counted_allocations::made_by(|| {
            let lines = SourceLines::new(text.as_str());
            assert_eq!(lines.lines().len(), 10_000);
        });
        assert!(made <= 8, "{made} allocations");
    }

    fn cut(text: &str) -> Vec<String> {
        SourceLines::new(text)
            .lines()
            .iter()
            .map(str::to_string)
            .collect()
    }

    #[test]
    fn lines_keep_their_terminators_and_a_lone_carriage_return_ends_one() {
        assert_eq!(cut("a\r\nb\rc\nd"), ["a\r\n", "b\r", "c\n", "d"]);
        assert!(cut("").is_empty());
        assert_eq!(cut("\n\n"), ["\n", "\n"]);
        assert_eq!(cut("\r\r\n\n"), ["\r", "\r\n", "\n"]);
        assert_eq!(cut("x\r"), ["x\r"]);
        assert_eq!(decode_source(b"\xEF\xBB\xBFx"), Some("\u{feff}x"));
        assert_eq!(decode_source(b"\xFF"), None);
    }

    #[test]
    fn the_line_count_is_the_count_of_lines_a_read_quotes() {
        for text in ["", "x", "x\ny\n", "x\ny", "a\r\nb\rc\nd", "\r\r\n\n", "x\r"] {
            assert_eq!(
                line_count(text),
                SourceLines::new(text).lines().len(),
                "{text:?}"
            );
        }
        assert_eq!(line_count("x\ny\n"), 2);
        assert_eq!(line_count("a\rb\rc"), 3);
    }

    #[test]
    fn a_run_of_lines_is_the_text_between_them_and_reads_both_ways() {
        let file = SourceLines::new("one\ntwo\r\nthree\rfour");
        let lines = file.lines();
        assert_eq!(lines.len(), 4);
        let middle = lines.between(1, 3);
        assert_eq!(middle.joined(), "two\r\nthree\r");
        assert_eq!(middle.get(0), Some("two\r\n"));
        assert_eq!(middle.get(2), None);
        assert_eq!(
            middle.iter().rev().collect::<Vec<_>>(),
            ["three\r", "two\r\n"]
        );
        assert_eq!(lines.iter().nth(3), Some("four"));
        assert!(lines.between(3, 1).is_empty());
        assert!(lines.between(9, 12).is_empty());
        assert_eq!(lines.between(2, 99).joined(), "three\rfour");
        assert_eq!(lines.joined(), "one\ntwo\r\nthree\rfour");
        assert_eq!(indent_at(SourceLines::new("a\n \tb\n").lines(), 2), 2);
    }
}
