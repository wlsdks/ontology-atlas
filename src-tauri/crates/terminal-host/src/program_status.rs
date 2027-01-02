//! What a program says of itself in its terminal: the Program Status Protocol, OSC 7501, revision 0.4
//! (<https://www.superlogical.com/rex/docs/build/program-status>). Any program there can write it, so it is
//! for showing only: nothing starts, is answered or ends because of it.
//!
//! Of its records only the one of the program itself is held, and its state alone. What it says in free words is
//! passed over unread.

use std::sync::Arc;
use std::time::SystemTime;

const ESCAPE: u8 = b'\x1b';
const BELL: u8 = b'\x07';
const OPENS: &[u8] = b"\x1b]";
const REPORT: &[u8] = b"7501;";
const RESET: &[u8] = b"\x1bc";

/// Of a whole report, its opening and its end included.
const LONGEST: usize = 4096;
const LONGEST_KEY: usize = 16;
const LONGEST_MESSAGE: usize = 2732;
const LONGEST_TITLE: usize = 256;

/// What the terminal writes back to a program that asks whether it is understood. It holds nothing that any
/// program said, and one that is drawn again asks nothing, or a program that repeats what it reads never ended.
pub(crate) const UNDERSTOOD: &str =
    "\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgramState {
    Idle,
    Working,
    Done,
    Blocked(Option<BlockedBy>),
    Error,
}

/// What a blocked program waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BlockedBy {
    Permission,
    Question,
    SignIn,
}

/// What is known of an agent from its terminal alone. Nobody can tell a pause from a hang by it.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ToldByAgent {
    /// `None` where it said nothing, or took it back.
    pub state: Option<ProgramState>,
    /// When it said so first.
    pub since: Option<SystemTime>,
    pub drew_at: Option<SystemTime>,
    /// It waited for a sign-in once, whatever it said after.
    pub asked_to_sign_in: bool,
}

/// Called as an agent told another state, while its terminal is held: it may neither wait nor ask of a terminal.
pub type OnTold = Arc<dyn Fn() + Send + Sync>;

/// Hears one agent for as long as it runs.
#[derive(Default)]
pub(crate) struct HearsStatus {
    status: ProgramStatus,
    told: ToldByAgent,
    on_told: Option<OnTold>,
}

impl HearsStatus {
    pub(crate) fn calling(on_told: Option<OnTold>) -> Self {
        Self {
            on_told,
            ..Self::default()
        }
    }

    pub(crate) const fn told(&self) -> ToldByAgent {
        self.told
    }

    /// Whether the program asked if it is understood.
    pub(crate) fn hears(&mut self, output: &[u8], now: SystemTime) -> bool {
        if output.is_empty() {
            return false;
        }
        self.told.drew_at = Some(now);
        let spoken = self.status.read(output);
        self.notes(now);
        spoken.contains(&Spoken::Asks)
    }

    pub(crate) fn agent_left(&mut self, now: SystemTime) {
        self.status.is_left();
        self.notes(now);
    }

    fn notes(&mut self, now: SystemTime) {
        let state = self.status.state();
        if self.told.state != state {
            (self.told.state, self.told.since) = (state, state.map(|_| now));
            self.told.asked_to_sign_in |=
                state == Some(ProgramState::Blocked(Some(BlockedBy::SignIn)));
            if let Some(on_told) = &self.on_told {
                on_told();
            }
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Spoken {
    /// `None` once it took back what it said.
    Is(Option<ProgramState>),
    Asks,
}

/// Reads the output of one terminal in the pieces it comes in. Each byte is looked at once.
#[derive(Default)]
pub(crate) struct ProgramStatus {
    state: Option<ProgramState>,
    /// The command read now, from its escape on.
    held: Vec<u8>,
    /// It is longer than a report may be, and is passed over to its end.
    is_too_long: bool,
}

impl ProgramStatus {
    pub(crate) const fn state(&self) -> Option<ProgramState> {
        self.state
    }

    /// Everything `output` says, in its order.
    pub(crate) fn read(&mut self, output: &[u8]) -> Vec<Spoken> {
        let mut spoken = Vec::new();
        for byte in output {
            if self.held.is_empty() && *byte != ESCAPE {
                continue;
            }
            self.follow(*byte, &mut spoken);
        }
        spoken
    }

    /// The program left: what it was at is over, and how it ended stays.
    fn is_left(&mut self) {
        if matches!(
            self.state,
            Some(ProgramState::Working | ProgramState::Blocked(_))
        ) {
            self.state = None;
        }
    }

    fn follow(&mut self, byte: u8, spoken: &mut Vec<Spoken>) {
        if byte == ESCAPE {
            // The escape of an end comes after the text, and any other breaks the text off.
            let is_in_a_text = self.held.starts_with(OPENS) && !self.held.ends_with(&[ESCAPE]);
            if !is_in_a_text {
                self.begins();
            }
            self.held.push(byte);
            return;
        }
        if let Some(text) = self.ended_by(byte) {
            let text = text.to_vec();
            let is_too_long = std::mem::take(&mut self.is_too_long);
            self.held.clear();
            if !is_too_long {
                spoken.extend(self.told(&text));
            }
            return;
        }
        if self.held.len() > OPENS.len() && self.held.ends_with(&[ESCAPE]) {
            self.begins();
            self.held.push(ESCAPE);
        }
        self.held.push(byte);
        if self.held == RESET {
            self.held.clear();
            if self.state.is_some() {
                spoken.push(self.becomes(None));
            }
        } else if self.held.len() == OPENS.len() && self.held != OPENS {
            self.held.clear();
        } else if self.held.len() >= LONGEST {
            self.is_too_long = true;
            self.held.truncate(OPENS.len());
        }
    }

    fn begins(&mut self) {
        self.held.clear();
        self.is_too_long = false;
    }

    fn ended_by(&self, byte: u8) -> Option<&[u8]> {
        let text = self.held.strip_prefix(OPENS)?;
        match byte {
            BELL => Some(text),
            b'\\' => text.strip_suffix(&[ESCAPE]),
            _ => None,
        }
    }

    fn told(&mut self, text: &[u8]) -> Option<Spoken> {
        let said = text.strip_prefix(REPORT)?;
        if said == b"?" {
            return Some(Spoken::Asks);
        }
        match Report::read(said)? {
            Report {
                is_nested: true, ..
            } => None,
            Report { state, .. } => Some(self.becomes(state)),
        }
    }

    const fn becomes(&mut self, state: Option<ProgramState>) -> Spoken {
        self.state = state;
        Spoken::Is(state)
    }
}

struct Report {
    /// `None` takes the record back.
    state: Option<ProgramState>,
    /// It is of something the program runs, and not of the program.
    is_nested: bool,
}

impl Report {
    /// `None` for one that is to be passed over whole.
    fn read(said: &[u8]) -> Option<Self> {
        let (mut state, mut kind, mut id) = (None, None, None);
        for pair in std::str::from_utf8(said).ok()?.split(':') {
            let Some((key, value)) = pair.split_once('=') else {
                continue;
            };
            let (key, value) = (key.trim(), value.trim());
            let longest = match key {
                "msg" => LONGEST_MESSAGE,
                "title" => LONGEST_TITLE,
                _ => LONGEST,
            };
            if key.len() > LONGEST_KEY || value.len() > longest {
                return None;
            }
            match key {
                "state" => state = Some(value),
                "kind" => kind = Some(value),
                "id" => id = Some(value),
                _ => {}
            }
        }
        let blocked_by = match kind {
            Some("permission") => Some(BlockedBy::Permission),
            Some("question") => Some(BlockedBy::Question),
            Some("auth") => Some(BlockedBy::SignIn),
            _ => None,
        };
        let state = match state? {
            "idle" => Some(ProgramState::Idle),
            "working" => Some(ProgramState::Working),
            "done" => Some(ProgramState::Done),
            "blocked" => Some(ProgramState::Blocked(blocked_by)),
            "error" => Some(ProgramState::Error),
            "clear" => None,
            _ => return None,
        };
        Some(Self {
            state,
            is_nested: id.is_some(),
        })
    }
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn read(output: &str) -> Vec<Spoken> {
        ProgramStatus::default().read(output.as_bytes())
    }

    fn says(state: ProgramState) -> Vec<Spoken> {
        vec![Spoken::Is(Some(state))]
    }

    #[test]
    fn each_state_is_told_with_either_end() {
        for (said, state) in [
            ("state=idle", ProgramState::Idle),
            ("state=working:progress=40", ProgramState::Working),
            ("app=copilot:state=done:msg=b2s=", ProgramState::Done),
            ("state=error", ProgramState::Error),
            ("state=blocked", ProgramState::Blocked(None)),
            ("state=blocked:kind=later", ProgramState::Blocked(None)),
            (
                "state=blocked:kind=permission",
                ProgramState::Blocked(Some(BlockedBy::Permission)),
            ),
            (
                "kind=question : state=blocked",
                ProgramState::Blocked(Some(BlockedBy::Question)),
            ),
            (
                "state=blocked:kind=auth",
                ProgramState::Blocked(Some(BlockedBy::SignIn)),
            ),
        ] {
            for end in ["\x07", "\x1b\\"] {
                let output = format!("before\x1b]7501;{said}{end}after");
                assert_eq!(read(&output), says(state), "{said}");
            }
        }
    }

    #[test]
    fn what_cannot_be_a_report_of_the_program_changes_nothing() {
        let long = format!("state=done:msg={}", "a".repeat(LONGEST_MESSAGE + 1));
        let longer = format!("state=done:later={}", "a".repeat(LONGEST));
        for said in [
            "",
            "state",
            "kind=permission",
            "state=sleeping",
            "state=done:id=build/test",
            "state=clear:id=build",
            long.as_str(),
            longer.as_str(),
        ] {
            let mut status = ProgramStatus::default();
            status.read(b"\x1b]7501;state=working\x07");
            let output = format!("\x1b]7501;{said}\x07");
            assert!(status.read(output.as_bytes()).is_empty(), "{said:.40}");
            assert_eq!(status.state(), Some(ProgramState::Working));
            assert_eq!(
                status.read(b"\x1b]7501;state=done\x07"),
                says(ProgramState::Done),
                "what follows is read again"
            );
        }
        for other in [
            "\x1b]0;7501;state=done\x07",
            "]7501;state=done\x07",
            "\x1b[7501m",
        ] {
            assert!(read(other).is_empty(), "{other:?}");
        }
    }

    #[test]
    fn a_question_whether_it_is_understood_is_told_and_says_nothing_of_the_program() {
        let mut status = ProgramStatus::default();
        assert_eq!(status.read(b"\x1b]7501;?\x1b\\\x1b[c"), [Spoken::Asks]);
        assert_eq!(status.state(), None);
        assert!(read(UNDERSTOOD).is_empty(), "or the two never end");
    }

    #[test]
    fn an_end_takes_back_what_ran_and_leaves_how_it_ended() {
        let now = SystemTime::now();
        for (state, is_over) in [
            ("working", true),
            ("blocked", true),
            ("done", false),
            ("error", false),
            ("idle", false),
        ] {
            let mut hears = HearsStatus::default();
            hears.hears(format!("\x1b]7501;state={state}\x07").as_bytes(), now);
            assert!(hears.told().state.is_some());
            hears.agent_left(now);
            assert_eq!(hears.told().state.is_none(), is_over, "{state}");
        }
    }

    #[test]
    fn a_state_that_is_said_again_stands_since_the_first_time() {
        let first = SystemTime::UNIX_EPOCH;
        let later = first + std::time::Duration::from_secs(5);
        let mut hears = HearsStatus::default();
        let says = |state: &str| format!("\x1b]7501;state={state}\x07").into_bytes();
        hears.hears(&says("working"), first);
        hears.hears(&says("working:progress=40"), later);
        let ToldByAgent { since, drew_at, .. } = hears.told();
        assert_eq!((since, drew_at), (Some(first), Some(later)));
        hears.hears(&says("done"), later);
        assert_eq!(hears.told().since, Some(later));
    }

    #[test]
    fn a_reset_and_a_clear_take_everything_back() {
        for back in ["\x1bc", "\x1b]7501;state=clear\x07"] {
            let mut status = ProgramStatus::default();
            status.read(b"\x1b]7501;state=done\x07");
            assert_eq!(status.read(back.as_bytes()), [Spoken::Is(None)]);
        }
    }

    #[test]
    fn a_report_that_was_broken_off_hides_none_after_it() {
        for broken in [
            "\x1b]7501;state=er",
            "\x1b]7501;state=er\x1b",
            "\x1b",
            "\x1b]",
        ] {
            let output = format!("{broken}\x1b]7501;state=done\x07");
            assert_eq!(read(&output), says(ProgramState::Done), "{broken:?}");
        }
    }

    proptest! {
        #![proptest_config(ProptestConfig { cases: 1000, failure_persistence: None, ..ProptestConfig::default() })]

        #[test]
        fn output_in_any_pieces_says_what_it_does_whole(
            picks in proptest::collection::vec((0..9_usize, 1..9_usize), 0..14)
        ) {
            let parts = [
                "\x1b]7501;state=working\x07", "\x1b]7501;state=blocked:kind=question\x1b\\",
                "\x1b]7501;?\x07", "\x1b", "\x1b]", "é", "\x07", "\x1bc", "\\state=done",
            ];
            let output: String = picks.iter().map(|(part, _)| parts[*part]).collect();
            let mut pieces = ProgramStatus::default();
            let (mut told, mut rest) = (Vec::new(), output.as_bytes());
            for (_, length) in picks.iter().cycle() {
                if rest.is_empty() {
                    break;
                }
                let (piece, after) = rest.split_at((*length).min(rest.len()));
                told.extend(pieces.read(piece));
                rest = after;
            }
            prop_assert_eq!(told, read(&output));
        }
    }
}
