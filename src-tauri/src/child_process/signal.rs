//! Signals to a process or a process group, through `rustix`'s safe `kill`. A pid that is zero
//! or does not fit a `pid_t` names no process: it is refused with `ESRCH` instead of turning
//! into `kill(0, ..)` (this process's own group) or a negative group number.

use rustix::io::Errno;
use rustix::process::Pid;
use std::io;

pub(crate) use rustix::process::Signal;

fn pid(raw: u32) -> io::Result<Pid> {
    i32::try_from(raw)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| Errno::SRCH.into())
}

/// Sends `signal` to the one process `pid`.
pub(crate) fn signal_process(raw: u32, signal: Signal) -> io::Result<()> {
    rustix::process::kill_process(pid(raw)?, signal).map_err(io::Error::from)
}

/// Sends `signal` to every process in the group `group`.
pub(crate) fn signal_group(group: u32, signal: Signal) -> io::Result<()> {
    rustix::process::kill_process_group(pid(group)?, signal).map_err(io::Error::from)
}

/// Signal 0: whether `pid` exists and may be signalled. `EPERM` means it exists but belongs
/// to someone else.
pub(crate) fn probe_process(raw: u32) -> io::Result<()> {
    rustix::process::test_kill_process(pid(raw)?).map_err(io::Error::from)
}

/// Signal 0 to a whole group.
pub(crate) fn probe_group(group: u32) -> io::Result<()> {
    rustix::process::test_kill_process_group(pid(group)?).map_err(io::Error::from)
}

/// True when `pid` exists and this process may signal it.
pub(crate) fn process_is_signallable(raw: u32) -> bool {
    probe_process(raw).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pid_that_names_no_single_process_is_refused_before_any_signal() {
        for raw in [0, u32::MAX, i32::MAX as u32 + 1] {
            assert_eq!(
                probe_process(raw).map_err(|error| error.raw_os_error()),
                Err(Some(libc::ESRCH)),
                "{raw}"
            );
            assert_eq!(
                signal_group(raw, Signal::KILL).map_err(|error| error.raw_os_error()),
                Err(Some(libc::ESRCH)),
                "{raw}"
            );
        }
        assert!(process_is_signallable(std::process::id()));
    }
}
