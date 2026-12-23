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

/// Waits for the thread that reads a stream of a child whose tree has ended, up to a second: what is
/// left in the pipe takes far less. A program that left the tree may hold the stream open for as
/// long as it runs, and then the thread ends with that program and nobody waits for it.
pub(crate) fn join_reader(reader: &std::thread::JoinHandle<()>) {
    let until = std::time::Instant::now() + std::time::Duration::from_secs(1);
    while !reader.is_finished() && std::time::Instant::now() < until {
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
}
