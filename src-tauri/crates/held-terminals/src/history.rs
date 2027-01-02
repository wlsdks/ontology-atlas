use std::collections::VecDeque;

use crate::control_sequences::{Gone, RESET, without_questions};

/// How much of a terminal's output is held to draw it again.
pub const HELD: usize = 1024 * 1024;

/// The newest output of one terminal, by its place in all that the terminal ever drew.
#[derive(Default)]
pub struct History {
    held: VecDeque<u8>,
    /// The place of the first byte held.
    start: u64,
    gone: Gone,
    /// Up to here some page drew the output, and answered its questions.
    seen: u64,
}

impl History {
    pub fn end(&self) -> u64 {
        self.start + self.held.len() as u64
    }

    pub fn holds_from(&self, place: u64) -> bool {
        place >= self.start
    }

    /// `bytes` are at most what is held at all. The oldest bytes go first, up to where no character
    /// and no control sequence is cut.
    pub fn add(&mut self, bytes: &[u8]) {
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
    pub fn was_drawn_to(&mut self, place: u64) {
        self.seen = self.seen.max(place);
    }

    /// The output from `place`, at most `most` bytes.
    pub fn from(&self, place: u64, most: usize) -> Vec<u8> {
        let from = self.index(place);
        let to = self.held.len().min(from.saturating_add(most));
        self.held.range(from..to).copied().collect()
    }

    /// All that is held, for a page that starts from nothing or from a terminal left behind.
    /// Ends with what no page drew yet, byte for byte.
    pub fn replay(&self) -> Vec<u8> {
        let seen = self.index(self.seen);
        let mut replay = RESET.to_vec();
        replay.extend(self.gone.settings());
        replay.extend(without_questions(self.held.range(..seen).copied()));
        replay.extend(self.held.range(seen..));
        replay
    }

    /// What another program needs to hold the same. The bytes go through it anew, so a cut inside a token stays
    /// one.
    pub fn parts(&self) -> Parts {
        Parts {
            settings: self.gone.settings(),
            held: self.held.iter().copied().collect(),
            seen: self.index(self.seen),
        }
    }

    /// From what [`Self::parts`] told. `held` begins between two tokens, as it always does here.
    pub fn of(settings: &[u8], held: &[u8], seen: usize) -> Self {
        let mut history = Self::default();
        for byte in settings {
            history.gone.pass(*byte);
        }
        history.add(
            held.get(held.len().saturating_sub(HELD)..)
                .unwrap_or_default(),
        );
        history.seen = history.start + seen.min(history.held.len()) as u64;
        history
    }

    pub fn index(&self, place: u64) -> usize {
        let from_start = place.saturating_sub(self.start);
        usize::try_from(from_start).map_or(self.held.len(), |index| index.min(self.held.len()))
    }
}

pub struct Parts {
    /// Brings an emptied terminal to what holds before the first byte held.
    pub settings: Vec<u8>,
    pub held: Vec<u8>,
    /// So many of them some page drew.
    pub seen: usize,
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

    #[test]
    fn another_program_that_is_told_the_parts_draws_the_same() {
        let mut history = History::default();
        history.add(b"\x1b[?1049h\x1b[?2004h");
        for _ in 0..2 {
            history.add("줄\r\n".repeat(150_000).as_bytes());
        }
        history.was_drawn_to(history.end());
        history.add(b"a\x1b[6nb");
        let parts = history.parts();
        let again = History::of(&parts.settings, &parts.held, parts.seen);
        assert!(history.start > 0, "its first bytes are gone");
        assert_eq!(again.replay(), history.replay());
    }
}
