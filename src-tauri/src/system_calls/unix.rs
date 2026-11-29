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

/// CPU milliseconds (user plus system) of this process, or of its reaped children. Measuring
/// tests only: `rustix` has no `getrusage`.
#[cfg(test)]
pub(crate) fn cpu_milliseconds(children: bool) -> f64 {
    let who = if children {
        libc::RUSAGE_CHILDREN
    } else {
        libc::RUSAGE_SELF
    };
    let mut usage = std::mem::MaybeUninit::<libc::rusage>::zeroed();
    // SAFETY: `usage` is one live `rusage` for the call to fill; `who` is a documented constant.
    let status = unsafe { libc::getrusage(who, usage.as_mut_ptr()) };
    if status != 0 {
        return f64::NAN;
    }
    // SAFETY: the call succeeded and filled the struct, which holds only integers.
    let usage = unsafe { usage.assume_init() };
    let time = |t: libc::timeval| t.tv_sec as f64 * 1000.0 + t.tv_usec as f64 / 1000.0;
    time(usage.ru_utime) + time(usage.ru_stime)
}
