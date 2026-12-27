//! What an agent starts for each report where no shell can carry it: it hands the hook's input to the app over
//! the channel of the run's own folder, and prints what comes back. It opens nothing but that folder.
//!
//! It says and does what the script in `terminal-host`'s `talk/hook.rs` does, and both speak to one listener.
//! On Unix the channel is the socket [`SOCKET`] in the folder; on Windows it is a named pipe with the folder's
//! name, which only this account can open (`windows::Listener`).

#![deny(unsafe_code)]

mod relay;
#[cfg(windows)]
pub mod windows;

pub use relay::{IN_THE_FOLDER_NAMED, WITH_ITS_FOLDER, in_plain_letters, run};

/// In the folder of the run, which only this account can open.
pub const SOCKET: &str = "talk";
/// The times of the reports that did not reach Atlas, one a line.
pub const NOT_HEARD: &str = "not-heard";
/// Is there while a tool may be held back.
pub const LIMIT: &str = "limit";
/// What a hook is answered that has nothing to say of a call.
pub const NOTHING_TO_SAY: &str = "-";
/// The variable that names the folder of the run to a hook whose text may not change from run to run.
pub const FOLDER_VARIABLE: &str = "ATLAS_RUN_FOLDER";
