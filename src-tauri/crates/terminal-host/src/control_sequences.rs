//! Terminal output as tokens, so that a cut falls between two of them, a question already answered
//! is not asked again, and what a program switched on is known after its bytes are gone. Each byte
//! is looked at once.

use std::collections::BTreeMap;

const ESCAPE: u8 = 0x1b;
const BELL: u8 = 0x07;
const ASK_BACK: u8 = 0x05;
const CANCEL: u8 = 0x18;
const SUBSTITUTE: u8 = 0x1a;

/// Empties the terminal and gives every setting its first value.
pub(crate) const RESET: &[u8] = b"\x1bc";

/// No sequence that is read here is longer; of a longer one, such as a picture, only the start is kept.
const KEPT_OF_A_SEQUENCE: usize = 64;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Place {
    /// Between two tokens.
    #[default]
    Between,
    /// This many bytes of a character are still to come.
    Character(u8),
    Escape,
    Control,
    /// Inside a title, a colour or a picture, up to its terminator.
    Text,
    /// After the escape that ends such a text, or starts the next sequence.
    TextEscape,
}

/// Reads bytes one at a time and knows where a token ends.
#[derive(Debug, Default)]
struct Tokens {
    place: Place,
    /// The sequence so far, from its escape.
    sequence: Vec<u8>,
}

#[derive(Debug, PartialEq, Eq)]
enum Read<'a> {
    Inside,
    Character,
    Sequence(&'a [u8]),
}

impl Tokens {
    fn is_between(&self) -> bool {
        self.place == Place::Between
    }

    fn read(&mut self, byte: u8) -> Read<'_> {
        match self.place {
            Place::Character(left) if (0x80..0xc0).contains(&byte) => {
                self.place = match left {
                    1 => Place::Between,
                    left => Place::Character(left - 1),
                };
                if self.is_between() {
                    Read::Character
                } else {
                    Read::Inside
                }
            }
            Place::Between | Place::Character(_) => self.start(byte),
            _ if byte == CANCEL || byte == SUBSTITUTE => self.end(byte),
            Place::Text => match byte {
                BELL => self.end(byte),
                ESCAPE => self.go_on(byte, Place::TextEscape),
                _ => self.go_on(byte, Place::Text),
            },
            Place::TextEscape if byte != b'\\' => {
                self.start(ESCAPE);
                self.read(byte)
            }
            _ if byte == ESCAPE => self.start(byte),
            Place::TextEscape => self.end(byte),
            Place::Escape => match byte {
                b'[' => self.go_on(byte, Place::Control),
                b']' | b'P' | b'X' | b'^' | b'_' => self.go_on(byte, Place::Text),
                0x30..=0x7e => self.end(byte),
                _ => self.go_on(byte, Place::Escape),
            },
            Place::Control => match byte {
                0x40..=0x7e => self.end(byte),
                _ => self.go_on(byte, Place::Control),
            },
        }
    }

    fn start(&mut self, byte: u8) -> Read<'_> {
        self.sequence.clear();
        self.place = match byte {
            ESCAPE => {
                self.sequence.push(byte);
                Place::Escape
            }
            0xc2..=0xdf => Place::Character(1),
            0xe0..=0xef => Place::Character(2),
            0xf0..=0xf4 => Place::Character(3),
            _ => Place::Between,
        };
        if self.is_between() {
            Read::Character
        } else {
            Read::Inside
        }
    }

    fn go_on(&mut self, byte: u8, place: Place) -> Read<'_> {
        self.place = place;
        self.keep(byte);
        Read::Inside
    }

    fn end(&mut self, byte: u8) -> Read<'_> {
        self.place = Place::Between;
        self.keep(byte);
        Read::Sequence(&self.sequence)
    }

    fn keep(&mut self, byte: u8) {
        if self.sequence.len() < KEPT_OF_A_SEQUENCE {
            self.sequence.push(byte);
        }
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
        match tokens.read(byte) {
            Read::Inside => {}
            Read::Character if was_ss3 && matches!(byte, b'A'..=b'D' | b'F' | b'H') => {}
            Read::Character => return true,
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
/// off goes with it, and so does what [`Tokens`] counts to it: left there, it could make a new question
/// of what follows.
pub(crate) fn without_questions(output: impl Iterator<Item = u8>) -> Vec<u8> {
    let mut kept = Vec::with_capacity(output.size_hint().0);
    let mut tokens = Tokens::default();
    let mut token_start = 0;
    for byte in output {
        kept.push(byte);
        match tokens.read(byte) {
            Read::Inside => continue,
            Read::Character if byte == ASK_BACK => kept.truncate(token_start),
            Read::Sequence(sequence) if is_question(sequence) => kept.truncate(token_start),
            Read::Character | Read::Sequence(_) => {}
        }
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
        | [ESCAPE, b'[', b'>', .., b'q']
        | [ESCAPE, b'P', b'$' | b'+', b'q', ..] => true,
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
        assert_eq!(kept("cut in \x1b[6"), "cut in \x1b[6");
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
