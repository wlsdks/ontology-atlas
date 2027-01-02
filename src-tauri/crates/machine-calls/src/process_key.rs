//! A process named by its number together with the time the kernel says it started. The number
//! alone names nothing for long: the system hands it to the next process once this one is gone,
//! so every act reads the start time again and refuses a number that now belongs to another.
//!
//! A key comes from a child this program started, from a listing, or from a start that was written down and is
//! compared once more ([`ProcessKey::found_again`]), never from a bare number:
//!
//! ```
//! let started = machine_calls::process_key::StartTime::of(std::process::id());
//! ```
//! ```compile_fail,E0451
//! let started = machine_calls::process_key::StartTime::of(std::process::id()).unwrap();
//! let key = machine_calls::process_key::ProcessKey { pid: std::process::id(), started };
//! ```

use std::fmt;
#[cfg(unix)]
use std::io;
use std::process::Child;

#[cfg(unix)]
use crate::signal::{self, Signal};

/// When a process started, in the kernel's own unit: microseconds since the Unix epoch on
/// macOS, clock ticks since boot on Linux, 100 ns intervals since 1601 on Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct StartTime(u64);

impl StartTime {
    #[cfg(unix)]
    pub const fn in_its_own_unit(self) -> u64 {
        self.0
    }

    /// Whole seconds since the Unix epoch, to compare with a start a lock reason wrote down.
    pub fn unix_seconds(self) -> Option<i64> {
        kernel::unix_seconds(self.0)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ProcessKey {
    pid: u32,
    started: StartTime,
}

/// Why no key could be read for a number.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KeyError {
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

/// Why an act on a key reached no process. Only Unix acts on a number; Windows ends a child's
/// tree through the job that holds it (`job`).
#[cfg(unix)]
#[derive(Debug)]
pub enum ActError {
    /// The process ended and no process holds its number.
    Gone,
    /// Another process holds the number now: nothing was signalled.
    Reused,
    /// The number's start time could not be read, so nothing proves it is the same process.
    Unreadable,
    /// The system refused the act on the verified process.
    Refused(io::Error),
}

#[cfg(unix)]
impl fmt::Display for ActError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Gone => KeyError::Gone.fmt(f),
            Self::Reused => f.write_str("another process now holds the number"),
            Self::Unreadable => KeyError::Unreadable.fmt(f),
            Self::Refused(error) => error.fmt(f),
        }
    }
}

#[cfg(unix)]
impl std::error::Error for ActError {}

#[cfg(unix)]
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

impl StartTime {
    /// When the process with this number now started. Only for observing, such as a lock's
    /// holder: an act takes a [`ProcessKey`], and none is made of this.
    pub fn of(pid: u32) -> Result<Self, KeyError> {
        kernel::start_of(pid)
    }

    #[cfg(target_os = "macos")]
    pub(crate) const fn of_bsd_info(record: &libc::proc_bsdinfo) -> Self {
        Self(record.pbi_start_tvsec * kernel::MICROS_PER_SEC + record.pbi_start_tvusec)
    }

    #[cfg(target_os = "linux")]
    pub(crate) const fn of_ticks(ticks: u64) -> Self {
        Self(ticks)
    }
}

impl ProcessKey {
    /// The key of a child this process spawned and has not waited for. Until that wait the
    /// system keeps the child's number, even once the child has exited, so the start read here
    /// is the child's own. A child that was waited for has no key: its number may be another
    /// program's.
    pub fn of_child(child: &Child) -> Result<Self, KeyError> {
        let pid = child.id();
        #[cfg(unix)]
        signal::exit_of_own_child(pid).map_err(|_| KeyError::Gone)?;
        Ok(Self {
            pid,
            started: kernel::start_of(pid)?,
        })
    }

    /// The key of the process a handle names, which keeps its number for as long as it is open.
    #[cfg(windows)]
    pub fn of_handle(process: std::os::windows::io::BorrowedHandle<'_>) -> std::io::Result<Self> {
        let (pid, created) = crate::windows::number_and_creation(process)?;
        Ok(Self {
            pid,
            started: StartTime(created),
        })
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    pub(crate) const fn of_record(pid: u32, started: StartTime) -> Self {
        Self { pid, started }
    }

    pub const fn started(self) -> StartTime {
        self.started
    }

    /// Its number and its start in the kernel's own unit, for the next run of Atlas on this start of the computer.
    #[cfg(unix)]
    pub const fn to_be_found_again(self) -> (u32, u64) {
        (self.pid, self.started.0)
    }

    /// The process that [`Self::to_be_found_again`] named, where it still runs.
    #[cfg(unix)]
    pub fn found_again((pid, started): (u32, u64)) -> Result<Self, ActError> {
        let key = Self {
            pid,
            started: StartTime(started),
        };
        key.verify().map(|()| key)
    }

    pub const fn pid(self) -> u32 {
        self.pid
    }

    /// Whether the number still names this process.
    #[cfg(unix)]
    pub fn verify(self) -> Result<(), ActError> {
        if kernel::start_of(self.pid)? == self.started {
            Ok(())
        } else {
            Err(ActError::Reused)
        }
    }

    #[cfg(unix)]
    pub fn is_running(self) -> bool {
        self.verify().is_ok()
    }

    /// Sends `signal` to this one process. Linux signals through a `pidfd` opened before the
    /// start time is compared, so the signal reaches the compared process or none. macOS, and a
    /// Linux whose kernel or sandbox refuses `pidfd_open`, compare and signal in two calls: a
    /// reuse of the number in the instructions between them is not preventable there.
    #[cfg(unix)]
    pub fn signal(self, signal: Signal) -> Result<(), ActError> {
        kernel::signal_verified(self, signal)
    }

    /// Sends `signal` to the process group this process leads: the key is compared, then the
    /// group is signalled by its number, on Linux as on macOS, since no `pidfd` call signals a
    /// group before Linux 6.9 and `rustix` offers none. A group's number passes to no new
    /// process while the group has a member, its leader included until that leader is waited
    /// for. So a leader that is gone still lets its group be signalled, and a leader whose number
    /// another process holds means the group is gone too. The one window left lies between the
    /// compare and the signal: if in it the leader exits and is waited for, every other member
    /// ends, and a new process takes the number and makes itself a group leader, the signal
    /// reaches that new group.
    #[cfg(unix)]
    pub fn signal_group(self, signal: Signal) -> Result<(), ActError> {
        match self.verify() {
            Ok(()) | Err(ActError::Gone) => Ok(signal::signal_group(self.pid, signal)?),
            Err(other) => Err(other),
        }
    }

    /// Signal 0 to the group this process leads: whether a member is left that this one may signal.
    /// It sends nothing, so it asks about the number as it is now.
    #[cfg(unix)]
    pub fn probe_group(self) -> io::Result<()> {
        signal::probe_group(self.pid)
    }

    #[cfg(any(test, feature = "test-hooks"))]
    pub const fn fixture(pid: u32) -> Self {
        Self::fixture_started(pid, 0)
    }

    /// `started` in the kernel's own unit.
    #[cfg(any(test, feature = "test-hooks"))]
    pub const fn fixture_started(pid: u32, started: u64) -> Self {
        Self {
            pid,
            started: StartTime(started),
        }
    }
}

#[cfg(target_os = "macos")]
mod kernel {
    use super::{ActError, KeyError, ProcessKey, Signal, StartTime, signal};

    pub(super) const MICROS_PER_SEC: u64 = 1_000_000;

    pub(super) fn start_of(pid: u32) -> Result<StartTime, KeyError> {
        record_of(pid).map(|record| StartTime::of_bsd_info(&record))
    }

    fn record_of(pid: u32) -> Result<libc::proc_bsdinfo, KeyError> {
        signal::pid(pid).map_err(|_| KeyError::Gone)?;
        if let Some(record) = crate::macos::processes::bsd_info_including_exited(pid) {
            return Ok(record);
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
    use crate::proc_stat;
    use rustix::io::Errno;
    use rustix::process::{PidfdFlags, pidfd_open, pidfd_send_signal};

    pub(super) fn start_of(pid: u32) -> Result<StartTime, KeyError> {
        signal::pid(pid).map_err(|_| KeyError::Gone)?;
        let line = crate::linux::stat_line(pid).map_err(|error| {
            if error.kind() == std::io::ErrorKind::NotFound
                || error.raw_os_error() == Some(libc::ESRCH)
            {
                KeyError::Gone
            } else {
                KeyError::Unreadable
            }
        })?;
        proc_stat::parse(&line)
            .map(|stat| StartTime::of_ticks(stat.start_ticks))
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

    /// A kernel before 5.3 has no `pidfd_open` (`ENOSYS`), and a seccomp filter that blocks it
    /// answers `EPERM`, which the call never gives otherwise; there the compare and the signal
    /// are two calls, as on macOS.
    pub(super) fn signal_verified(key: ProcessKey, signal: Signal) -> Result<(), ActError> {
        let pid = signal::pid(key.pid)?;
        let pinned = match pidfd_open(pid, PidfdFlags::empty()) {
            Ok(fd) => Some(fd),
            Err(Errno::NOSYS | Errno::PERM) => None,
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
    use crate::windows::{OpenRefusal, ProcessHandle};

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

#[cfg(unix)]
#[cfg(test)]
mod tests {
    use super::{ActError, KeyError, ProcessKey, StartTime};
    use crate::signal::{self, Signal};
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::Duration;

    #[test]
    fn a_key_whose_start_time_differs_from_the_live_process_is_refused_before_any_signal() {
        let mut child = Command::new("sleep")
            .arg("30")
            .process_group(0)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("the stand-in starts");
        let key = ProcessKey::of_child(&child).expect("a child's own start is readable");
        let earlier = ProcessKey {
            pid: key.pid,
            started: StartTime(key.started.0 - 1),
        };
        assert!(matches!(
            earlier.signal(Signal::KILL),
            Err(ActError::Reused)
        ));
        assert!(matches!(
            earlier.signal_group(Signal::KILL),
            Err(ActError::Reused)
        ));
        std::thread::sleep(Duration::from_millis(200));
        let survived = child.try_wait().expect("the child can be asked").is_none();

        key.signal(Signal::KILL)
            .expect("the true key reaches the child");
        let _ = child.wait();
        assert!(
            survived,
            "a key with another start time reached the process"
        );
        assert!(matches!(
            key.verify(),
            Err(ActError::Gone | ActError::Reused)
        ));
    }

    #[test]
    fn a_child_has_a_key_until_it_is_collected() {
        let mut child = Command::new("sleep")
            .arg("30")
            .process_group(0)
            .spawn()
            .expect("the stand-in starts");
        let running = ProcessKey::of_child(&child).expect("a child's own start is readable");
        signal::kill_group(&child);
        while signal::exit_uncollected(&child)
            .expect("it is asked")
            .is_none()
        {
            std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(
            ProcessKey::of_child(&child).ok(),
            Some(running),
            "an exited child still holds its number"
        );
        child.wait().expect("it is collected");
        assert!(matches!(ProcessKey::of_child(&child), Err(KeyError::Gone)));
        for stranger in [std::process::id(), std::os::unix::process::parent_id()] {
            assert!(
                signal::exit_of_own_child(stranger).is_err(),
                "[R-LIFE-6] {stranger} is no child of this program"
            );
        }
    }
}
