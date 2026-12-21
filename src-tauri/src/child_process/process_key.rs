//! A process named by its number together with the time the kernel says it started. The number
//! alone names nothing for long: the system hands it to the next process once this one is gone,
//! so every act reads the start time again and refuses a number that now belongs to another.

use std::fmt;
#[cfg(unix)]
use std::io;
use std::process::Child;

#[cfg(unix)]
use crate::child_process::signal::{self, Signal};

/// When a process started, in the kernel's own unit: microseconds since the Unix epoch on
/// macOS, clock ticks since boot on Linux, 100 ns intervals since 1601 on Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct StartTime(u64);

impl StartTime {
    /// Whole seconds since the Unix epoch, to compare with a start a lock reason wrote down.
    pub(crate) fn unix_seconds(self) -> Option<i64> {
        kernel::unix_seconds(self.0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct ProcessKey {
    pid: u32,
    started: StartTime,
}

/// Why no key could be read for a number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KeyError {
    /// No process has the number.
    Gone,
    /// A process has it, but Atlas may not read when it started.
    Unreadable,
}

impl fmt::Display for KeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Gone => "the process has ended",
            Self::Unreadable => "the process start time could not be read",
        })
    }
}

/// Why an act on a key reached no process.
#[derive(Debug)]
pub(crate) enum ActError {
    /// The process ended and no process holds its number.
    Gone,
    /// Another process holds the number now: nothing was signalled.
    Reused,
    /// The number's start time could not be read, so nothing proves it is the same process.
    Unreadable,
    /// The system refused the act on the verified process.
    #[cfg(unix)]
    Refused(io::Error),
}

impl fmt::Display for ActError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Gone => KeyError::Gone.fmt(f),
            Self::Reused => f.write_str("another process now holds the number"),
            Self::Unreadable => KeyError::Unreadable.fmt(f),
            #[cfg(unix)]
            Self::Refused(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for ActError {}

impl From<KeyError> for ActError {
    fn from(error: KeyError) -> Self {
        match error {
            KeyError::Gone => Self::Gone,
            KeyError::Unreadable => Self::Unreadable,
        }
    }
}

#[cfg(unix)]
impl From<io::Error> for ActError {
    fn from(error: io::Error) -> Self {
        if error.raw_os_error() == Some(libc::ESRCH) {
            Self::Gone
        } else {
            Self::Refused(error)
        }
    }
}

#[cfg(unix)]
impl From<rustix::io::Errno> for ActError {
    fn from(errno: rustix::io::Errno) -> Self {
        io::Error::from(errno).into()
    }
}

impl ProcessKey {
    /// The key the process with this number has now. Only for observing: an act takes a key
    /// read when the process was first seen, so a reuse in between is refused.
    pub(crate) fn read(pid: u32) -> Result<Self, KeyError> {
        Ok(Self {
            pid,
            started: kernel::start_of(pid)?,
        })
    }

    /// The key of a child this process spawned and has not waited for: until that wait the
    /// system keeps the child's number, so the start read here is the child's own. On macOS a
    /// child that has already exited answers `Unreadable`; [`UnwaitedChild`] still reaches it.
    pub(crate) fn of_child(child: &Child) -> Result<Self, KeyError> {
        Self::read(child.id())
    }

    pub(crate) const fn pid(self) -> u32 {
        self.pid
    }

    pub(crate) const fn started(self) -> StartTime {
        self.started
    }

    /// Whether the number still names this process.
    #[cfg(unix)]
    pub(crate) fn verify(self) -> Result<(), ActError> {
        if kernel::start_of(self.pid)? == self.started {
            Ok(())
        } else {
            Err(ActError::Reused)
        }
    }

    #[cfg(unix)]
    pub(crate) fn is_running(self) -> bool {
        self.verify().is_ok()
    }

    /// Sends `signal` to this one process. Linux signals through a `pidfd` opened before the
    /// start time is compared, so the signal reaches the compared process or none. Elsewhere a
    /// reuse in the instructions between the compare and the signal is not preventable for a
    /// process that is not this one's child.
    #[cfg(unix)]
    pub(crate) fn signal(self, signal: Signal) -> Result<(), ActError> {
        kernel::signal_verified(self, signal)
    }

    /// Sends `signal` to the process group this process leads. The group may outlive its leader;
    /// while one member lives the system gives the group's number to no new process, so a
    /// leader that is gone still lets the group be signalled, and a leader whose number another
    /// process holds means the group is gone too.
    #[cfg(unix)]
    pub(crate) fn signal_group(self, signal: Signal) -> Result<(), ActError> {
        match self.verify() {
            Ok(()) | Err(ActError::Gone) => Ok(signal::signal_group(self.pid, signal)?),
            Err(other) => Err(other),
        }
    }

    #[cfg(test)]
    pub(crate) const fn fixture(pid: u32) -> Self {
        Self {
            pid,
            started: StartTime(0),
        }
    }
}

/// A child this process spawned and has not waited for. Until that wait the system keeps the
/// child's number for it, even once it has exited, so the number names the child alone.
#[derive(Clone, Copy)]
pub(crate) struct UnwaitedChild<'a>(&'a Child);

impl<'a> UnwaitedChild<'a> {
    /// `child` must not have been waited for: the wait gives its number back to the system.
    pub(crate) const fn new(child: &'a Child) -> Self {
        Self(child)
    }
}

/// A process an act may reach knowing its number has passed to no other process.
pub(crate) trait ProcessTarget: Copy {
    fn pid(self) -> u32;

    #[cfg(unix)]
    fn signal(self, signal: Signal) -> Result<(), ActError>;

    #[cfg(unix)]
    fn signal_group(self, signal: Signal) -> Result<(), ActError>;

    #[cfg(unix)]
    fn is_running(self) -> bool;

    /// Holds the process until the answer is dropped, so its number passes to no other process
    /// while it is acted on.
    #[cfg(windows)]
    fn hold(self) -> Result<Held, ActError>;
}

/// A verified process kept open until this is dropped; `None` for a child, which the standard
/// library's own handle keeps open.
#[cfg(windows)]
pub(crate) struct Held {
    _handle: Option<crate::system_calls::windows::ProcessHandle>,
}

impl ProcessTarget for ProcessKey {
    fn pid(self) -> u32 {
        self.pid
    }

    #[cfg(unix)]
    fn signal(self, signal: Signal) -> Result<(), ActError> {
        Self::signal(self, signal)
    }

    #[cfg(unix)]
    fn signal_group(self, signal: Signal) -> Result<(), ActError> {
        Self::signal_group(self, signal)
    }

    #[cfg(unix)]
    fn is_running(self) -> bool {
        Self::is_running(self)
    }

    /// Opens the process and compares its creation time on the open handle.
    #[cfg(windows)]
    fn hold(self) -> Result<Held, ActError> {
        use crate::system_calls::windows::{OpenRefusal, ProcessHandle};
        let handle = ProcessHandle::open_query(self.pid).map_err(|refusal| match refusal {
            OpenRefusal::Gone => ActError::Gone,
            OpenRefusal::Denied => ActError::Unreadable,
        })?;
        let created = handle.creation_time().map_err(|_| ActError::Unreadable)?;
        if StartTime(created) == self.started {
            Ok(Held {
                _handle: Some(handle),
            })
        } else {
            Err(ActError::Reused)
        }
    }
}

impl ProcessTarget for UnwaitedChild<'_> {
    fn pid(self) -> u32 {
        self.0.id()
    }

    #[cfg(unix)]
    fn signal(self, signal: Signal) -> Result<(), ActError> {
        Ok(rustix::process::kill_process(
            signal::pid(self.0.id())?,
            signal,
        )?)
    }

    #[cfg(unix)]
    fn signal_group(self, signal: Signal) -> Result<(), ActError> {
        Ok(signal::signal_group(self.0.id(), signal)?)
    }

    #[cfg(unix)]
    fn is_running(self) -> bool {
        signal::probe_process(self.0.id()).is_ok()
    }

    #[cfg(windows)]
    fn hold(self) -> Result<Held, ActError> {
        Ok(Held { _handle: None })
    }
}

#[cfg(target_os = "macos")]
mod kernel {
    use super::{ActError, KeyError, ProcessKey, Signal, StartTime, signal};

    const MICROS_PER_SEC: u64 = 1_000_000;

    pub(super) fn start_of(pid: u32) -> Result<StartTime, KeyError> {
        let raw = libc::pid_t::try_from(pid)
            .ok()
            .filter(|raw| *raw > 0)
            .ok_or(KeyError::Gone)?;
        if let Some(info) = crate::system_calls::macos::processes::bsd_info(raw) {
            return Ok(StartTime(
                info.pbi_start_tvsec * MICROS_PER_SEC + info.pbi_start_tvusec,
            ));
        }
        match signal::probe_process(pid) {
            Ok(()) => Err(KeyError::Unreadable),
            Err(error) if error.raw_os_error() == Some(libc::EPERM) => Err(KeyError::Unreadable),
            Err(_) => Err(KeyError::Gone),
        }
    }

    pub(super) fn unix_seconds(micros: u64) -> Option<i64> {
        i64::try_from(micros / MICROS_PER_SEC).ok()
    }

    pub(super) fn signal_verified(key: ProcessKey, signal: Signal) -> Result<(), ActError> {
        key.verify()?;
        Ok(rustix::process::kill_process(
            signal::pid(key.pid)?,
            signal,
        )?)
    }
}

#[cfg(target_os = "linux")]
mod kernel {
    use super::{ActError, KeyError, ProcessKey, Signal, StartTime, signal};
    use rustix::io::Errno;
    use rustix::process::{PidfdFlags, pidfd_open, pidfd_send_signal};

    /// `starttime` is field 22 of `/proc/<pid>/stat`; the fields after `comm`'s closing
    /// parenthesis begin at field 3.
    const START_FIELD_AFTER_COMM: usize = 22 - 3;

    pub(super) fn start_of(pid: u32) -> Result<StartTime, KeyError> {
        if signal::pid(pid).is_err() {
            return Err(KeyError::Gone);
        }
        let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound
                || error.raw_os_error() == Some(libc::ESRCH)
            {
                KeyError::Gone
            } else {
                KeyError::Unreadable
            }
        })?;
        stat.rsplit_once(')')
            .and_then(|(_, fields)| fields.split_whitespace().nth(START_FIELD_AFTER_COMM))
            .and_then(|ticks| ticks.parse().ok())
            .map(StartTime)
            .ok_or(KeyError::Unreadable)
    }

    pub(super) fn unix_seconds(ticks: u64) -> Option<i64> {
        let boot: i64 = std::fs::read_to_string("/proc/stat")
            .ok()?
            .lines()
            .find_map(|line| line.strip_prefix("btime "))?
            .trim()
            .parse()
            .ok()?;
        let per_second = rustix::param::clock_ticks_per_second();
        let seconds = i64::try_from(ticks.checked_div(per_second)?).ok()?;
        boot.checked_add(seconds)
    }

    /// A kernel before 5.3 has no `pidfd_open`; there the compare and the signal are two calls,
    /// as on macOS.
    pub(super) fn signal_verified(key: ProcessKey, signal: Signal) -> Result<(), ActError> {
        let pid = signal::pid(key.pid)?;
        let pinned = match pidfd_open(pid, PidfdFlags::empty()) {
            Ok(fd) => Some(fd),
            Err(Errno::NOSYS) => None,
            Err(errno) => return Err(errno.into()),
        };
        key.verify()?;
        match pinned {
            Some(fd) => pidfd_send_signal(fd, signal)?,
            None => rustix::process::kill_process(pid, signal)?,
        }
        Ok(())
    }
}

#[cfg(windows)]
mod kernel {
    use super::{KeyError, StartTime};
    use crate::system_calls::windows::{OpenRefusal, ProcessHandle};

    /// Seconds from 1601-01-01, where FILETIME counts from, to 1970-01-01.
    const FILETIME_TO_UNIX_SECS: i64 = 11_644_473_600;
    const FILETIME_TICKS_PER_SEC: u64 = 10_000_000;

    pub(super) fn start_of(pid: u32) -> Result<StartTime, KeyError> {
        let handle = ProcessHandle::open_query(pid).map_err(|refusal| match refusal {
            OpenRefusal::Gone => KeyError::Gone,
            OpenRefusal::Denied => KeyError::Unreadable,
        })?;
        handle
            .creation_time()
            .map(StartTime)
            .map_err(|_| KeyError::Unreadable)
    }

    pub(super) fn unix_seconds(ticks: u64) -> Option<i64> {
        i64::try_from(ticks / FILETIME_TICKS_PER_SEC)
            .ok()?
            .checked_sub(FILETIME_TO_UNIX_SECS)
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
mod kernel {
    #[cfg(unix)]
    use super::{ActError, ProcessKey, Signal};
    use super::{KeyError, StartTime};

    pub(super) fn start_of(_pid: u32) -> Result<StartTime, KeyError> {
        Err(KeyError::Unreadable)
    }

    pub(super) fn unix_seconds(_raw: u64) -> Option<i64> {
        None
    }

    #[cfg(unix)]
    pub(super) fn signal_verified(key: ProcessKey, _signal: Signal) -> Result<(), ActError> {
        key.verify()
    }
}

#[cfg(test)]
mod tests {
    use super::{ActError, ProcessKey, StartTime};
    use std::process::{Command, Stdio};
    use std::time::Duration;

    fn long_running_child() -> std::process::Child {
        #[cfg(unix)]
        let mut command = {
            use std::os::unix::process::CommandExt;
            let mut command = Command::new("sleep");
            command.arg("30").process_group(0);
            command
        };
        #[cfg(windows)]
        let mut command = {
            let mut command = Command::new("ping");
            command.args(["-n", "30", "127.0.0.1"]);
            command
        };
        command
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the stand-in starts")
    }

    #[test]
    fn a_key_whose_start_time_differs_from_the_live_process_is_refused_before_any_signal() {
        let mut child = long_running_child();
        let key = ProcessKey::of_child(&child).expect("a child's own start is readable");
        let earlier = ProcessKey {
            pid: key.pid,
            started: StartTime(key.started.0 - 1),
        };
        #[cfg(unix)]
        {
            use crate::child_process::signal::Signal;
            assert!(matches!(
                earlier.signal(Signal::KILL),
                Err(ActError::Reused)
            ));
            assert!(matches!(
                earlier.signal_group(Signal::KILL),
                Err(ActError::Reused)
            ));
        }
        #[cfg(windows)]
        assert!(matches!(
            super::ProcessTarget::hold(earlier),
            Err(ActError::Reused)
        ));
        std::thread::sleep(Duration::from_millis(200));
        let survived = child.try_wait().expect("the child can be asked").is_none();

        #[cfg(unix)]
        key.signal(crate::child_process::signal::Signal::KILL)
            .expect("the true key reaches the child");
        #[cfg(windows)]
        {
            let _held = super::ProcessTarget::hold(key).expect("the true key opens the child");
            let _ = child.kill();
        }
        let _ = child.wait();
        assert!(
            survived,
            "a key with another start time reached the process"
        );
        #[cfg(unix)]
        assert!(matches!(
            key.verify(),
            Err(ActError::Gone | ActError::Reused)
        ));
    }
}
