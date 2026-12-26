//! What a person's own Claude Code reports of its conversation through the hooks of one run, in the words
//! of `agent-talk`. A report is held in memory only until it is told on, and is in no file and no log.

mod desk;
mod drawn_line;
mod drawn_screen;
mod earlier;
mod hook;
mod offers;
mod report;
mod request;
mod runner;
mod steps;

#[cfg(test)]
pub(crate) use desk::STANDS_FOR;
pub(crate) use desk::{Hand, HookDesk, HookDoor, OfWhat};
pub(crate) use drawn_line::Look;
pub use earlier::{EarlierTalk, FileState};
pub(crate) use steps::Offers;
