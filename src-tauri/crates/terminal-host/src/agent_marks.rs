//! How Atlas knows where its line stands in the person's shell. The shell reads their startup files
//! first, which may hand over to another shell or be cut off with Ctrl+C, and the line then never
//! runs; later the agent ends or is paused in it, and only the shell knows. So the line draws a
//! mark at each step, and the marks are taken out before the output is kept or sent.
//!
//! The name in them is new for each terminal, so no text that is only shown can draw one. A program
//! that reads this shell's arguments could, so nothing starts, is sent or ends because of a mark.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::opening::Agent;

const ESCAPE: u8 = b'\x1b';
const BELL: u8 = b'\x07';

/// The step at which the line starts the agent or takes the person back to it. Every step but this
/// and the next is the status it left with.
const RUNS: &str = "runs";

/// The agent refused the conversation, and the line begins it anew.
const ANEW: &str = "anew";

/// The line goes over to the spare conversation.
const SPARE: &str = "next";

/// No agent runs, since what would open may not take the rules it is to read.
const BARE: &str = "bare";

/// The two stops, by Ctrl+Z and from outside, as a shell tells them: 128 and the signal, whose number
/// is each system's own.
pub(crate) const PAUSED: [u8; 2] = if cfg!(target_os = "macos") {
    [146, 145]
} else {
    [148, 147]
};

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct AgentMarks {
    name: Uuid,
    /// What each mark begins with: an operating system command under a number no terminal acts on.
    opens: Vec<u8>,
    /// The start of what may become a mark.
    held: Vec<u8>,
    agent: Agent,
    began_anew: bool,
    is_spare: bool,
    takes_no_other_rules: bool,
}

impl AgentMarks {
    pub(crate) fn new() -> Self {
        let name = Uuid::new_v4();
        Self {
            name,
            opens: format!("\x1b]7337;{name};").into_bytes(),
            held: Vec::new(),
            agent: Agent::Starting,
            began_anew: false,
            is_spare: false,
            takes_no_other_rules: false,
        }
    }

    #[cfg(test)]
    pub(crate) const fn stands(&mut self, agent: Agent) {
        self.agent = agent;
    }

    /// What the shell runs as the agent is about to run.
    pub(crate) fn runs(&self) -> String {
        self.draw(RUNS)
    }

    /// What it runs as it is about to begin a refused conversation anew.
    pub(crate) fn begins_anew(&self) -> String {
        self.draw(ANEW)
    }

    /// What it runs as it is about to go over to the spare.
    pub(crate) fn turns_to_the_spare(&self) -> String {
        self.draw(SPARE)
    }

    /// What it runs in place of an agent that may not take the rules it is to read.
    pub(crate) fn takes_no_other_rules(&self) -> String {
        self.draw(BARE)
    }

    /// What it runs when the agent left with `status`, which the shell reads.
    pub(crate) fn left(&self, status: &str) -> String {
        self.draw(status)
    }

    /// Without a single quote: the line keeps it inside a text that has those around it.
    fn draw(&self, step: &str) -> String {
        format!(
            r#"builtin printf "\033]7337;%s;%s\007" {} {step}"#,
            self.name
        )
    }

    pub(crate) fn agent(&self) -> Agent {
        self.agent
    }

    pub(crate) fn began_anew(&self) -> bool {
        self.began_anew
    }

    pub(crate) fn is_spare(&self) -> bool {
        self.is_spare
    }

    pub(crate) fn took_no_other_rules(&self) -> bool {
        self.takes_no_other_rules
    }

    /// `output` without the marks in it. The start of one waits here for its rest.
    pub(crate) fn take_from(&mut self, output: &[u8]) -> Vec<u8> {
        let mut kept = Vec::with_capacity(self.held.len() + output.len());
        let mut rest = output;
        while let Some(byte) = rest.first() {
            if self.held.is_empty() && *byte != ESCAPE {
                let text = rest.iter().take_while(|byte| **byte != ESCAPE).count();
                let (text, after) = rest.split_at(text);
                kept.extend(text);
                rest = after;
                continue;
            }
            rest = rest.get(1..).unwrap_or_default();
            // An escape stands only at the start of a mark, so it breaks off the one before.
            if *byte == ESCAPE {
                kept.append(&mut self.held);
            }
            self.held.push(*byte);
            match self.step() {
                Step::None => kept.append(&mut self.held),
                Step::Unfinished => {}
                Step::Is(agent) => {
                    self.agent = agent;
                    self.held.clear();
                }
                Step::BeginsAnew => {
                    self.began_anew = true;
                    self.held.clear();
                }
                Step::TurnsToTheSpare => {
                    self.is_spare = true;
                    self.held.clear();
                }
                Step::TakesNoOtherRules => {
                    self.takes_no_other_rules = true;
                    self.held.clear();
                }
            }
        }
        kept
    }

    /// What was not read may hold the start, so nobody can say any more that there was none.
    pub(crate) fn may_have_missed_one(&mut self) {
        if self.agent == Agent::Starting {
            self.agent = Agent::Running;
        }
    }

    /// The program is gone, so what waited was no mark.
    pub(crate) fn rest(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.held)
    }

    fn step(&self) -> Step {
        let Some(step) = self.held.strip_prefix(self.opens.as_slice()) else {
            let may_become_one = self.opens.starts_with(&self.held);
            return if may_become_one {
                Step::Unfinished
            } else {
                Step::None
            };
        };
        match step.strip_suffix(&[BELL]) {
            None if step.len() <= RUNS.len() => Step::Unfinished,
            None => Step::None,
            Some(step) if step == RUNS.as_bytes() => Step::Is(Agent::Running),
            Some(step) if step == ANEW.as_bytes() => Step::BeginsAnew,
            Some(step) if step == SPARE.as_bytes() => Step::TurnsToTheSpare,
            Some(step) if step == BARE.as_bytes() => Step::TakesNoOtherRules,
            Some(step) => match std::str::from_utf8(step)
                .ok()
                .and_then(|it| it.parse().ok())
            {
                Some(status) if PAUSED.contains(&status) => Step::Is(Agent::Paused),
                Some(status) => Step::Is(Agent::Left(status)),
                None => Step::None,
            },
        }
    }
}

enum Step {
    None,
    Unfinished,
    Is(Agent),
    BeginsAnew,
    TurnsToTheSpare,
    TakesNoOtherRules,
}

#[cfg(test)]
mod tests {
    use proptest::prelude::*;

    use super::*;

    fn drawn(name: Uuid, step: &str) -> String {
        format!("\x1b]7337;{name};{step}\x07")
    }

    #[test]
    fn a_pause_is_told_by_the_numbers_of_this_system_s_two_stops() {
        assert_eq!(
            PAUSED.map(i32::from),
            [128 + libc::SIGTSTP, 128 + libc::SIGSTOP]
        );
    }

    #[test]
    fn each_step_is_told_and_leaves_the_output_wherever_it_is_cut() {
        for (step, agent) in [
            ("runs", Agent::Running),
            (&PAUSED[0].to_string(), Agent::Paused),
            (&PAUSED[1].to_string(), Agent::Paused),
            ("0", Agent::Left(0)),
            ("127", Agent::Left(127)),
        ] {
            let mut marks = AgentMarks::new();
            let mark = drawn(marks.name, step);
            let output = format!("한\x1b[1m\x1b]7337;{mark}글\x1b");
            for cut in 0..=output.len() {
                marks.agent = Agent::Starting;
                let (before, after) = output.as_bytes().split_at(cut);
                let mut kept = marks.take_from(before);
                kept.extend(marks.take_from(after));
                kept.extend(marks.rest());
                assert_eq!(
                    kept,
                    output.replace(&mark, "").as_bytes(),
                    "{step} at {cut}"
                );
                assert_eq!(marks.agent(), agent);
            }
        }
    }

    #[test]
    fn a_new_beginning_is_kept_whatever_follows_it() {
        let mut marks = AgentMarks::new();
        let name = marks.name;
        marks.take_from(drawn(name, "runs").as_bytes());
        assert!(!marks.began_anew());
        assert_eq!(marks.take_from(drawn(name, "anew").as_bytes()), b"");
        assert_eq!(marks.agent(), Agent::Running);
        assert!(!marks.is_spare());
        assert_eq!(marks.take_from(drawn(name, "next").as_bytes()), b"");
        for step in [&PAUSED[0].to_string(), "runs", "1"] {
            marks.take_from(drawn(name, step).as_bytes());
            assert!(marks.began_anew() && marks.is_spare(), "{step}");
        }
    }

    #[test]
    fn rules_that_were_not_taken_are_told_beside_the_status() {
        let mut marks = AgentMarks::new();
        let name = marks.name;
        assert!(!marks.took_no_other_rules());
        assert_eq!(marks.take_from(drawn(name, "bare").as_bytes()), b"");
        marks.take_from(drawn(name, "126").as_bytes());
        assert!(marks.took_no_other_rules());
        assert_eq!(marks.agent(), Agent::Left(126));
    }

    #[test]
    fn what_is_no_mark_of_this_line_stays_byte_for_byte_and_says_nothing() {
        let mut marks = AgentMarks::new();
        let name = marks.name;
        for other in [
            drawn(Uuid::new_v4(), "runs"),
            drawn(name, "gone"),
            drawn(name, "256"),
            drawn(name, "12345678"),
            drawn(name, ""),
            marks.runs(),
            "\x1b]0;title\x07\x1b\x1b[31m".into(),
        ] {
            assert_eq!(marks.take_from(other.as_bytes()), other.as_bytes());
            assert_eq!(marks.agent(), Agent::Starting, "{other:?}");
        }
    }

    proptest! {
        #![proptest_config(ProptestConfig { cases: 2000, failure_persistence: None, ..ProptestConfig::default() })]

        #[test]
        fn output_in_any_pieces_says_and_leaves_what_it_does_whole(
            picks in proptest::collection::vec((0..12_usize, any::<bool>()), 0..16)
        ) {
            let (mut whole, mut pieces) = (AgentMarks::new(), AgentMarks::new());
            pieces.name = whole.name;
            pieces.opens.clone_from(&whole.opens);
            let mark = |step| drawn(whole.name, step);
            let parts = [
                mark("runs"), mark("anew"), mark("next"), mark("146"), mark("3"), mark("300"),
                "\x1b]7337;".into(), whole.name.to_string(), ";runs\x07".into(), "\x1b".into(),
                "한\x1b[1m".into(), "\x07".into(),
            ];
            let mut output = Vec::new();
            let mut chunk = Vec::new();
            let mut left = Vec::new();
            for (pick, ends_here) in picks {
                output.extend(parts[pick].bytes());
                chunk.extend(parts[pick].bytes());
                if ends_here {
                    let next = chunk.split_off(chunk.len() / 2);
                    left.extend(pieces.take_from(&std::mem::replace(&mut chunk, next)));
                }
            }
            left.extend(pieces.take_from(&chunk));
            left.extend(pieces.rest());
            whole.take_from(&output);
            let mut unmarked = Vec::new();
            let mut rest = output.as_slice();
            while let Some((first, after)) = rest.split_first() {
                rest = parts[..5].iter().find_map(|mark| rest.strip_prefix(mark.as_bytes())).unwrap_or_else(|| {
                    unmarked.push(*first);
                    after
                });
            }
            prop_assert_eq!(left, unmarked);
            prop_assert_eq!(pieces.agent(), whole.agent());
            prop_assert_eq!(pieces.began_anew(), whole.began_anew());
            prop_assert_eq!(pieces.is_spare(), whole.is_spare());
        }
    }
}
