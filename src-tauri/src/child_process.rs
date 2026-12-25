//! Child processes the app spawns: hiding their console and choosing the folder they start in.
//! `machine-calls` captures their output, signals them and holds their trees.

pub(crate) use machine_calls::command_output;

#[cfg(all(test, unix))]
mod held_start_tests;
pub(crate) mod no_console;
pub(crate) mod working_dir;
