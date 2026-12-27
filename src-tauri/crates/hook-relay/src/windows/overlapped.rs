//! One end of a pipe whose reads and writes can be waited for no longer than one likes: a read that stands
//! does not hold back a write, as it would on a pipe of the standard library.

#![expect(
    unsafe_code,
    reason = "the standard library waits for a pipe for good or not at all"
)]

use std::io;
use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::ptr;
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{
    ERROR_IO_PENDING, ERROR_NO_DATA, ERROR_PIPE_CONNECTED, GetLastError, INVALID_HANDLE_VALUE,
    WAIT_OBJECT_0,
};
use windows_sys::Win32::Storage::FileSystem::{
    FILE_FLAG_FIRST_PIPE_INSTANCE, FILE_FLAG_OVERLAPPED, PIPE_ACCESS_DUPLEX, ReadFile, WriteFile,
};
use windows_sys::Win32::System::IO::{CancelIoEx, GetOverlappedResult, OVERLAPPED};
use windows_sys::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT,
};
use windows_sys::Win32::System::Threading::{
    CreateEventW, INFINITE, SetEvent, WaitForMultipleObjects,
};

use super::account::ForThisAccount;

const ROOM: u32 = 64 * 1024;

/// Stays rung once it was.
pub(super) struct Bell(OwnedHandle);

impl Bell {
    pub(super) fn new() -> io::Result<Self> {
        // SAFETY: plain values; a null answer is checked before any use.
        let bell = unsafe { CreateEventW(ptr::null(), 1, 0, ptr::null()) };
        if bell.is_null() {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: the call returned an open handle that nothing else owns.
        Ok(Self(unsafe { OwnedHandle::from_raw_handle(bell) }))
    }

    pub(super) fn ring(&self) {
        // SAFETY: the handle is open for as long as `self` lives.
        unsafe { SetEvent(self.0.as_raw_handle()) };
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Which {
    First,
    Another,
}

pub(super) struct Pipe(OwnedHandle);

impl Pipe {
    /// `name` ends with a zero. The first one of a name is refused where another program has it.
    pub(super) fn made(name: &[u16], account: &ForThisAccount, which: Which) -> io::Result<Self> {
        let attributes = account.attributes();
        let first = match which {
            Which::First => FILE_FLAG_FIRST_PIPE_INSTANCE,
            Which::Another => 0,
        };
        // SAFETY: `name` ends with a zero, and the descriptor lives until the call is over.
        let pipe = unsafe {
            CreateNamedPipeW(
                name.as_ptr(),
                PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | first,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                ROOM,
                ROOM,
                0,
                &raw const attributes,
            )
        };
        if pipe == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: the call returned an open handle that nothing else owns.
        Ok(Self(unsafe { OwnedHandle::from_raw_handle(pipe) }))
    }

    /// Waits for a hook, until `stop` rings.
    pub(super) fn is_joined(&self, stop: &Bell) -> io::Result<()> {
        let joined = self.does(None, stop, |pipe, overlapped| {
            // SAFETY: `does` keeps the pipe open and `overlapped` in place until the call is over.
            unsafe { ConnectNamedPipe(pipe, overlapped) }
        });
        match joined {
            // One that came before it was waited for, and one that left again: its end is read like any other.
            Err(error)
                if [ERROR_PIPE_CONNECTED, ERROR_NO_DATA]
                    .map(|code| Some(code.cast_signed()))
                    .contains(&error.raw_os_error()) =>
            {
                Ok(())
            }
            joined => joined.map(drop),
        }
    }

    /// Waits until something comes, or `stop` rings.
    pub(super) fn reads(&self, room: &mut [u8], stop: &Bell) -> io::Result<usize> {
        let length = u32::try_from(room.len()).unwrap_or(u32::MAX);
        let room = room.as_mut_ptr();
        self.does(None, stop, |pipe, overlapped| {
            // SAFETY: `room` is borrowed mutably until `does` returns, and by then the call is over.
            unsafe { ReadFile(pipe, room, length, ptr::null_mut(), overlapped) }
        })
    }

    /// Writes some of `bytes`, by `until`.
    pub(super) fn writes(&self, bytes: &[u8], until: Instant, stop: &Bell) -> io::Result<usize> {
        let length = u32::try_from(bytes.len()).unwrap_or(u32::MAX);
        self.does(Some(until), stop, |pipe, overlapped| {
            // SAFETY: `bytes` is borrowed until `does` returns, and by then the call is over.
            unsafe { WriteFile(pipe, bytes.as_ptr(), length, ptr::null_mut(), overlapped) }
        })
    }

    /// Starts one call and waits until it is over: done, broken off by `stop`, or by the time.
    fn does(
        &self,
        until: Option<Instant>,
        stop: &Bell,
        starts: impl FnOnce(*mut core::ffi::c_void, *mut OVERLAPPED) -> i32,
    ) -> io::Result<usize> {
        let pipe = self.0.as_raw_handle();
        let is_over = Bell::new()?;
        let mut overlapped = OVERLAPPED {
            hEvent: is_over.0.as_raw_handle(),
            ..OVERLAPPED::default()
        };
        let overlapped = &raw mut overlapped;
        if starts(pipe, overlapped) == 0 {
            // SAFETY: reads this thread's last error, which the call just set.
            let error = unsafe { GetLastError() };
            if error != ERROR_IO_PENDING {
                return Err(io::Error::from_raw_os_error(error.cast_signed()));
            }
            let limit = until.map_or(INFINITE, millis_to);
            let either = [is_over.0.as_raw_handle(), stop.0.as_raw_handle()];
            // SAFETY: both handles are open for the wait.
            let rang = unsafe { WaitForMultipleObjects(2, either.as_ptr(), 0, limit) };
            if rang != WAIT_OBJECT_0 {
                // SAFETY: the pipe is open, and `overlapped` is that of the one call to break off.
                unsafe { CancelIoEx(pipe, overlapped) };
            }
        }
        let mut count = 0;
        // Also after a break: until then the system may write into what the call was given.
        // SAFETY: the pipe is open and `overlapped` in place.
        if unsafe { GetOverlappedResult(pipe, overlapped, &raw mut count, 1) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(count as usize)
    }
}

fn millis_to(until: Instant) -> u32 {
    let left = until.saturating_duration_since(Instant::now());
    // Rounded up, or the last part of a millisecond would be spent asking.
    let left = left + Duration::from_micros(999);
    u32::try_from(left.as_millis()).unwrap_or(INFINITE - 1)
}
