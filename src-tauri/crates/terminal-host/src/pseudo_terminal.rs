use std::ffi::{OsStr, OsString};
use std::fs::{File, OpenOptions};
use std::io::{self, Write as _};
use std::os::fd::OwnedFd;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::OpenOptionsExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use machine_calls::process_key::ProcessKey;
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use rustix::termios::{InputModes, OptionalActions, Winsize};

use crate::Size;
use crate::flow::Flow;

/// Atlas's side of a terminal: what the program draws is read here, and what is typed is written.
pub(crate) struct AtlasSide {
    pub(crate) file: File,
    /// The terminal's number in the system. It names this terminal only while `file` is open; after
    /// that the system gives it to the next one, which may be another app's.
    pub(crate) device: u32,
}

impl AtlasSide {
    /// The program the terminal was opened for heads it until its end.
    #[expect(
        clippy::unused_self,
        reason = "on Windows the program in front has a tree of its own"
    )]
    pub(crate) const fn root(&self, opened_for: ProcessKey) -> ProcessKey {
        opened_for
    }

    /// One that an Atlas before this opened.
    pub(crate) fn of(file: File) -> io::Result<Self> {
        let name = rustix::pty::ptsname(&file, Vec::new())?;
        let program_side = Path::new(OsStr::from_bytes(name.as_bytes()));
        let device = number(rustix::fs::stat(program_side)?.st_rdev)?;
        Ok(Self { file, device })
    }

    /// Whether the agent ended. The shell around it tells that here.
    #[expect(clippy::unused_self, reason = "Windows asks the program itself")]
    pub(crate) const fn has_left(&self) -> bool {
        false
    }

    /// Whether the program drew what was not read yet. What cannot be told counts as more.
    pub(crate) fn has_more_to_read(&self) -> bool {
        let mut looks = [PollFd::new(&self.file, PollFlags::IN)];
        poll(&mut looks, Some(&Timespec::default())) != Ok(0)
    }

    /// Types `key`, of one byte, which goes or does not.
    pub(crate) fn press(&self, _flow: &mut Flow, key: &str) -> bool {
        (&self.file).write(key.as_bytes()).is_ok()
    }
}

pub(crate) struct Started {
    pub(crate) atlas_side: AtlasSide,
    pub(crate) program: Child,
}

pub(crate) struct Start<'a> {
    pub(crate) program: &'a Path,
    /// The name the program finds itself under. A shell whose own starts with `-` is a login shell.
    pub(crate) called: OsString,
    pub(crate) arguments: Vec<&'a OsStr>,
    pub(crate) environment: Vec<(&'static str, OsString)>,
    pub(crate) folder: &'a Path,
    pub(crate) size: Size,
}

/// Starts a program at the head of a session of its own, in a new terminal.
pub(crate) fn start(start: Start<'_>) -> io::Result<Started> {
    // Opened as a file, so that it is never passed on: another program Atlas starts at this moment
    // would keep the terminal open.
    let atlas_side = OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NOCTTY | libc::O_NONBLOCK)
        .open("/dev/ptmx")?;
    rustix::pty::grantpt(&atlas_side)?;
    rustix::pty::unlockpt(&atlas_side)?;
    let name = rustix::pty::ptsname(&atlas_side, Vec::new())?;
    let program_side = OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NOCTTY)
        .open(PathBuf::from(OsStr::from_bytes(name.as_bytes())))?;
    erase_whole_characters(&program_side)?;
    resize(&atlas_side, start.size)?;
    let device = number_of(&program_side)?;

    let mut command = Command::new(start.program);
    command
        .arg0(start.called)
        .args(start.arguments)
        .env_clear()
        .envs(start.environment)
        .current_dir(start.folder)
        .stdin(Stdio::from(OwnedFd::from(program_side.try_clone()?)))
        .stdout(Stdio::from(OwnedFd::from(program_side.try_clone()?)))
        .stderr(Stdio::from(OwnedFd::from(program_side)));
    let highest = highest_descriptor()?;
    // SAFETY: the closure makes system calls only, each of which may be made between a fork and an
    // exec, and touches no memory another thread of Atlas could have held.
    unsafe {
        command.pre_exec(move || {
            as_if_newly_logged_in(highest);
            rustix::process::setsid()?;
            rustix::process::ioctl_tiocsctty(rustix::stdio::stdin())?;
            Ok(())
        });
    }
    let program = command.spawn()?;
    Ok(Started {
        atlas_side: AtlasSide {
            file: atlas_side,
            device,
        },
        program,
    })
}

/// The terminal's number as the process list gives it.
fn number_of(program_side: &File) -> io::Result<u32> {
    number(rustix::fs::fstat(program_side)?.st_rdev)
}

#[cfg(target_os = "macos")]
#[expect(clippy::unnecessary_wraps, reason = "on Linux it may be too large")]
const fn number(device: rustix::fs::Dev) -> io::Result<u32> {
    Ok(device.cast_unsigned())
}

#[cfg(not(target_os = "macos"))]
fn number(device: rustix::fs::Dev) -> io::Result<u32> {
    u32::try_from(device).map_err(io::Error::other)
}

pub(crate) fn resize(atlas_side: &File, size: Size) -> io::Result<()> {
    let size = Winsize {
        ws_row: size.rows,
        ws_col: size.cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    Ok(rustix::termios::tcsetwinsize(atlas_side, size)?)
}

/// Backspace on a line the terminal itself edits, as in `cat`, takes back a letter and not one of
/// its bytes.
fn erase_whole_characters(program_side: &File) -> io::Result<()> {
    let mut settings = rustix::termios::tcgetattr(program_side)?;
    settings.input_modes |= InputModes::IUTF8;
    rustix::termios::tcsetattr(program_side, OptionalActions::Now, &settings)?;
    Ok(())
}

/// The highest descriptor Atlas has open, with room for those other threads open before the fork.
fn highest_descriptor() -> io::Result<libc::c_int> {
    const ROOM: libc::c_int = 256;
    let open = std::fs::read_dir("/dev/fd")?.filter_map(|entry| {
        let name = entry.ok()?.file_name();
        name.to_str()?.parse::<libc::c_int>().ok()
    });
    Ok(open.max().unwrap_or(0) + ROOM)
}

/// Signals Atlas ignores, and the files that libraries leave open to its children, are
/// Atlas's own: a program in a terminal starts without either.
fn as_if_newly_logged_in(highest: libc::c_int) {
    const SIGNALS: [libc::c_int; 9] = [
        libc::SIGHUP,
        libc::SIGINT,
        libc::SIGQUIT,
        libc::SIGALRM,
        libc::SIGTERM,
        libc::SIGTSTP,
        libc::SIGCHLD,
        libc::SIGTTIN,
        libc::SIGTTOU,
    ];
    for signal in SIGNALS {
        // SAFETY: the default action has no handler that could run.
        unsafe { libc::signal(signal, libc::SIG_DFL) };
    }
    for descriptor in 3..=highest {
        // SAFETY: only marks a descriptor of this process to be closed by exec; one that is not
        // open answers an error, which changes nothing.
        unsafe { libc::fcntl(descriptor, libc::F_SETFD, libc::FD_CLOEXEC) };
    }
}
