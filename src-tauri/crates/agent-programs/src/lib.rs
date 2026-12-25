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
    pub adapter: Adapter,
}

pub const PROGRAMS: [Program; 2] = [claude::PROGRAM, codex::PROGRAM];

/// The adapter of the program with this id, or the careful one.
pub fn adapter_of(id: &str) -> Adapter {
    PROGRAMS
        .iter()
        .find(|program| program.id == id)
        .map_or(Adapter::UNKNOWN, |program| program.adapter)
}
