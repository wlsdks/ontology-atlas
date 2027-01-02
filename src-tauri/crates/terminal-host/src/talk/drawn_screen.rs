//! The screen of a terminal, read from what is held of its output. A program may draw anything, so the
//! reading of it can neither fault whoever reads nor take longer than it is given: what was not read to its
//! end is told as unknown.

use std::num::NonZeroU16;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::{Duration, Instant};

use agent_talk::FirstQuestion;
use agent_talk::program::{Escape, InputLine, Look, TalkProgram};
use vt100::Parser;

use super::drawn_line::{first_question, input_line};
use crate::Size;
use held_terminals::history::History;

/// To read all that is held, while nobody waits for a lock.
pub(super) const READ_WITHIN: Duration = Duration::from_millis(100);
/// To read what was drawn since, while the person's keys wait.
pub(super) const CAUGHT_UP_WITHIN: Duration = Duration::from_millis(10);

/// The clock is looked at after each piece. The strainer and the size of the screen bound what one costs.
const PIECE: usize = 16;
/// Of a screen on either side, and with it of what one sequence can be told to repeat.
const LONGEST_SIDE: u16 = 999;
const MOST_CELLS: u32 = 200_000;

pub(super) type Clock = fn() -> Instant;

/// Of a screen so wide that is read.
pub(super) fn most_rows(cols: u16) -> u16 {
    let rows = MOST_CELLS / u32::from(cols.max(1));
    u16::try_from(rows).map_or(LONGEST_SIDE, |rows| rows.min(LONGEST_SIDE))
}

pub(crate) struct Drawn {
    /// None once it faulted, or for a screen too large to be read.
    /// `None` in a plain shell, where nobody knows an input line.
    program: Option<&'static dyn TalkProgram>,
    parser: Option<Parser>,
    strainer: Strainer,
    unread: Vec<u8>,
    /// How much of `unread` was read.
    read: usize,
    /// The place in the output that `unread` ends at.
    up_to: u64,
    size: Size,
    clock: Clock,
}

impl Drawn {
    /// Copies what is held, and reads nothing of it.
    pub(super) fn by(
        clock: Clock,
        program: Option<&'static dyn TalkProgram>,
        history: &History,
        size: Size,
    ) -> Self {
        let at_least_one = |cells: u16| NonZeroU16::new(cells).unwrap_or(NonZeroU16::MIN);
        let (rows, cols) = (at_least_one(size.rows), at_least_one(size.cols));
        let is_read = cols.get() <= LONGEST_SIDE && rows.get() <= most_rows(cols.get());
        Self {
            program,
            parser: is_read.then(|| Parser::new(rows, cols, 0)),
            strainer: Strainer::default(),
            unread: history.replay(),
            read: 0,
            up_to: history.end(),
            size,
            clock,
        }
    }

    /// Copies what was drawn since.
    pub(crate) fn take(&mut self, history: &History, size: Size) {
        if size != self.size || !history.holds_from(self.up_to) {
            *self = Self::by(self.clock, self.program, history, size);
        } else if self.up_to < history.end() {
            self.unread.drain(..self.read);
            self.read = 0;
            self.unread.extend(history.from(self.up_to, usize::MAX));
            self.up_to = history.end();
        }
    }

    /// Reads on, for `limit` at most.
    pub(crate) fn read(&mut self, limit: Duration) {
        let Some(mut parser) = self.parser.take() else {
            return;
        };
        let whole = catch_unwind(AssertUnwindSafe(|| {
            let until = (self.clock)() + limit;
            while let Some(rest) = self.unread.get(self.read..).filter(|rest| !rest.is_empty()) {
                if (self.clock)() >= until {
                    break;
                }
                let piece = rest.get(..PIECE).unwrap_or(rest);
                self.read += piece.len();
                parser.process(&self.strainer.strain(piece));
            }
            parser
        }));
        self.parser = whole.ok();
    }

    fn whole(&self) -> Option<&Parser> {
        let is_whole = self.read == self.unread.len();
        self.parser.as_ref().filter(|_| is_whole)
    }

    /// Whether the program told the terminal to mark what is pasted, so that no letter of it is a key.
    pub(crate) fn takes_pastes(&self) -> bool {
        self.whole()
            .is_some_and(|parser| parser.screen().bracketed_paste())
    }

    pub(crate) fn look(&self) -> Look {
        self.input_line().map_or(Look::NotFound, |line| line.look)
    }

    /// The rows that hold something, from the first to the last. Empty where not all that was drawn is read.
    #[cfg(unix)]
    pub(crate) fn rows(&self) -> Vec<String> {
        let Some(screen) = self.whole().map(Parser::screen) else {
            return Vec::new();
        };
        let rows = screen.rows(0, screen.size().1.into());
        let rows: Vec<String> = rows.map(|row| row.trim_end().to_owned()).collect();
        let holds = |row: &String| !row.is_empty();
        let first = rows.iter().position(holds).unwrap_or_default();
        let after = rows.iter().rposition(holds).map_or(0, |last| last + 1);
        rows.get(first..after).unwrap_or_default().to_vec()
    }

    /// Whether all that was drawn is read and shows no input line. What is not read yet says nothing of one.
    pub(super) fn lacks_the_line(&self) -> bool {
        self.whole().is_some() && !self.look().is_the_line()
    }

    /// What stands there in the place of an input line, where that is a question.
    pub(crate) fn first_question(&self) -> Option<FirstQuestion> {
        if self.look() != Look::Menu {
            return None;
        }
        let (screen, program) = (self.whole()?.screen(), self.program?);
        catch_unwind(AssertUnwindSafe(|| first_question(program, screen))).ok()
    }

    /// How many rows below the input line look like a list to choose from.
    pub(super) fn listed(&self) -> Option<usize> {
        self.input_line().map(|line| line.listed)
    }

    pub(super) fn escape(&self) -> Escape {
        let line = self.input_line();
        line.map_or(Escape::NotKnown, |line| line.escape)
    }

    /// `None` for what was not read to its end, or cannot be.
    fn input_line(&self) -> Option<InputLine> {
        let screen = self.whole()?.screen();
        let program = self.program?;
        catch_unwind(AssertUnwindSafe(|| input_line(program, screen))).ok()
    }
}

const ESCAPE: u8 = 0x1b;
/// The mark that has a letter drawn as a picture. The screen loses its place at it, and whoever compares
/// words passes it over.
const DRAWN_AS_A_PICTURE: [u8; 3] = [0xef, 0xb8, 0x8f];
/// The sequences of a screen are shorter. A longer one is left out.
const LONGEST_SEQUENCE: usize = 128;

/// Takes out of the output what would cost a reader more than it says.
#[derive(Default)]
struct Strainer {
    /// The bytes of a letter or of a sequence whose end did not come yet.
    begun: Vec<u8>,
    is_too_long: bool,
}

impl Strainer {
    fn strain(&mut self, bytes: &[u8]) -> Vec<u8> {
        let mut strained = Vec::with_capacity(bytes.len());
        for byte in bytes {
            self.take(*byte, &mut strained);
        }
        strained
    }

    fn take(&mut self, byte: u8, strained: &mut Vec<u8>) {
        match self.begun.as_slice() {
            [ESCAPE, b'[', ..] => return self.take_of_a_sequence(byte, strained),
            [ESCAPE] if byte == b'[' => return self.begun.push(byte),
            [0xef] if byte == DRAWN_AS_A_PICTURE[1] => return self.begun.push(byte),
            [0xef, _] if byte == DRAWN_AS_A_PICTURE[2] => return self.begun.clear(),
            _ => strained.append(&mut self.begun),
        }
        if byte == ESCAPE || byte == DRAWN_AS_A_PICTURE[0] {
            self.begun.push(byte);
        } else {
            strained.push(byte);
        }
    }

    fn take_of_a_sequence(&mut self, byte: u8, strained: &mut Vec<u8>) {
        match byte {
            // Another begins, or this one is called off.
            ESCAPE | 0x18 | 0x1a => {
                self.end_a_sequence();
                self.take(byte, strained);
            }
            // The terminal does these at once, wherever they stand.
            0x00..0x20 => strained.push(byte),
            0x40..=0x7e => {
                self.begun.push(byte);
                if !self.is_too_long {
                    strained.extend(within_the_screen(&self.begun));
                }
                self.end_a_sequence();
            }
            _ if self.begun.len() == LONGEST_SEQUENCE => self.is_too_long = true,
            _ => self.begun.push(byte),
        }
    }

    fn end_a_sequence(&mut self) {
        self.begun.clear();
        self.is_too_long = false;
    }
}

/// `sequence` with no number above [`LONGEST_SIDE`], past which nothing moves or is repeated any further. The
/// number of a setting is a name and stays.
fn within_the_screen(sequence: &[u8]) -> Vec<u8> {
    let names_a_setting = matches!(sequence.last(), Some(b'h' | b'l'))
        || sequence.iter().any(|byte| matches!(byte, b'<'..=b'?'));
    if names_a_setting {
        return sequence.to_vec();
    }
    let parts = sequence.chunk_by(|one, next| one.is_ascii_digit() == next.is_ascii_digit());
    let parts = parts.map(|part| {
        let digits = part.iter().position(|digit| *digit != b'0');
        let is_too_large = part.iter().all(u8::is_ascii_digit)
            && digits.is_some_and(|from| part.len() - from > LONGEST_SIDE.to_string().len());
        if is_too_large {
            LONGEST_SIDE.to_string().into_bytes()
        } else {
            part.to_vec()
        }
    });
    parts.flatten().collect()
}

#[cfg(test)]
#[path = "drawn_screen_tests.rs"]
mod tests;
