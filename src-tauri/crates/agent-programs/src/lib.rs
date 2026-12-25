//! What each agent program does its own way: one file a program, and [`PROGRAMS`] lists them. Whoever
//! holds a conversation or judges a request asks the [`Adapter`] and names no program. It describes a
//! program and never runs one.
//!
//! Every field has a careful answer, [`Adapter::UNKNOWN`], so a file says only what was recorded of its
//! program.

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod asking;
mod claude;
mod codex;
mod conversation;
mod modes;
mod requests;

pub use asking::{AskedFor, NamedIn, NobodyTold, Offer, ServerCall, Stated, Tool};
pub use conversation::{Adapter, LimitUse, Limits, OpensIn, RunningTurn, ToldWork, WorkWord};
pub use modes::{ModeHabits, ModeKind, ModeNews};
pub use requests::{Requests, TitleIs, ToldCall};

/// An agent program Atlas knows.
#[derive(Debug, Clone, Copy)]
pub struct Program {
    /// Its name in the registry of the protocol.
    pub id: &'static str,
    /// As a person knows it.
    pub name: &'static str,
    /// Who runs the model behind it, and so receives what it reads.
    pub provider: &'static str,
    /// What starts it in a terminal.
    pub command: &'static str,
    pub signs_in: SignsIn,
    /// Whether the settings Atlas writes for it make it ask before every call of a tool, a tool server's
    /// too, so Atlas's own server need not ask as well.
    pub settings_make_it_ask: bool,
    /// The settings file from which it reads tool servers by itself, where handing it the same server
    /// again would run that twice.
    pub reads_servers_from: Option<&'static str>,
    pub adapter: Adapter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignsIn {
    /// Atlas installs it and signs it in, for a folder of its own.
    InAtlas,
    /// Only by this command in a terminal: Atlas uses that sign-in.
    InATerminal(&'static str),
}

/// A chat opens for each of these and for no other. Joining requires a run of the installed app that shows
/// a refusal that writes nothing, a yes that writes, and a new question after one yes, for every way it writes.
pub static PROGRAMS: [Program; 2] = [claude::PROGRAM, codex::PROGRAM];

/// `None` for a program Atlas has no recording of.
pub fn program_of(id: &str) -> Option<&'static Program> {
    PROGRAMS.iter().find(|program| program.id == id)
}

/// The adapter of the program with this id, or the careful one.
pub fn adapter_of(id: &str) -> Adapter {
    program_of(id).map_or(Adapter::UNKNOWN, |program| program.adapter)
}

/// The mode Atlas holds the program in, where nothing else makes it ask.
pub fn held_in_mode(id: &str) -> Option<&'static str> {
    let adapter = adapter_of(id);
    match adapter.opens_in {
        OpensIn::AskingMode => adapter.asking_mode,
        OpensIn::LastSeen => None,
    }
}

pub fn signs_in_atlas(id: &str) -> bool {
    program_of(id).is_some_and(|program| program.signs_in == SignsIn::InAtlas)
}
