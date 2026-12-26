//! B: the runner says it in Atlas's own words, and the fold keeps it.

use std::io;
use std::time::Instant;

use turn_engine::talk::terminal::{
    CAN, FromTerminal, HookNo, PastedLine, Terminal, TerminalRunner,
};
use turn_engine::talk::*;

use super::script::Step;
use super::{Claims, Way};

/// A screen a test draws.
#[derive(Default)]
pub struct Drawn {
    /// What stands in the input line before a paste; `None` is a menu.
    pub input: Option<String>,
    pub entered: Vec<String>,
    pub answered: Vec<(HookNo, Answer)>,
    pub escapes: usize,
    pub hook_is_gone: bool,
}

impl Terminal for Drawn {
    fn paste(&mut self, text: &str) {
        if let Some(input) = &mut self.input {
            input.push_str(text);
        }
    }
    fn seen_in_input(&mut self, text: &str) -> Option<PastedLine> {
        PastedLine::seen(self.input.as_deref(), text)
    }
    fn enter(&mut self, _: PastedLine) {
        self.entered.extend(self.input.replace(String::new()));
    }
    fn escape(&mut self) {
        self.escapes += 1;
    }
    fn answer(&mut self, hook: HookNo, answer: &Answer) -> bool {
        self.answered.push((hook, answer.clone()));
        !self.hook_is_gone
    }
}

/// The record of the allows, in memory.
#[derive(Default)]
pub struct Notes {
    pub lines: Vec<String>,
    pub disk_is_full: bool,
}

impl NoteBook for Notes {
    fn will(&mut self, ask: &ItemKey, answer: &Answer) -> io::Result<()> {
        if self.disk_is_full {
            return Err(io::ErrorKind::StorageFull.into());
        }
        self.lines.push(format!("{ask:?} {answer:?}"));
        Ok(())
    }
    fn did(&mut self, call: &ItemKey, how: &str) {
        self.lines.push(format!("{call:?} {how}"));
    }
}

pub struct ThroughTalk {
    pub talk: Talk,
    pub runner: TerminalRunner,
    pub terminal: Drawn,
    pub notes: Notes,
    pub now: Instant,
    pub page: Page,
    pub shown: Vec<Shown>,
    hooks: HookNo,
    /// Each word said twice, as after a reattach.
    pub twice: bool,
}

impl ThroughTalk {
    pub fn new(now: Instant) -> Self {
        Self {
            talk: Talk::new(CAN),
            runner: TerminalRunner::default(),
            terminal: Drawn {
                input: Some(String::new()),
                ..Drawn::default()
            },
            notes: Notes::default(),
            now,
            page: Page::default(),
            shown: Vec::new(),
            hooks: 0,
            twice: false,
        }
    }

    pub fn hears(&mut self, heard: FromTerminal) {
        let mut said = Vec::new();
        self.runner.hear(heard, &mut said);
        self.says(said);
    }

    pub fn says(&mut self, said: Vec<Said>) {
        for said in said {
            let again = self.twice.then(|| again(&said));
            self.talk.hear(said, self.now);
            if let Some(said) = again {
                self.talk.hear(said, self.now);
            }
        }
        self.follow();
    }

    pub fn follow(&mut self) {
        while let Some(order) = self.talk.next_order() {
            let mut said = Vec::new();
            self.runner.told(order, &mut self.terminal, &mut said);
            for said in said {
                self.talk.hear(said, self.now);
            }
        }
        while let Some(shown) = self.talk.next_shown() {
            self.page.take(&shown);
            self.shown.push(shown);
        }
        while let Some((ask, how)) = self.talk.next_outcome() {
            self.notes.did(&ask, &format!("{how:?}"));
        }
        assert_eq!(&self.page, self.talk.page());
    }

    pub fn hook(&mut self, report: serde_json::Value) {
        self.hooks += 1;
        self.hears(FromTerminal::Hook(self.hooks, report));
    }

    pub fn passes(&mut self, seconds: u64) {
        self.now += std::time::Duration::from_secs(seconds);
        while self.talk.next_deadline().is_some_and(|by| by <= self.now) {
            self.talk.pass_time(self.now);
            self.follow();
        }
    }

    pub fn answers(&mut self, answer: Answer) -> Answered {
        let Some((ask, _)) = self.page.cards.first().cloned() else {
            return Answered::NotWaiting;
        };
        let answered = self.talk.answer(&ask, answer, &mut self.notes);
        self.follow();
        answered
    }
}

/// A word is no `Clone`, for it may carry a right to answer: the runner makes it anew.
pub fn again(said: &Said) -> Said {
    match said {
        Said::Open => Said::Open,
        Said::Works(turn) => Said::Works(turn.clone()),
        Said::Rests {
            turn,
            how,
            last,
            runs_on,
        } => Said::Rests {
            turn: turn.clone(),
            how: *how,
            last: last.clone(),
            runs_on: *runs_on,
        },
        Said::Words {
            of,
            turn,
            voice,
            part,
            text,
        } => Said::Words {
            of: of.clone(),
            turn: turn.clone(),
            voice: *voice,
            part: *part,
            text: text.clone(),
        },
        Said::Call { of, now } => Said::Call {
            of: of.clone(),
            now: now.clone(),
        },
        Said::Person { of, text, to } => Said::Person {
            of: of.clone(),
            text: text.clone(),
            to: *to,
        },
        Said::Remark { of, says } => Said::Remark {
            of: of.clone(),
            says: says.clone(),
        },
        Said::Removed { of } => Said::Removed { of: of.clone() },
        Said::Before(kept) => Said::Before(kept.clone()),
        Said::Asks(ask) => Said::Asks(Ask {
            right: RightToAnswer::of(ask.right.ask().clone()),
            what: ask.what.clone(),
        }),
        Said::AskOver { ask, how } => Said::AskOver {
            ask: ask.clone(),
            how: *how,
        },
        Said::AsksElsewhere => Said::AsksElsewhere,
        Said::Missed => Said::Missed,
        Said::Gone { by } => Said::Gone { by: *by },
    }
}

impl Way for ThroughTalk {
    fn does(&mut self, step: &Step) {
        match step {
            Step::Hook(report) => self.hook(report.clone()),
            Step::Sends(text) => {
                self.talk.send(text, self.now);
                self.follow();
            }
            Step::Allows => drop(self.answers(Answer::AllowOnce)),
            Step::TouchesTheTerminal => self.hears(FromTerminal::TouchedThere),
            Step::Passes(seconds) => self.passes(*seconds),
        }
    }

    fn rows(&self) -> Vec<String> {
        let lines = self.page.lines.iter();
        let rows = lines.map(|line| match &line.body {
            Body::Person {
                text,
                to: Delivery::Taken,
            } => format!("person: {text}"),
            Body::Person { text, to } => format!("person: {text} [{to:?}]"),
            Body::Words {
                text,
                is: Heard::Whole,
                ..
            } => format!("agent: {text}"),
            Body::Words { text, is, .. } => format!("agent: {text} [{is:?}]"),
            Body::Call(call) => format!("call: {} {:?}", call.title, call.state),
            Body::NotHeard => "not heard [here]".to_string(),
            Body::Remark(remark) => format!("remark: {remark:?}"),
        });
        rows.collect()
    }

    fn claims(&self) -> Claims {
        match self.page.stands {
            Standing::Rests(_) => Claims::Rests,
            Standing::Works => Claims::Works,
            Standing::WaitsForPerson | Standing::WaitsElsewhere => Claims::Asks,
            Standing::NotHeard | Standing::NotOpen => Claims::NotKnown,
            Standing::Gone(_) => Claims::Gone,
        }
    }
}
