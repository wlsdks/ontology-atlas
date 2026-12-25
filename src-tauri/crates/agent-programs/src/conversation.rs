//! What one agent program does its own way, as far as its conversation reads it.

use agent_protocol::{Meta, SessionId, ToolCall, Unknown};
use atlas_contract::{Fraction, Moment, wire};

use crate::modes::{ModeHabits, ModeNews};
use crate::requests::Requests;

/// Handed in with a program, so that whoever holds it names none.
#[derive(Debug, Clone, Copy)]
pub struct Adapter {
    pub modes: ModeHabits,
    /// The mode in which the program asks before every write; `None` where no mode was measured.
    pub asking_mode: Option<&'static str>,
    pub opens_in: OpensIn,
    pub running_turn: RunningTurn,
    /// The machine name of a call's tool, where the program puts it beside the title.
    pub tool_name: fn(&ToolCall) -> Option<String>,
    /// Whether it says of a call that failed that it was refused and never ran.
    pub never_ran: fn(&ToolCall) -> bool,
    /// The person's plan limits, from what the program adds to its word of usage.
    pub limits: fn(&Meta) -> Limits,
    pub told_work: fn(&Unknown) -> Option<ToldWork>,
    /// Whether these words of a history mark a stop and are nobody's.
    pub marks_a_stop: fn(&str) -> bool,
    pub requests: Requests,
}

impl Adapter {
    /// For a program with no recording: no mode of it is known to ask, a turn that runs is not known to
    /// obey a change, and a request is read by the protocol alone.
    pub const UNKNOWN: Self = Self {
        modes: ModeHabits {
            news: ModeNews::BeforeTheAnswer,
            asks: &[],
            never_asks: &[],
        },
        asking_mode: None,
        opens_in: OpensIn::LastSeen,
        running_turn: RunningTurn::GoesOnUnasked,
        tool_name: |_| None,
        never_ran: |_| false,
        limits: |_| Limits {
            five_hours: None,
            week: None,
        },
        told_work: |_| None,
        marks_a_stop: |_| false,
        requests: Requests::UNKNOWN,
    };
}

/// The mode Atlas sets as a conversation opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpensIn {
    /// Always the one that asks: nothing else holds this program.
    AskingMode,
    /// The one the person last saw it in.
    LastSeen,
}

/// What a mode that asks does to a turn under way.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunningTurn {
    AsksFromNowOn,
    /// The turn goes on writing unasked until it ends.
    GoesOnUnasked,
}

/// A word of the program about its own work, beside its answers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToldWork {
    pub session: SessionId,
    pub word: WorkWord,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkWord {
    /// Also with no prompt open: a command it had left running ended, and it goes on by itself.
    Works,
    Rests,
    /// The commands it left running and waits for, as its calls described them.
    WaitsFor(Vec<String>),
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
#[wire(output)]
pub struct Limits {
    pub five_hours: Option<LimitUse>,
    pub week: Option<LimitUse>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
#[wire(output)]
pub struct LimitUse {
    /// Past 1 where the plan lets a person go over.
    pub used_fraction: Fraction,
    pub resets_at: Moment,
}
