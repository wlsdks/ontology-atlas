//! What runs in a terminal: the program it was opened for and all that this started, whatever became of the
//! one that started it.
//!
//! Its end is not that of the job. A browser or an editor that a program opened is in the job as well, with
//! what the person has in it, so what has windows of its own is left, and what runs under that.

use std::collections::HashMap;
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Read as _, Seek as _, SeekFrom};
use std::mem::offset_of;
use std::os::windows::ffi::OsStringExt as _;
use std::os::windows::io::{
    AsHandle, AsRawHandle as _, BorrowedHandle, FromRawHandle as _, OwnedHandle,
};
use std::path::{Path, PathBuf};

use windows_sys::Win32::Foundation::{ERROR_MORE_DATA, INVALID_HANDLE_VALUE};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows_sys::Win32::System::JobObjects::{
    IsProcessInJob, JOBOBJECT_BASIC_PROCESS_ID_LIST, JobObjectBasicProcessIdList,
    QueryInformationJobObject,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, QueryFullProcessImageNameW,
    TerminateProcess,
};

/// Dropping it ends nothing.
pub struct TerminalJob(OwnedHandle);

/// A program that ran in the job as it was asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProgramInJob {
    pub pid: u32,
    /// None where the system does not say.
    pub file: Option<PathBuf>,
    /// It is no program of the terminal: it has windows of its own, or runs under one that has.
    pub is_apart: bool,
}

struct Listed {
    pid: u32,
    process: OwnedHandle,
    file: Option<PathBuf>,
}

impl TerminalJob {
    pub fn new() -> io::Result<Self> {
        Ok(Self(super::new_job(0)?))
    }

    pub fn programs(&self) -> io::Result<Vec<ProgramInJob>> {
        let listed = self.listed(PROCESS_QUERY_LIMITED_INFORMATION)?;
        let apart = apart(&listed);
        let programs = listed.into_iter().map(|one| ProgramInJob {
            pid: one.pid,
            is_apart: apart.contains(&one.pid),
            file: one.file,
        });
        Ok(programs.collect())
    }

    /// Ends each program of the terminal. Returns how many there were.
    pub fn end_programs(&self) -> io::Result<usize> {
        let listed = self.listed(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_TERMINATE)?;
        let apart = apart(&listed);
        let ends: Vec<_> = listed
            .iter()
            .filter(|one| !apart.contains(&one.pid))
            .collect();
        for one in &ends {
            // One that has just ended needs no more from here.
            // SAFETY: the handle is open, and was seen to name a process of this job.
            unsafe { TerminateProcess(one.process.as_raw_handle(), 1) };
        }
        Ok(ends.len())
    }

    /// Those that could be opened for `rights`. One that ended meanwhile is left out: its number may name another.
    fn listed(&self, rights: u32) -> io::Result<Vec<Listed>> {
        let numbers = self.numbers()?;
        let listed = numbers.into_iter().filter_map(|pid| {
            // SAFETY: plain values; a null answer is checked before any use.
            let process = unsafe { OpenProcess(rights, 0, pid) };
            if process.is_null() {
                return None;
            }
            // SAFETY: the call returned an open handle that nothing else owns.
            let process = unsafe { OwnedHandle::from_raw_handle(process) };
            let mut is_here = 0;
            // SAFETY: both handles are open, and `is_here` is a live out pointer.
            let asked = unsafe {
                IsProcessInJob(
                    process.as_raw_handle(),
                    self.0.as_raw_handle(),
                    &raw mut is_here,
                )
            };
            (asked != 0 && is_here != 0).then(|| Listed {
                pid,
                file: file_of(process.as_handle()),
                process,
            })
        });
        Ok(listed.collect())
    }

    fn numbers(&self) -> io::Result<Vec<u32>> {
        const HEAD: usize =
            offset_of!(JOBOBJECT_BASIC_PROCESS_ID_LIST, ProcessIdList) / size_of::<usize>();
        let mut room = vec![0_usize; HEAD + 64];
        loop {
            let size = u32::try_from(size_of_val(room.as_slice())).unwrap_or(u32::MAX);
            // SAFETY: `room` is aligned for the list and has `size` bytes; the length may be null.
            let read = unsafe {
                QueryInformationJobObject(
                    self.0.as_raw_handle(),
                    JobObjectBasicProcessIdList,
                    room.as_mut_ptr().cast(),
                    size,
                    std::ptr::null_mut(),
                )
            };
            if read != 0 {
                break;
            }
            let error = io::Error::last_os_error();
            if error.raw_os_error() != Some(ERROR_MORE_DATA.cast_signed()) {
                return Err(error);
            }
            let twice = room.len() * 2;
            room.resize(twice, 0);
        }
        // SAFETY: the call wrote a whole list at the start of `room`, which is aligned for it.
        let count = unsafe {
            (*room.as_ptr().cast::<JOBOBJECT_BASIC_PROCESS_ID_LIST>()).NumberOfProcessIdsInList
        };
        let numbers = room.iter().skip(HEAD).take(count as usize);
        Ok(numbers.filter_map(|pid| u32::try_from(*pid).ok()).collect())
    }
}

impl AsHandle for TerminalJob {
    fn as_handle(&self) -> BorrowedHandle<'_> {
        self.0.as_handle()
    }
}

/// The numbers of those with windows of their own and of all below them.
fn apart(listed: &[Listed]) -> Vec<u32> {
    let has_windows = |one: &&Listed| one.file.as_deref().is_some_and(has_windows);
    let mut apart: Vec<u32> = listed
        .iter()
        .filter(has_windows)
        .map(|one| one.pid)
        .collect();
    if apart.is_empty() {
        return apart;
    }
    let parents = parents();
    loop {
        let known = apart.len();
        for one in listed {
            let is_below = || {
                parents
                    .get(&one.pid)
                    .is_some_and(|parent| apart.contains(parent))
            };
            if !apart.contains(&one.pid) && is_below() {
                apart.push(one.pid);
            }
        }
        if apart.len() == known {
            return apart;
        }
    }
}

/// The parent of each process of the computer, by its number. Empty where nobody says.
fn parents() -> HashMap<u32, u32> {
    let mut parents = HashMap::new();
    // SAFETY: plain values; the answer is checked before any use.
    let list = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if list == INVALID_HANDLE_VALUE {
        return parents;
    }
    // SAFETY: the call returned an open handle that nothing else owns.
    let list = unsafe { OwnedHandle::from_raw_handle(list) };
    let mut row = PROCESSENTRY32W {
        dwSize: u32::try_from(size_of::<PROCESSENTRY32W>()).unwrap_or(u32::MAX),
        ..PROCESSENTRY32W::default()
    };
    // SAFETY: the list is open and `row` says its own size.
    let mut is_read = unsafe { Process32FirstW(list.as_raw_handle(), &raw mut row) };
    while is_read != 0 {
        parents.insert(row.th32ProcessID, row.th32ParentProcessID);
        // SAFETY: as before.
        is_read = unsafe { Process32NextW(list.as_raw_handle(), &raw mut row) };
    }
    parents
}

fn file_of(process: BorrowedHandle<'_>) -> Option<PathBuf> {
    let mut name = vec![0_u16; 32 * 1024];
    let mut length = u32::try_from(name.len()).ok()?;
    // SAFETY: the handle is open for the borrow's lifetime, and `name` has room for `length` letters.
    let read = unsafe {
        QueryFullProcessImageNameW(
            process.as_raw_handle(),
            0,
            name.as_mut_ptr(),
            &raw mut length,
        )
    };
    let name = name.get(..length as usize).filter(|_| read != 0)?;
    Some(OsString::from_wide(name).into())
}

/// Whether the program's own file says that it draws windows and has no console.
fn has_windows(file: &Path) -> bool {
    const DRAWS_WINDOWS: u16 = 2;
    subsystem(file).is_ok_and(|subsystem| subsystem == DRAWS_WINDOWS)
}

fn subsystem(file: &Path) -> io::Result<u16> {
    /// Where a program's file says at which place its header begins.
    const NAMES_THE_HEADER: u64 = 0x3c;
    /// The signature, the file header, and the part of the optional one before it.
    const IN_THE_HEADER: u64 = 4 + 20 + 68;
    let mut file = File::open(file)?;
    let mut header = [0; 4];
    file.seek(SeekFrom::Start(NAMES_THE_HEADER))?;
    file.read_exact(&mut header)?;
    let mut subsystem = [0; 2];
    let at = u64::from(u32::from_le_bytes(header)) + IN_THE_HEADER;
    file.seek(SeekFrom::Start(at))?;
    file.read_exact(&mut subsystem)?;
    Ok(u16::from_le_bytes(subsystem))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_with_windows_is_told_from_one_of_the_console() {
        let system = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
        assert!(has_windows(&system.join("explorer.exe")));
        assert!(!has_windows(&system.join(r"System32\cmd.exe")));
        assert!(!has_windows(&system.join("win.ini")));
        assert!(!has_windows(&system.join("no-such-program.exe")));
    }
}
