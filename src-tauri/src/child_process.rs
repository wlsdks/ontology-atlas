//! Child processes the app spawns: hiding their console, capturing their output, choosing the
//! folder they start in, naming a process by its key so no act reaches a reused number, and on
//! Windows holding a child's whole tree in a job.

pub(crate) mod command_output;
#[cfg(windows)]
pub(crate) mod job;
pub(crate) mod no_console;
pub(crate) mod process_key;
#[cfg(unix)]
pub(crate) mod signal;
pub(crate) mod working_dir;
