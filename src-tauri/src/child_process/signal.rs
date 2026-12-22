//! Signals to a process group, and signal 0 to ask whether a process or group exists, through
//! `rustix`'s safe `kill`. One process is signalled only through its
//! [`ProcessKey`](super::process_key::ProcessKey), never by its number. A pid that is zero or
//! does not fit a `pid_t` names no process: it is refused with `ESRCH` instead of turning into
//! `kill(0, ..)` (this process's own group) or a negative group number.

use rustix::io::Errno;
use rustix::process::Pid;
#[cfg(target_os = "macos")]
use rustix::process::{WaitId, WaitIdOptions};
use std::io;
#[cfg(target_os = "macos")]
use std::process::Child;

pub(crate) use rustix::process::Signal;

pub(super) fn pid(raw: u32) -> io::Result<Pid> {
    i32::try_from(raw)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| Errno::SRCH.into())
}

/// How a child ended.
#[cfg(target_os = "macos")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Exit {
    /// It returned this code.
    Code(i32),
    /// A signal ended it.
    Signalled,
}

/// How `child` ended, read without collecting it, or `None` while it runs. Until
/// `Child::wait` the exited child keeps its number, and the group it leads keeps that number
/// too, so a signal to its group after this reaches no process that took the number since;
/// `Child::try_wait` would collect it and let the number go.
#[cfg(target_os = "macos")]
pub(crate) fn exit_uncollected(child: &Child) -> io::Result<Option<Exit>> {
    let status = rustix::process::waitid(
        WaitId::Pid(pid(child.id())?),
        WaitIdOptions::EXITED | WaitIdOptions::NOHANG | WaitIdOptions::NOWAIT,
    )?;
    Ok(status.map(|status| status.exit_status().map_or(Exit::Signalled, Exit::Code)))
}

/// Sends `signal` to every process in the group `group`.
pub(crate) fn signal_group(group: u32, signal: Signal) -> io::Result<()> {
    rustix::process::kill_process_group(pid(group)?, signal).map_err(io::Error::from)
}

/// Signal 0: whether `pid` exists and may be signalled. `EPERM` means it exists but belongs
/// to someone else.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn probe_process(raw: u32) -> io::Result<()> {
    rustix::process::test_kill_process(pid(raw)?).map_err(io::Error::from)
}

/// Signal 0 to a whole group.
pub(crate) fn probe_group(group: u32) -> io::Result<()> {
    rustix::process::test_kill_process_group(pid(group)?).map_err(io::Error::from)
}

/// True when `pid` exists and this process may signal it.
#[cfg(test)]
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

    #[cfg(target_os = "macos")]
    #[test]
    fn an_exit_read_without_collecting_leaves_the_child_and_its_number_held() {
        let mut child = std::process::Command::new("/bin/sh")
            .args(["-c", "exit 3"])
            .spawn()
            .expect("the shell starts");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        let exit = loop {
            if let Some(exit) = exit_uncollected(&child).expect("the child can be asked") {
                break exit;
            }
            assert!(
                std::time::Instant::now() < deadline,
                "the shell never exited"
            );
            std::thread::sleep(std::time::Duration::from_millis(10));
        };
        assert_eq!(exit, Exit::Code(3));
        assert!(
            process_is_signallable(child.id()),
            "the read collected the child and let its number go"
        );
        assert_eq!(child.wait().expect("still to be collected").code(), Some(3));
    }
}
