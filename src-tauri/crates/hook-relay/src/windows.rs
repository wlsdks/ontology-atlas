//! What this account alone can open: the pipe a hook reports over, and the folder of a run.
//!
//! Each names the account in its own descriptor, and nobody else: a temporary folder may be shared, and a pipe
//! has no folder at all, so its name can be read by every account of the computer.

mod account;
mod connection;
mod listener;
mod overlapped;

use std::ffi::OsString;
use std::fs::{File, OpenOptions};
use std::io;
use std::os::windows::fs::OpenOptionsExt as _;
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::ERROR_PIPE_BUSY;
use windows_sys::Win32::Storage::FileSystem::SECURITY_IDENTIFICATION;

pub use account::make_own_folder;
pub use connection::Connection;
pub use listener::{Listener, Wake};

/// Every end of the pipe is taken for a moment as many hooks come at once.
const FREE_WITHIN: Duration = Duration::from_millis(900);
const BETWEEN_TRIES: Duration = Duration::from_millis(10);

/// The pipe of the run whose folder this is. The folder's name is drawn anew for each run.
fn pipe_of(folder: &Path) -> io::Result<OsString> {
    let name = folder.file_name().ok_or(io::ErrorKind::InvalidFilename)?;
    let mut pipe = OsString::from(r"\\.\pipe\");
    pipe.push(name);
    Ok(pipe)
}

/// The end of a hook. Another account may have made a pipe of the name once Atlas was gone, so whose it is
/// is asked before a word goes into it.
pub(crate) fn connect(folder: &Path) -> io::Result<File> {
    let pipe = pipe_of(folder)?;
    let until = Instant::now() + FREE_WITHIN;
    let opened = loop {
        let opened = OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(&pipe);
        match opened {
            Err(error) if is_busy(&error) && Instant::now() < until => {
                thread::sleep(BETWEEN_TRIES);
            }
            opened => break opened?,
        }
    };
    if account::is_own(&opened)? {
        Ok(opened)
    } else {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

fn is_busy(error: &io::Error) -> bool {
    error.raw_os_error() == Some(ERROR_PIPE_BUSY.cast_signed())
}

#[cfg(test)]
mod tests;
