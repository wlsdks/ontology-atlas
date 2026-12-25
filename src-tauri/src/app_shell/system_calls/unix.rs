//! A Unix call with no safe form, for tests alone: `Command` can hold a start only in `pre_exec`.

#[cfg(test)]
mod held_start_tests;

use std::os::unix::process::CommandExt;
use std::process::Command;

/// The child `command` starts waits `time` before `exec`, and `spawn` waits with it: a start the
/// system holds, which no test can ask the system for.
pub(crate) fn hold_start(command: &mut Command, time: std::time::Duration) {
    // SAFETY: the closure runs in the forked child before `exec` and only sleeps, which is
    // async-signal-safe; it allocates nothing and takes no lock.
    unsafe {
        command.pre_exec(move || {
            std::thread::sleep(time);
            Ok(())
        });
    }
}
