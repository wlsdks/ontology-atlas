//! Child processes the app spawns: hiding their console, capturing their output, choosing the
//! folder they start in, and naming a process by its key so no act reaches a reused number.

pub(crate) mod command_output;
pub(crate) mod no_console;
pub(crate) mod process_key;
#[cfg(unix)]
pub(crate) mod signal;
pub(crate) mod working_dir;
