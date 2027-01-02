//! Moru on the taskbar of Windows: a small icon beside the clock, and he himself climbing out from behind
//! the taskbar when a started task waits for the person, failed or ended long work. `outings` says for whom
//! and until when, `told` in which words, `places` where; `drawn` draws and is pressed.

#[cfg(windows)]
pub(crate) mod drawn;
mod outings;
mod page;
mod places;
mod tasks;
mod told;

#[cfg(windows)]
pub(super) use self::page::is_own;
