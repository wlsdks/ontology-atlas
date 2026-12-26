//! Terminal output as tokens, so that a cut falls between two of them, a question already answered
//! is not asked again, and what a program switched on is known after its bytes are gone. Each byte
//! is looked at once.

use std::collections::BTreeMap;

const ESCAPE: u8 = 0x1b;
const BELL: u8 = 0x07;
const ASK_BACK: u8 = 0x05;
const CANCEL: u8 = 0x18;
const SUBSTITUTE: u8 = 0x1a;

const END_OF_TEXT: &[u8] = b"\x1b\\";

/// Back, tab, new line and return.
const CURSOR_MOVES: std::ops::RangeInclusive<u8> = 0x08..=0x0d;

/// Empties the terminal and gives every setting its first value.
pub(crate) const RESET: &[u8] = b"\x1bc";

/// Room for the 32 numbers xterm.js takes of a sequence; of a longer one the start and the last two
/// bytes are kept.
const KEPT_OF_A_SEQUENCE: usize = 256;

/// Stands in a kept sequence for a character outside ASCII, which no sequence read here holds.
const OUTSIDE_ASCII: u8 = 0xff;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Place {
    /// Between two tokens.
    #[default]
    Between,
    Escape,
    /// After the escape that ended a text; a backslash belongs to that end.
    EscapeAfterText,
    Control,
    /// In a control sequence the terminal reads to its end and does nothing for.
    Ignored,
    /// Inside a title or a colour, up to its terminator.
    Command,
    /// Before the letter that says what a picture or a request for a setting is.
    DeviceHeader,
    Device,
    /// Inside a text for no one here.
    Unread,
}

/// UTF-8 as the terminal reads it: a byte that belongs to no character is passed over.
#[derive(Debug, Default)]
struct Characters {
    point: u32,
    still_to_come: u8,
    /// The first point a character of this length may have.
    least: u32,
}

#[derive(Debug, PartialEq, Eq)]
enum Letter {
    Unfinished,
    Nothing,
    Point(u32),
}

impl Characters {
    fn read(&mut self, byte: u8) -> Letter {
        let bits = u32::from(byte);
        if self.still_to_come > 0 && (0x80..0xc0).contains(&byte) {
            self.point = self.point << 6 | bits & 0x3f;
            self.still_to_come -= 1;
            return match self.point {
                _ if self.still_to_come > 0 => Letter::Unfinished,
                0xfeff => Letter::Nothing,
                point if point < self.least || char::from_u32(point).is_none() => Letter::Nothing,
                point => Letter::Point(point),
            };
        }
        self.still_to_come = 0;
        (self.point, self.still_to_come, self.least) = match byte {
            0x00..=0x7f => return Letter::Point(bits),
            0xc0..=0xdf => (bits & 0x1f, 1, 0x80),
            0xe0..=0xef => (bits & 0x0f, 2, 0x800),
            0xf0..=0xf7 => (bits & 0x07, 3, 0x1_0000),
            0x80..=0xbf | 0xf8..=0xff => return Letter::Nothing,
        };
        Letter::Unfinished
    }
}

/// Reads bytes one at a time and knows where a token ends. It follows the table of the terminal the
/// page draws with (`EscapeSequenceParser` of xterm.js): what the two read apart, a question among it,
/// would be answered although it was looked for here.
#[derive(Debug, Default)]
struct Tokens {
    characters: Characters,
    place: Place,
    /// The sequence so far, from its escape, without what the terminal passes over in it. Of a title or
    /// a colour, which may be long, only the parts that ask and the one now read.
    sequence: Vec<u8>,
    /// The text that an escape ended.
    text: Vec<u8>,
}

#[derive(Debug, PartialEq, Eq)]
enum Read<'a> {
    Inside,
    /// A token that asks nothing and sets nothing.
    Other,
    Sequence(&'a [u8]),
    /// This byte is an escape. It ended the text before it, and starts the next token.
    EscapeAfter(&'a [u8]),
    /// The backslash after such an escape, which ends the same text once more.
    TextEnd,
}

impl Tokens {
    fn is_between(&self) -> bool {
        self.place == Place::Between && self.characters.still_to_come == 0
    }

    fn read(&mut self, byte: u8) -> Read<'_> {
        match self.characters.read(byte) {
            Letter::Point(point) => self.follow(point),
            Letter::Nothing if self.place == Place::Between => Read::Other,
            Letter::Nothing | Letter::Unfinished => Read::Inside,
        }
    }

    fn follow(&mut self, point: u32) -> Read<'_> {
        let byte = match point {
            0x80..=0x9f => return self.start_by_one_character(point),
            _ => u8::try_from(point)
                .ok()
                .filter(u8::is_ascii)
                .unwrap_or(OUTSIDE_ASCII),
        };
        let is_control = byte < 0x20 || byte == 0x7f;
        match (self.place, byte) {
            (Place::Command | Place::DeviceHeader | Place::Device | Place::Unread, ESCAPE) => {
                self.text.clone_from(&self.sequence);
                self.start(None, Place::EscapeAfterText);
                Read::EscapeAfter(&self.text)
            }
            (_, ESCAPE) => self.start(None, Place::Escape),
            (Place::Between, _) => Read::Other,
            (_, CANCEL | SUBSTITUTE) | (Place::Command, BELL) => self.end(byte),
            (Place::Command, 0x7f) => self.go_on(byte, Place::Command),
            _ if is_control => Read::Inside,
            (_, OUTSIDE_ASCII)
                if !matches!(self.place, Place::Ignored | Place::Device | Place::Command) =>
            {
                self.leave()
            }
            (Place::EscapeAfterText, b'\\') => {
                self.place = Place::Between;
                Read::TextEnd
            }
            (Place::Escape | Place::EscapeAfterText, _) => self.escaped(byte),
            (Place::Control, 0x40..) => self.end(byte),
            (Place::Ignored, 0x40..=0x7e) => self.leave(),
            (Place::Ignored | Place::Unread | Place::Device, _) => Read::Inside,
            (Place::Control, _) if self.is_out_of_place(byte) => self.go_on(byte, Place::Ignored),
            // The terminal passes over the rest, to the end of the text.
            (Place::DeviceHeader, _) if self.is_out_of_place(byte) => {
                self.go_on(byte, Place::Device)
            }
            (Place::DeviceHeader, 0x40..) => self.go_on(byte, Place::Device),
            (Place::Command, b';') => self.next_part(),
            (Place::Control | Place::DeviceHeader | Place::Command, _) => {
                self.go_on(byte, self.place)
            }
        }
    }

    /// Whether a digit follows a middle byte, or a mark such as `?` does not come first.
    fn is_out_of_place(&self, byte: u8) -> bool {
        match byte {
            0x30..=0x3b => matches!(self.sequence.last(), Some(0x20..=0x2f)),
            0x3c..=0x3f => self.sequence.len() > 2,
            _ => false,
        }
    }

    fn next_part(&mut self) -> Read<'_> {
        let before = self.sequence.iter().rposition(|byte| *byte == b';');
        let part = before.map_or(2, |at| at + 1);
        if self.sequence.get(part..) == Some(b"?") {
            self.keep(b';');
        } else {
            self.sequence.truncate(part);
        }
        Read::Inside
    }

    fn escaped(&mut self, byte: u8) -> Read<'_> {
        match byte {
            ..0x30 => self.go_on(byte, Place::Escape),
            _ if self.sequence.len() > 1 => self.end(byte),
            b'[' => self.go_on(byte, Place::Control),
            b']' => self.go_on(byte, Place::Command),
            b'P' => self.go_on(byte, Place::DeviceHeader),
            b'X' | b'^' | b'_' => self.go_on(byte, Place::Unread),
            _ => self.end(byte),
        }
    }

    /// The characters U+0080 to U+009F: one of them says what an escape and a letter say.
    fn start_by_one_character(&mut self, point: u32) -> Read<'_> {
        match point {
            0x90 => self.start(Some(b'P'), Place::DeviceHeader),
            0x98 | 0x9e | 0x9f => self.start(Some(b'X'), Place::Unread),
            0x9b => self.start(Some(b'['), Place::Control),
            0x9d => self.start(Some(b']'), Place::Command),
            0x9c if matches!(self.place, Place::Command | Place::Device) => self.end(BELL),
            _ => self.leave(),
        }
    }

    fn start(&mut self, letter: Option<u8>, place: Place) -> Read<'_> {
        self.sequence.clear();
        self.sequence.push(ESCAPE);
        self.sequence.extend(letter);
        self.place = place;
        Read::Inside
    }

    fn go_on(&mut self, byte: u8, place: Place) -> Read<'_> {
        self.place = place;
        self.keep(byte);
        Read::Inside
    }

    fn end(&mut self, byte: u8) -> Read<'_> {
        if self.place != Place::Device {
            self.keep(byte);
        }
        self.place = Place::Between;
        Read::Sequence(&self.sequence)
    }

    fn leave(&mut self) -> Read<'_> {
        self.place = Place::Between;
        Read::Other
    }

    fn keep(&mut self, byte: u8) {
        if self.sequence.len() == KEPT_OF_A_SEQUENCE {
            self.sequence.remove(KEPT_OF_A_SEQUENCE - 2);
        }
        self.sequence.push(byte);
    }
}

/// Whether `typed` holds a key of the person's that could answer a question. A terminal types by itself
/// too: replies to what a program asked it, that it came to the front or left it, and where the mouse
/// is. A click may choose an answer. An arrow, or a page up or down, moves and answers nothing, and so
/// does a wheel.
pub(crate) fn is_of_the_person(typed: &str) -> bool {
    let mut tokens = Tokens::default();
    // An arrow may come as these two and a letter.
    let mut follows_ss3 = false;
    for byte in typed.bytes() {
        let was_ss3 = std::mem::take(&mut follows_ss3);
        let is_in_sequence = matches!(
            tokens.place,
            Place::Escape | Place::EscapeAfterText | Place::Control | Place::Ignored
        );
        match tokens.read(byte) {
            // No terminal writes Return or Control and a letter into a sequence of its own.
            Read::Inside if is_in_sequence && byte < 0x20 && byte != ESCAPE => return true,
            Read::Inside | Read::EscapeAfter(_) | Read::TextEnd => {}
            Read::Other if was_ss3 && matches!(byte, b'A'..=b'D' | b'F' | b'H') => {}
            Read::Other => return true,
            Read::Sequence(b"\x1bO") => follows_ss3 = true,
            Read::Sequence(sequence) => {
                if is_a_key(sequence) {
                    return true;
                }
            }
        }
    }
    // The Escape key alone.
    tokens.place == Place::Escape
}

/// Whether `typed` is an arrow or a key that moves like one, which may bring earlier words back into an
/// input line.
pub(crate) fn is_a_move(typed: &str) -> bool {
    let keys = ["\x1b[", "\x1bO"].into_iter();
    let mut rest = keys.filter_map(|start| typed.strip_prefix(start));
    rest.next().is_some_and(|rest| {
        rest.ends_with(['A', 'B', 'C', 'D', 'F', 'H', '~']) && !rest.starts_with(['<', '?', '>'])
    })
}

fn is_a_key(sequence: &[u8]) -> bool {
    let [ESCAPE, kind, rest @ ..] = sequence else {
        return true;
    };
    match (kind, rest) {
        (b'[', [b'<', button @ ..]) => is_a_click(button),
        // What the terminal was asked of itself, that it came to the front or left it; an arrow,
        // the start or end of a line, a page.
        (b'[', _) => !matches!(
            rest,
            [b'?' | b'>', ..]
                | [.., b'$', b'y']
                | [.., b'R' | b'c' | b'n' | b't' | b'A'..=b'D' | b'F' | b'H']
                | [b'I' | b'O']
                | [b'5' | b'6', .., b'~']
        ),
        // A title, a colour or a name the terminal was asked for.
        (b']' | b'P' | b'X' | b'^' | b'_', _) => false,
        _ => true,
    }
}

/// Whether a report of the mouse, from its number on, is of a button and not of a move or a wheel.
fn is_a_click(report: &[u8]) -> bool {
    const MOVES: u16 = 32;
    const WHEEL: u16 = 64;
    let button = report.split(|byte| *byte == b';').next();
    // One that cannot be read may be a click.
    let button = button.and_then(number).unwrap_or(0);
    button & (MOVES | WHEEL) == 0
}

/// The front of an output that is no longer held: whether the cut stands between two tokens, and
/// what the programs had switched by then.
#[derive(Debug, Default)]
pub(crate) struct Gone {
    tokens: Tokens,
    settings: Settings,
}

impl Gone {
    pub(crate) fn is_between_tokens(&self) -> bool {
        self.tokens.is_between()
    }

    pub(crate) fn pass(&mut self, byte: u8) {
        if let Read::Sequence(sequence) = self.tokens.read(byte) {
            self.settings.follow(sequence);
        }
    }

    /// What brings an emptied terminal to the settings that hold at the cut.
    pub(crate) fn settings(&self) -> Vec<u8> {
        self.settings.told()
    }
}

/// What a program sets once, as it starts, and counts on from then: the second screen, the cursor's
/// look, the mouse, that a paste is marked as one, and how keys are told.
#[derive(Debug, Default)]
struct Settings {
    modes: BTreeMap<u16, bool>,
    is_keypad_for_programs: Option<bool>,
    /// The key reports asked for and not given back, the last one in force.
    key_reports: Vec<Vec<u8>>,
    other_keys: Option<Vec<u8>>,
}

impl Settings {
    /// No program sets as many; a bound for output that is no program's.
    const MOST: usize = 128;

    fn follow(&mut self, sequence: &[u8]) {
        match sequence {
            [ESCAPE, b'c'] => *self = Self::default(),
            [ESCAPE, b'='] => self.is_keypad_for_programs = Some(true),
            [ESCAPE, b'>'] => self.is_keypad_for_programs = Some(false),
            [ESCAPE, b'[', b'?', modes @ .., last @ (b'h' | b'l')] => {
                for mode in modes.split(|byte| *byte == b';').filter_map(number) {
                    if self.modes.len() < Self::MOST || self.modes.contains_key(&mode) {
                        self.modes.insert(mode, *last == b'h');
                    }
                }
            }
            [ESCAPE, b'[', b'>', .., b'u'] => {
                if self.key_reports.len() < Self::MOST {
                    self.key_reports.push(sequence.to_vec());
                }
            }
            [ESCAPE, b'[', b'<', count @ .., b'u'] => {
                let given_back = usize::from(number(count).unwrap_or(1));
                let left = self.key_reports.len().saturating_sub(given_back);
                self.key_reports.truncate(left);
            }
            [ESCAPE, b'[', b'>', b'4', .., b'm'] => self.other_keys = Some(sequence.to_vec()),
            _ => {}
        }
    }

    fn told(&self) -> Vec<u8> {
        let mut told = Vec::new();
        for (mode, is_on) in &self.modes {
            let last = if *is_on { 'h' } else { 'l' };
            told.extend_from_slice(format!("\x1b[?{mode}{last}").as_bytes());
        }
        if let Some(for_programs) = self.is_keypad_for_programs {
            told.extend_from_slice(if for_programs { b"\x1b=" } else { b"\x1b>" });
        }
        told.extend(self.key_reports.iter().flatten());
        told.extend(self.other_keys.iter().flatten());
        told
    }
}

fn number(digits: &[u8]) -> Option<u16> {
    std::str::from_utf8(digits).ok()?.parse().ok()
}

/// `output` without the questions in it that a terminal answers as if they were typed: drawn a
/// second time, each would type its answer into whatever runs by then. A sequence that a question broke
/// off goes with it: left there, it could make a new question of what follows.
pub(crate) fn without_questions(output: impl Iterator<Item = u8>) -> Vec<u8> {
    let mut kept = Vec::with_capacity(output.size_hint().0);
    let mut tokens = Tokens::default();
    let mut token_start = 0;
    // A text stands before the token, and the token's escape is all that ends it.
    let mut is_text_open = false;
    let mut is_text_gone = false;
    for byte in output {
        kept.push(byte);
        match tokens.read(byte) {
            Read::Inside => continue,
            Read::EscapeAfter(text) => {
                let end = kept.len() - 1;
                is_text_gone = is_question(text);
                if is_text_gone {
                    kept.drain(token_start..end);
                } else {
                    token_start = end;
                    is_text_open = true;
                }
                continue;
            }
            Read::Other if byte == ASK_BACK => kept.truncate(token_start),
            Read::TextEnd if is_text_gone && !is_text_open => kept.truncate(token_start),
            Read::Sequence(sequence) if is_question(sequence) => {
                let is_text = matches!(sequence, [_, b']' | b'P', ..]);
                let gone = kept.split_off(token_start);
                if is_text_open {
                    kept.extend_from_slice(END_OF_TEXT);
                }
                // The terminal moves its cursor for these inside a sequence too.
                kept.extend(
                    gone.iter()
                        .filter(|byte| !is_text && CURSOR_MOVES.contains(byte)),
                );
            }
            Read::Other | Read::TextEnd | Read::Sequence(_) => {}
        }
        (is_text_open, is_text_gone) = (false, false);
        token_start = kept.len();
    }
    kept
}

fn is_question(sequence: &[u8]) -> bool {
    match sequence {
        [ESCAPE, b'Z']
        | [ESCAPE, b'[', .., b'c']
        | [ESCAPE, b'[', .., b'$', b'p']
        | [ESCAPE, b'[', b'?', b'u']
        | [ESCAPE, b'[', b'>', .., b'q'] => true,
        [ESCAPE, b'P', request @ ..] => {
            let mut header = request.split_inclusive(|byte| (0x40..0x7f).contains(byte));
            header
                .next()
                .is_some_and(|header| header.ends_with(b"$q") || header.ends_with(b"+q"))
        }
        [ESCAPE, b'[', marked @ .., b'n'] => !marked.starts_with(b">"),
        [ESCAPE, b'[', digits @ .., b't'] => {
            let asked = digits.split(|byte| *byte == b';').next().and_then(number);
            asked.is_some_and(|asked| (11..=21).contains(&asked))
        }
        [ESCAPE, b'[', digits @ .., b'x'] => digits.iter().all(u8::is_ascii_digit),
        [ESCAPE, b']', text @ ..] => {
            let text = text.split(|byte| [BELL, ESCAPE].contains(byte)).next();
            text.is_some_and(|text| text.split(|byte| *byte == b';').any(|part| part == b"?"))
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn kept(output: &str) -> String {
        String::from_utf8(without_questions(output.bytes())).unwrap()
    }

    fn after(output: &str) -> Gone {
        let mut gone = Gone::default();
        output.bytes().for_each(|byte| gone.pass(byte));
        gone
    }

    #[test]
    fn a_cut_stands_only_between_characters_and_sequences() {
        let whole =
            "a한\u{1f600}\x1b[38;5;1mred\x1b]0;제목\x07\x1b]8;;http://x\x1b\\\x1bP1$r\x1b\\\x1b(B.";
        let ends: Vec<usize> = {
            let mut gone = Gone::default();
            let cuts = whole.bytes().enumerate().filter_map(|(at, byte)| {
                gone.pass(byte);
                gone.is_between_tokens().then_some(at + 1)
            });
            cuts.collect()
        };
        let tokens = [
            "a",
            "한",
            "\u{1f600}",
            "\x1b[38;5;1m",
            "r",
            "e",
            "d",
            "\x1b]0;제목\x07",
            "\x1b]8;;http://x\x1b\\",
            "\x1bP1$r\x1b\\",
            "\x1b(B",
            ".",
        ];
        let mut at = 0;
        let expected: Vec<usize> = tokens
            .iter()
            .map(|token| {
                at += token.len();
                at
            })
            .collect();
        assert_eq!(ends, expected);
    }

    #[test]
    fn broken_output_finds_its_way_back_to_whole_tokens() {
        for broken in [
            "\u{fffd}",
            "\x1b[12\x1b[m",
            "\x1b]0;never\x1b[1m",
            "\x1b[3\x18",
            "\x1bPq\x1a",
        ] {
            assert!(after(broken).is_between_tokens(), "{broken:?}");
        }
        let mut gone = Gone::default();
        for byte in [0xe2, 0x82, b'a', 0xff, 0x80] {
            gone.pass(byte);
        }
        assert!(gone.is_between_tokens());
        assert!(!after("\x1b]0;a title").is_between_tokens());
        assert!(!after("\x1bP1$2한 rest").is_between_tokens());
    }

    #[test]
    fn what_a_program_switched_on_is_told_after_its_bytes_are_gone() {
        let told = |output: &str| String::from_utf8(after(output).settings()).unwrap();
        assert_eq!(
            told("\x1b[?2004h\x1b[?1049h\x1b[?25l\x1b[?1000;1006h\x1b[>1u\x1b[>4;2m\x1b="),
            "\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?1049h\x1b[?2004h\x1b=\x1b[>1u\x1b[>4;2m"
        );
        assert_eq!(told("\x1b[?1049h\x1b[?1049l"), "\x1b[?1049l");
        assert_eq!(told("\x1b[>1u\x1b[>3u\x1b[<u"), "\x1b[>1u");
        assert_eq!(told("\x1b[?2004h\x1bc"), "");
        assert_eq!(told("plain \x1b[1mbold"), "");
    }

    #[test]
    fn a_question_is_left_out_and_the_rest_stays_byte_for_byte() {
        let questions = [
            "\x1b[c",
            "\x1b[0c",
            "\x1b[>c",
            "\x1b[=0c",
            "\x1b[6n",
            "\x1b[5n",
            "\x1b[?996n",
            "\x1b[?2026$p",
            "\x1b[?u",
            "\x1b[>0q",
            "\x1b[14t",
            "\x1b[18t",
            "\x1b[x",
            "\x1bZ",
            "\x05",
            "\x1b]11;?\x07",
            "\x1b]10;?\x1b\\",
            "\x1b]4;1;?\x07",
            "\x1b]52;c;?\x07",
            "\x1bP$qm\x1b\\",
            "\x1bP+q544e\x1b\\",
        ];
        for question in questions {
            assert_eq!(kept(&format!("앞{question}뒤")), "앞뒤", "{question:?}");
        }
        let drawn = "\x1b[1;31m한글\x1b[0m\x1b]0;what?\x07\x1b]8;;http://x/?q=1\x1b\\link\x1b]8;;\x1b\\\x1b[8;24;80t\x1b[>4;1m\x1b[>4n\x1b[?25h\x1b[2 q\r\n";
        assert_eq!(kept(drawn), drawn);
        assert_eq!(kept("한\x1b[6\x1b[6nn"), "한n");
        assert_eq!(kept("\x1b]0;half\x1b[6nn"), "\x1b]0;half\x1b\\n");
        assert_eq!(kept("a\x1b[1\r\n\x1b[6n$ ls"), "a\r\n$ ls");
        assert_eq!(kept("a\x1b[1한글\x1b[6nb"), "a\x1b[1한글b");
        assert_eq!(kept("cut in \x1b[6"), "cut in \x1b[6");
    }

    /// Each was answered by xterm.js 6.0.0, whose reading of them these follow.
    #[test]
    fn a_question_written_in_an_unusual_way_is_left_out_too() {
        let zeros = format!("\x1b[{}6n", "0".repeat(300));
        let colours: String = (0..40).map(|at| format!("{at};#112233;")).collect();
        let long_colours = format!("\x1b]4;{colours}8;?\x07");
        let long_colours_and_more = format!("\x1b]4;8;?;{colours}9;#112233\u{9c}");
        let long_request = format!("\x1bP{}$qm\u{9c}", "0".repeat(300));
        for (question, left) in [
            ("\x1b]11;?\x1b[1m", "\x1b[1m"),
            ("\x1bP$qm\x1b[0m", "\x1b[0m"),
            ("\x1b\0[6n", ""),
            ("\x1b\x7f[6n", ""),
            ("\x1b\x07[c", ""),
            ("\x1b[?2026$\x07p", ""),
            ("\x1b]11;\0?\x07", ""),
            ("\x1bP\x07$qm\x1b\\", ""),
            ("\x1bP0$qm\x1b\\", ""),
            (zeros.as_str(), ""),
            (long_colours.as_str(), ""),
            (long_colours_and_more.as_str(), ""),
            (long_request.as_str(), ""),
            ("\u{9b}6n", ""),
            ("\u{9d}11;?\x07", ""),
            ("\u{90}$qm\x1b\\", ""),
            ("\x1b[>\u{9b}6n", ""),
            ("\x1b]11;?\u{9c}", ""),
            ("\x1b\u{feff}[6n", ""),
        ] {
            assert_eq!(
                kept(&format!("a{question}b")),
                format!("a{left}b"),
                "{question:?}"
            );
        }
        assert_eq!(without_questions(b"\x1b\xff[6n".iter().copied()), b"");
    }

    #[test]
    fn what_a_terminal_types_by_itself_is_no_key_of_the_person() {
        let by_itself = [
            "",
            "\x1b[I",
            "\x1b[O",
            "\x1b[<35;10;5M",
            "\x1b[<64;10;5m",
            "\x1b[?1;2c",
            "\x1b[>0;276;0c",
            "\x1b[12;40R",
            "\x1b[?2026;2$y",
            "\x1b[0n",
            "\x1b[?1u",
            "\x1b[8;24;80t",
            "\x1b]11;rgb:1e1e/1e1e/1e1e\x07",
            "\x1b]10;rgb:ff/ff/ff\x1b\\",
            "\x1bP1$r0m\x1b\\",
            "\x1b[A",
            "\x1b[B",
            "\x1bOA\x1bOB",
            "\x1b[1;5C",
            "\x1b[5~",
            "\x1b[6~",
            "\x1b[I\x1b[?1;2c",
        ];
        for typed in by_itself {
            assert!(!is_of_the_person(typed), "{typed:?}");
        }
        let keys = [
            "1",
            "\r",
            "\n",
            "\x1b",
            "\x03",
            "\t",
            "\x1a",
            "한",
            "\x1b[Z",
            "\x1b[200~yes\x1b[201~",
            "\x1b[13u",
            "\x1b[27;2;13~",
            "\x1b\r",
            "\x1b\x03O",
            "\x1b[\rA",
            "\x1b[3~",
            "\x1b[I1",
            "\x1bOA1",
            "\x1bOM",
            "\x1b[<0;8;20M",
            "\x1b[<0;8;20m",
            "\x1b[<16;8;20M",
            "\x1b[<35;8;20M\x1b[<0;8;20M",
        ];
        for typed in keys {
            assert!(is_of_the_person(typed), "{typed:?}");
        }
    }

    /// Parts of sequences, whole ones and text, so that what is broken off and what follows meet.
    fn output() -> impl Strategy<Value = String> {
        const PIECES: [&str; 40] = [
            "\x1b",
            "\x1b[",
            "\x1b]",
            "\x1bP",
            "\x1b\\",
            "\x07",
            "\x18",
            "\x05",
            "[",
            "]",
            "?",
            ">",
            "<",
            "=",
            ";",
            "$",
            "+",
            "0",
            "6",
            "14",
            "1049",
            "2004",
            "11",
            "52;c",
            "n",
            "c",
            "h",
            "l",
            "u",
            "m",
            "t",
            "x",
            "p",
            "q",
            "Z",
            "한",
            "\x1b[6n",
            "\x1b[?1049h",
            "\x1b[>1u",
            "\x1b[<u",
        ];
        proptest::collection::vec(proptest::sample::select(&PIECES[..]), 0..14)
            .prop_map(|pieces| pieces.concat())
    }

    proptest! {
        #![proptest_config(ProptestConfig { cases: 4000, failure_persistence: None, ..ProptestConfig::default() })]

        #[test]
        fn taking_the_questions_out_makes_no_new_one(output in output()) {
            let once = kept(&output);
            prop_assert_eq!(kept(&once), once, "of {:?}", output);
        }

        #[test]
        fn a_terminal_told_the_settings_has_them(output in output()) {
            let told = String::from_utf8(after(&output).settings()).unwrap();
            let again = after(&told);
            prop_assert!(again.is_between_tokens(), "{told:?}");
            prop_assert_eq!(String::from_utf8(again.settings()).unwrap(), told, "of {:?}", output);
        }
    }
}
