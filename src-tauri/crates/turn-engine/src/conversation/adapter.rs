//! What one agent program does its own way, as far as its conversation reads it.

use crate::protocol::client::ModeHabits;
use crate::protocol::wire::{Meta, ModeChoice, ModeId, SessionId, ToolCall, Unknown};

/// Handed in with the program, so nothing else here names one.
#[derive(Debug, Clone, Copy)]
pub struct Adapter {
    pub modes: ModeHabits,
    /// `modes.asks` in full. A mode that is not on the list is judged by its name alone and is never
    /// [`ModeKind::Asks`].
    pub mode_kind: fn(offered: &[ModeChoice], mode: &ModeId) -> ModeKind,
    /// The mode in which the program asks before every write; `None` where no mode was measured.
    pub asking_mode: Option<&'static str>,
    pub opens_in: OpensIn,
    pub running_turn: RunningTurn,
    /// The machine name of a call's tool, where the program puts it beside the title.
    pub tool_name: fn(&ToolCall) -> Option<String>,
    /// The person's plan limits, from what the program adds to its word of usage.
    pub limits: fn(&Meta) -> Limits,
    pub told_work: fn(&Unknown) -> Option<ToldWork>,
    /// Whether these words of a history mark a stop and are nobody's.
    pub marks_a_stop: fn(&str) -> bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ModeKind {
    /// Measured to ask before each write, or to write nothing.
    Asks,
    /// Nobody has measured it: it may be chosen, and counts as one that may not ask.
    Unchecked,
    /// Measured to let writes through unasked. It is never offered.
    NeverAsks,
    /// The person's own set of permissions, of which nothing is known. It is never offered.
    Profile,
}

impl ModeKind {
    pub(super) const fn is_offered(self) -> bool {
        matches!(self, Self::Asks | Self::Unchecked)
    }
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
pub struct Limits {
    pub five_hours: Option<LimitUse>,
    pub week: Option<LimitUse>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LimitUse {
    /// Past 1 where the plan lets a person go over.
    pub used_fraction: f64,
    pub resets_at_ms: i64,
}
