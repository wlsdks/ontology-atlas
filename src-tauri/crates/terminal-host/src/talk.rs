//! What a person's own agent reports of its conversation through the hooks of one run, in the words
//! of `agent-talk`. A report is held in memory only until it is told on, and is in no file and no log.

mod answer_form;
mod begun;
mod channel;
mod desk;
mod drawn_line;
mod drawn_screen;
mod earlier;
mod hook;
mod runner;
mod steps;

pub(crate) use begun::first_begun_in;
#[cfg(all(test, unix))]
pub(crate) use desk::STANDS_FOR;
pub(crate) use desk::{Hand, HookDesk, HookDoor, OfWhat};
pub use earlier::{EarlierTalk, FileState};
pub(crate) use hook::Reporter;
#[cfg(unix)]
pub(crate) use hook_relay::NOT_HEARD;
pub use runner::{HeardBefore, TurnUnderWay};
