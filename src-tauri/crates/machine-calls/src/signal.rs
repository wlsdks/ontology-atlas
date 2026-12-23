//! Signals to a process group, and signal 0 to ask whether a process or group exists, through
//! `rustix`'s safe `kill`. Outside this crate a process is signalled only through its
//! [`ProcessKey`](super::process_key::ProcessKey), and a child's group also through the `Child`, which
//! holds the number until it is collected; never by a number:
//!
//! ```
//! let end = |child: &std::process::Child| machine_calls::signal::kill_group(child);
//! ```
//! ```compile_fail,E0308
//! let end = |child: &std::process::Child| machine_calls::signal::kill_group(child.id());
//! ```
//!
//! A pid that is zero or does not fit a `pid_t` names no process: it is refused with `ESRCH` instead
//! of turning into `kill(0, ..)` (this process's own group) or a negative group number.

use rustix::io::Errno;
use rustix::process::{Pid, WaitId, WaitIdOptions};
use std::io;
use std::process::Child;
use std::time::{Duration, Instant};

pub use rustix::process::Signal;

pub(crate) fn pid(raw: u32) -> io::Result<Pid> {
    i32::try_from(raw)
        .ok()
        .and_then(Pid::from_raw)
        .ok_or_else(|| Errno::SRCH.into())
}

/// How a child ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    /// It returned this code.
    Code(i32),
    /// A signal ended it.
    Signalled,
}

/// How `child` ended, read without collecting it, or `None` while it runs. Until
/// `Child::wait` the exited child keeps its number, and the group it leads keeps that number
/// too, so a signal to its group after this reaches no process that took the number since;
/// `Child::try_wait` would collect it and let the number go.
pub fn exit_uncollected(child: &Child) -> io::Result<Option<Exit>> {
    exit_of_own_child(child.id())
}

/// An error says that `raw` is no child of this program, or one it has collected: its number may be
/// another program's.
pub(crate) fn exit_of_own_child(raw: u32) -> io::Result<Option<Exit>> {
    let status = rustix::process::waitid(
        WaitId::Pid(pid(raw)?),
        WaitIdOptions::EXITED | WaitIdOptions::NOHANG | WaitIdOptions::NOWAIT,
    )?;
    Ok(status.map(|status| status.exit_status().map_or(Exit::Signalled, Exit::Code)))
}

/// Waits until `child` has exited, without collecting it, so its number and its group's stay its own
/// until `Child::wait`, as [`exit_uncollected`] reads it.
pub fn wait_uncollected(child: &Child) -> io::Result<()> {
    let child = pid(child.id())?;
    rustix::io::retry_on_intr(|| {
        rustix::process::waitid(
            WaitId::Pid(child),
            WaitIdOptions::EXITED | WaitIdOptions::NOWAIT,
        )
    })?;
    Ok(())
}

/// Sends `signal` to every process in the group `group`.
pub(crate) fn signal_group(group: u32, signal: Signal) -> io::Result<()> {
    rustix::process::kill_process_group(pid(group)?, signal).map_err(io::Error::from)
}

/// Ends every process of the group `leader` leads at once, for a read that holds nothing worth
/// saving. A collected `leader` signals nothing, since its number may be another program's; the
/// group may be empty by then, which is no failure.
pub fn kill_group(leader: &Child) {
    kill_group_of_own_child(leader.id());
}

/// [`kill_group`] for a child started through another library, such as `tokio`, and named by its
/// number. The system is asked whether it is an uncollected child, and nothing else of it is read, so
/// a refused process record keeps no group alive.
pub fn kill_group_of_own_child(leader: u32) {
    if exit_of_own_child(leader).is_ok() {
        let _ = signal_group(leader, Signal::KILL);
    }
}

/// How long [`end_group`] leaves a group to end by itself: a `git` told to end removes its locks and
/// a hook puts back what it moved, in milliseconds even on a busy computer.
pub const GROUP_END_WAIT: Duration = Duration::from_secs(5);

/// Ends every process of the group `leader` leads: `TERM`, up to `wait` for the group to empty,
/// then `KILL` for what is left: a process that does not listen, or one that was just being started
/// and so was not reached. `TERM` goes out once, since a second one can cut a clean-up short. `KILL`
/// alone would leave the lock files of a `git` on disk, and every later `git` would refuse to run
/// beside them. A collected `leader` signals nothing.
pub fn end_group(leader: &mut Child, wait: Duration) {
    if exit_uncollected(leader).is_err() {
        return;
    }
    let _ = signal_group(leader.id(), Signal::TERM);
    outwait_group(leader, wait);
}

/// The rest of [`end_group`], for a group that has had its `TERM`.
pub fn outwait_group(leader: &mut Child, wait: Duration) {
    if exit_uncollected(leader).is_err() {
        return;
    }
    let group = leader.id();
    let until = Instant::now() + wait;
    // An error says that no process is left which this one may signal.
    while probe_group(group).is_ok() {
        if Instant::now() >= until {
            let _ = signal_group(group, Signal::KILL);
            return;
        }
        std::thread::sleep(Duration::from_millis(5));
        // Linux counts an exited leader as a member until it is collected. Its number stays the
        // group's own while a member is left. macOS counts it out, so there it keeps its number.
        #[cfg(not(target_os = "macos"))]
        let _ = leader.try_wait();
    }
}

/// Signal 0: whether `pid` exists and may be signalled. `EPERM` means it exists but belongs
/// to someone else.
#[cfg(any(target_os = "macos", test, feature = "test-hooks"))]
pub(crate) fn probe_process(raw: u32) -> io::Result<()> {
    rustix::process::test_kill_process(pid(raw)?).map_err(io::Error::from)
}

/// Signal 0 to a whole group.
pub(crate) fn probe_group(group: u32) -> io::Result<()> {
    rustix::process::test_kill_process_group(pid(group)?).map_err(io::Error::from)
}

/// True when `pid` exists and this process may signal it.
#[cfg(any(test, feature = "test-hooks"))]
pub fn process_is_signallable(raw: u32) -> bool {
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

    /// `script` as the leader of a group of its own, once it has said it is ready.
    fn group_of(script: &str) -> Child {
        use std::io::Read;
        use std::os::unix::process::CommandExt;
        let mut leader = std::process::Command::new("/bin/sh")
            .args(["-c", script])
            .process_group(0)
            .stdout(std::process::Stdio::piped())
            .spawn()
            .expect("the shell starts");
        let mut ready = [0; 1];
        let mut said = leader.stdout.take().expect("piped");
        said.read_exact(&mut ready).expect("the script is ready");
        leader
    }

    #[test]
    fn a_group_told_to_end_cleans_up_and_is_not_waited_for_past_that() {
        let folder = tempfile::tempdir().expect("folder");
        let lock = folder.path().join("lock");
        std::fs::write(&lock, "").expect("file");
        let mut leader = group_of(&format!(
            "trap 'rm \"{}\"; exit' TERM; echo r; while :; do sleep 0.05; done",
            lock.display()
        ));
        let group = leader.id();
        let started = Instant::now();

        end_group(&mut leader, Duration::from_secs(60));

        assert!(!lock.exists(), "the group was killed before it cleaned up");
        assert!(started.elapsed() < Duration::from_secs(30));
        let _ = leader.wait();
        assert!(probe_group(group).is_err());
    }

    /// The leader ends at once; a program it started does not hear `TERM`.
    #[test]
    fn a_member_that_does_not_end_is_killed_after_the_wait() {
        let mut leader =
            group_of("(trap '' TERM; echo r; while :; do sleep 0.05; done) & sleep 60");
        let group = leader.id();

        end_group(&mut leader, Duration::from_millis(300));

        let _ = leader.wait();
        let killed = Instant::now();
        while probe_group(group).is_ok() {
            assert!(
                killed.elapsed() < Duration::from_secs(10),
                "a member outlived its group"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// The member left behind keeps the group's number, so a signal sent anyway would reach it.
    #[test]
    fn a_collected_leader_signals_nothing() {
        let mut leader = group_of("sleep 30 & echo r");
        let group = leader.id();
        leader.wait().expect("it is collected");
        for (name, end) in [
            (
                "kill_group",
                (|leader| kill_group(leader)) as fn(&mut Child),
            ),
            ("end_group", |leader| end_group(leader, Duration::ZERO)),
            ("outwait_group", |leader| {
                outwait_group(leader, Duration::ZERO);
            }),
        ] {
            end(&mut leader);
            std::thread::sleep(Duration::from_millis(200));
            assert!(
                probe_group(group).is_ok(),
                "[R-LIFE-6] {name} signalled the number of a child that was collected"
            );
        }
        signal_group(group, Signal::KILL).expect("the member ends");
    }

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
