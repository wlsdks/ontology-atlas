use std::collections::VecDeque;

use crate::control_sequences::{Gone, RESET, without_questions};

/// How much of a terminal's output is held to draw it again.
pub(crate) const HELD: usize = 1024 * 1024;

/// The newest output of one terminal, by its place in all that the terminal ever drew.
#[derive(Default)]
pub(crate) struct History {
    held: VecDeque<u8>,
    /// The place of the first byte held.
    start: u64,
    gone: Gone,
    /// Up to here some page drew the output, and answered its questions.
    seen: u64,
}

impl History {
    pub(crate) fn end(&self) -> u64 {
        self.start + self.held.len() as u64
    }

    pub(crate) fn holds_from(&self, place: u64) -> bool {
        place >= self.start
    }

    /// `bytes` are at most what is held at all. The oldest bytes go first, up to where no character
    /// and no control sequence is cut.
    pub(crate) fn add(&mut self, bytes: &[u8]) {
        let over = (self.held.len() + bytes.len()).saturating_sub(HELD);
        self.let_go(over);
        let needed = self.held.len() + bytes.len();
        if needed > self.held.capacity() {
            let room = needed.next_power_of_two().min(HELD);
            self.held.reserve_exact(room.max(needed) - self.held.len());
        }
        self.held.extend(bytes);
        let broken_off = self.held.iter().take_while(|byte| {
            let inside = !self.gone.is_between_tokens();
            if inside {
                self.gone.pass(**byte);
            }
            inside
        });
        let broken_off = broken_off.count();
        self.held.drain(..broken_off);
        self.start += broken_off as u64;
    }

    fn let_go(&mut self, count: usize) {
        let gone = self.held.drain(..count);
        self.start += gone.len() as u64;
        gone.for_each(|byte| self.gone.pass(byte));
    }

    /// A page drew the output up to `place`.
    pub(crate) fn was_drawn_to(&mut self, place: u64) {
        self.seen = self.seen.max(place);
    }

    /// The output from `place`, at most `most` bytes.
    pub(crate) fn from(&self, place: u64, most: usize) -> Vec<u8> {
        let from = self.index(place);
        let to = self.held.len().min(from.saturating_add(most));
        self.held.range(from..to).copied().collect()
    }

    /// All that is held, for a page that starts from nothing or from a terminal left behind.
    /// Ends with what no page drew yet, byte for byte.
    pub(crate) fn replay(&self) -> Vec<u8> {
        let seen = self.index(self.seen);
        let mut replay = RESET.to_vec();
        replay.extend(self.gone.settings());
        replay.extend(without_questions(self.held.range(..seen).copied()));
        replay.extend(self.held.range(seen..));
        replay
    }

    fn index(&self, place: u64) -> usize {
        let from_start = place.saturating_sub(self.start);
        usize::try_from(from_start).map_or(self.held.len(), |index| index.min(self.held.len()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_megabyte_is_held_and_starts_with_a_whole_token() {
        let line = "\x1b[38;5;42m한글 줄\x1b[0m\r\n";
        for shift in 0..line.len() {
            let mut history = History::default();
            history.add(&vec![b'.'; shift]);
            while history.start == 0 {
                history.add(line.repeat(500).as_bytes());
            }
            let held: Vec<u8> = history.held.iter().copied().collect();
            assert!(held.len() <= HELD && held.len() > HELD - line.len());
            let text = std::str::from_utf8(&held).expect("no character is cut");
            let whole_starts = [
                "\x1b[38;5;42m",
                "한",
                "글",
                " ",
                "줄",
                "\x1b[0m",
                "\r",
                "\n",
            ];
            assert!(whole_starts.iter().any(|token| text.starts_with(token)));
            assert!(!text.starts_with('[') && !text.starts_with("8;"));
            assert!(text.ends_with(line));
            assert!(history.held.capacity() <= HELD);
        }
    }

    #[test]
    fn a_picture_that_loses_its_start_goes_whole() {
        let mut history = History::default();
        history.add(b"\x1bPq");
        for _ in 0..20 {
            history.add(&vec![b'~'; 64 * 1024]);
        }
        assert!(
            history.held.is_empty(),
            "the rest of it would be drawn as text"
        );
        history.add(b"~~\x1b\\text");
        assert_eq!(history.held, b"text");
        assert_eq!(history.end(), 3 + 20 * 64 * 1024 + 8);
    }

    #[test]
    fn a_question_is_asked_of_the_first_page_and_of_no_later_one() {
        let mut history = History::default();
        history.add(b"a\x1b[6nb");
        assert_eq!(history.replay(), b"\x1bca\x1b[6nb");
        history.was_drawn_to(history.end());
        history.add(b"c\x1b[6nd");
        assert_eq!(history.replay(), b"\x1bcabc\x1b[6nd");
        history.was_drawn_to(history.end());
        assert_eq!(history.replay(), b"\x1bcabcd");
    }
}
