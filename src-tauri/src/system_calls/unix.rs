//! Unix calls with no safe form: handing a child process a descriptor under a fixed number.
//! `Command` has no stable safe way to map a descriptor, so it is done in `pre_exec`.

use std::fs::File;
use std::os::fd::AsRawFd;
use std::os::unix::process::CommandExt;
use std::process::Command;

/// The child `command` starts gets `file` as descriptor `target`, open across `exec`. The file
/// moves into the command, so it stays open for every spawn.
pub(crate) fn pass_descriptor_as(command: &mut Command, file: File, target: libc::c_int) {
    // SAFETY: the closure runs in the forked child before `exec` and calls only `dup2` and
    // `fcntl`, both async-signal-safe; it allocates nothing and takes no lock. `file` is owned
    // by the closure, so the descriptor it names is open for as long as the command can spawn.
    unsafe {
        command.pre_exec(move || {
            let source = file.as_raw_fd();
            if libc::dup2(source, target) < 0 || libc::fcntl(target, libc::F_SETFD, 0) < 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

/// The child `command` starts waits `time` before `exec`, and `spawn` waits with it: a start the
/// system holds, which no test can ask the system for.
#[cfg(test)]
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
