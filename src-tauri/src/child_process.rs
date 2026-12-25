//! Child processes the app spawns. `machine-calls` hides their console, captures their output, signals
//! them and holds their trees.

pub(crate) use machine_calls::command_output;

#[cfg(all(test, unix))]
mod held_start_tests;
#[cfg(test)]
mod no_console;
