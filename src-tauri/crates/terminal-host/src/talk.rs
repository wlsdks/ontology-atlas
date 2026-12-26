//! What a person's own Claude Code reports of its conversation through the hooks of one run, in the words
//! of `agent-talk`. A report is held in memory only until it is told on, and is in no file and no log.

mod desk;
mod hook;
mod report;
mod request;
mod runner;
mod steps;

pub(crate) use desk::{HookDesk, HookDoor, OfWhat};
