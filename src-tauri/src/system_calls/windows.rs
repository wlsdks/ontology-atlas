//! Win32 calls with no safe wrapper in the standard library or in a crate this app links:
//! a handle's link count, volume and change time, its final path, a one-byte lock far past the
//! data, the NTFS change-journal number, a process's creation time, the calling thread's
//! background mode, a job that ends every process in it, and letting a process started suspended
//! run. Each function is safe to call; the `unsafe` stays inside it.

use std::fs::File;
use std::io;
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::Foundation::{
    ERROR_ACCESS_DENIED, ERROR_LOCK_VIOLATION, FILETIME, GetLastError,
};
use windows_sys::Win32::Storage::FileSystem::{
    BY_HANDLE_FILE_INFORMATION, FILE_BASIC_INFO, FILE_NAME_NORMALIZED, FileBasicInfo,
    GetFileInformationByHandle, GetFileInformationByHandleEx, GetFinalPathNameByHandleW,
    LOCKFILE_EXCLUSIVE_LOCK, LOCKFILE_FAIL_IMMEDIATELY, LockFileEx,
};
use windows_sys::Win32::System::IO::{DeviceIoControl, OVERLAPPED, OVERLAPPED_0, OVERLAPPED_0_0};
use windows_sys::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
};

/// `GetFileInformationByHandle`: volume serial, file index, link count and attributes.
/// `MetadataExt` keeps these behind an unstable feature.
pub(crate) fn file_information(file: &File) -> io::Result<BY_HANDLE_FILE_INFORMATION> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the handle is open for the call (borrowed from `file`) and `info` is a live,
    // writable out pointer of the type the call fills.
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &raw mut info) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(info)
}

/// `GetFileInformationByHandleEx(FileBasicInfo)`: the change time, which `Metadata` lacks.
pub(crate) fn file_basic_information(file: &File) -> io::Result<FILE_BASIC_INFO> {
    let mut basic = FILE_BASIC_INFO::default();
    let size = u32::try_from(std::mem::size_of::<FILE_BASIC_INFO>()).unwrap_or(u32::MAX);
    // SAFETY: `basic` is one FILE_BASIC_INFO of `size` bytes, the class the call is asked for,
    // and the handle is open for the call.
    let read = unsafe {
        GetFileInformationByHandleEx(
            file.as_raw_handle(),
            FileBasicInfo,
            (&raw mut basic).cast(),
            size,
        )
    };
    if read == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(basic)
}

/// Where the handle really is (`GetFinalPathNameByHandleW`, normalized), as UTF-16 decoded
/// lossily. A path longer than 32,767 units is an error.
pub(crate) fn final_path_name(file: &File) -> io::Result<String> {
    let mut buffer = vec![0u16; 1024];
    loop {
        let capacity = u32::try_from(buffer.len()).unwrap_or(u32::MAX);
        // SAFETY: the buffer holds `capacity` u16s, the size the call is told, and the handle
        // is open for the call.
        let written = unsafe {
            GetFinalPathNameByHandleW(
                file.as_raw_handle(),
                buffer.as_mut_ptr(),
                capacity,
                FILE_NAME_NORMALIZED,
            )
        };
        if written == 0 {
            return Err(io::Error::last_os_error());
        }
        let written = written as usize;
        if written < buffer.len() {
            return Ok(String::from_utf16_lossy(
                buffer.get(..written).unwrap_or(&[]),
            ));
        }
        if buffer.len() >= 32_768 {
            return Err(io::Error::other("path too long"));
        }
        buffer.resize(written + 1, 0);
    }
}

/// Takes an exclusive lock on the one byte at `offset` without waiting: `Ok(false)` when
/// another handle holds it. `File::try_lock` locks the whole file, which would stop readers.
pub(crate) fn try_lock_byte(file: &File, offset: u64) -> io::Result<bool> {
    let mut overlapped = OVERLAPPED {
        Anonymous: OVERLAPPED_0 {
            Anonymous: OVERLAPPED_0_0 {
                Offset: offset as u32,
                OffsetHigh: (offset >> 32) as u32,
            },
        },
        ..Default::default()
    };
    // SAFETY: a synchronous handle open for the call and a live OVERLAPPED that names the
    // range; the lock ends when the handle closes.
    let locked = unsafe {
        LockFileEx(
            file.as_raw_handle(),
            LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY,
            0,
            1,
            0,
            &raw mut overlapped,
        )
    };
    if locked != 0 {
        return Ok(true);
    }
    let error = io::Error::last_os_error();
    if error.raw_os_error() == Some(ERROR_LOCK_VIOLATION as i32) {
        Ok(false)
    } else {
        Err(error)
    }
}

/// `FSCTL_READ_FILE_USN_DATA`, spelled out to avoid a second `windows-sys` feature.
const FSCTL_READ_FILE_USN_DATA: u32 = 0x0009_00EB;

/// The file's USN record as 64 little-endian words and the number of bytes the call wrote, or
/// `None` where the volume keeps no journal.
pub(crate) fn usn_record(file: &File) -> Option<([u64; 64], usize)> {
    let mut record = [0u64; 64];
    let mut returned = 0u32;
    let capacity = u32::try_from(std::mem::size_of_val(&record)).unwrap_or(0);
    // SAFETY: the handle is open for the call, there is no input buffer, and the output buffer
    // holds `capacity` bytes, the size the call is told.
    let ok = unsafe {
        DeviceIoControl(
            file.as_raw_handle(),
            FSCTL_READ_FILE_USN_DATA,
            std::ptr::null(),
            0,
            record.as_mut_ptr().cast(),
            capacity,
            &raw mut returned,
            std::ptr::null_mut(),
        )
    };
    (ok != 0).then_some((record, returned as usize))
}

/// Why a process could not be opened.
pub(crate) enum OpenRefusal {
    /// The process exists but this user may not query it.
    Denied,
    Gone,
}

/// An open handle to a process that may only query it. While it is open Windows keeps the
/// process object, so its pid passes to no other process.
pub(crate) struct ProcessHandle(OwnedHandle);

impl ProcessHandle {
    pub(crate) fn open_query(pid: u32) -> Result<Self, OpenRefusal> {
        // SAFETY: plain FFI call with plain values; a null handle is checked before any use.
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            // SAFETY: reads this thread's last error, which `OpenProcess` just set.
            return Err(if unsafe { GetLastError() } == ERROR_ACCESS_DENIED {
                OpenRefusal::Denied
            } else {
                OpenRefusal::Gone
            });
        }
        // SAFETY: `OpenProcess` returned an open handle that nothing else owns, so `OwnedHandle`
        // closes it exactly once.
        Ok(Self(unsafe { OwnedHandle::from_raw_handle(handle) }))
    }

    /// FILETIME ticks (100 ns) since 1601-01-01.
    pub(crate) fn creation_time(&self) -> io::Result<u64> {
        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        // SAFETY: the handle is open for as long as `self` lives and every out pointer is a
        // live, writable FILETIME.
        let read = unsafe {
            GetProcessTimes(
                self.0.as_raw_handle(),
                &raw mut created,
                &raw mut exited,
                &raw mut kernel,
                &raw mut user,
            )
        };
        if read == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
    }
}

/// Puts the calling thread in background mode (lower CPU and I/O priority). False when the
/// system refused.
pub(crate) fn lower_current_thread_priority() -> bool {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentThread() -> *mut std::ffi::c_void;
        fn SetThreadPriority(thread: *mut std::ffi::c_void, priority: i32) -> i32;
    }
    const THREAD_MODE_BACKGROUND_BEGIN: i32 = 0x0001_0000;
    // SAFETY: the pseudo-handle names the calling thread and needs no closing; the priority is
    // a documented constant.
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_MODE_BACKGROUND_BEGIN) != 0 }
}

/// Bytes the current user may still write on the volume holding `path`.
pub(crate) fn free_disk_space(path: &std::path::Path) -> io::Result<u64> {
    use std::os::windows::ffi::OsStrExt;
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut available = 0u64;
    // SAFETY: `wide` is NUL-terminated and `available` outlives the call; the two totals the
    // call may also fill are null, which it accepts.
    let ok = unsafe {
        windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
            wide.as_ptr(),
            &raw mut available,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(available)
}

/// The rights [`KillOnCloseJob`] keeps: to add a process, end the job, count what it holds and
/// lift its limit. `CreateJobObjectW` answers with every right, so the handle is narrowed to these.
const JOB_RIGHTS: u32 = windows_sys::Win32::System::SystemServices::JOB_OBJECT_ASSIGN_PROCESS
    | windows_sys::Win32::System::SystemServices::JOB_OBJECT_TERMINATE
    | windows_sys::Win32::System::SystemServices::JOB_OBJECT_QUERY
    | windows_sys::Win32::System::SystemServices::JOB_OBJECT_SET_ATTRIBUTES;

/// An unnamed job object whose processes all end when its last handle closes
/// (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`), so they end with the app even when it crashes. No
/// breakaway is allowed, so whatever a process in it starts is in it too. The handle is not
/// inherited and holds only [`JOB_RIGHTS`].
pub(crate) struct KillOnCloseJob(OwnedHandle);

impl KillOnCloseJob {
    pub(crate) fn new() -> io::Result<Self> {
        use windows_sys::Win32::Foundation::{DuplicateHandle, HANDLE};
        use windows_sys::Win32::System::JobObjects::{
            CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        };
        use windows_sys::Win32::System::Threading::GetCurrentProcess;

        // SAFETY: null attributes and a null name ask for an unnamed job whose handle no child
        // inherits; a null answer is checked before any use.
        let created = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if created.is_null() {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `CreateJobObjectW` returned an open handle that nothing else owns.
        let full = unsafe { OwnedHandle::from_raw_handle(created) };
        set_job_limit(&full, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)?;
        let mut narrowed: HANDLE = std::ptr::null_mut();
        // SAFETY: the pseudo-handle of this process needs no closing, `full` is open for the
        // call, and `narrowed` is a live out pointer the call fills only on success.
        let duplicated = unsafe {
            DuplicateHandle(
                GetCurrentProcess(),
                full.as_raw_handle(),
                GetCurrentProcess(),
                &raw mut narrowed,
                JOB_RIGHTS,
                0,
                0,
            )
        };
        if duplicated == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: `DuplicateHandle` succeeded, so `narrowed` is a new open handle owned here;
        // `full` closes when it drops, and the job lives on through this one.
        Ok(Self(unsafe { OwnedHandle::from_raw_handle(narrowed) }))
    }

    /// Adds the process `process` names to the job.
    pub(crate) fn assign(
        &self,
        process: std::os::windows::io::BorrowedHandle<'_>,
    ) -> io::Result<()> {
        use windows_sys::Win32::System::JobObjects::AssignProcessToJobObject;
        // SAFETY: both handles are open for the call: the job for as long as `self` lives, the
        // process for the borrow's lifetime.
        if unsafe { AssignProcessToJobObject(self.0.as_raw_handle(), process.as_raw_handle()) } == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// Ends every process in the job.
    pub(crate) fn terminate(&self) -> io::Result<()> {
        use windows_sys::Win32::System::JobObjects::TerminateJobObject;
        // SAFETY: the job handle is open for as long as `self` lives and holds
        // `JOB_OBJECT_TERMINATE`.
        if unsafe { TerminateJobObject(self.0.as_raw_handle(), 1) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// How many processes in the job are still running.
    pub(crate) fn active_processes(&self) -> io::Result<u32> {
        use windows_sys::Win32::System::JobObjects::{
            JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JobObjectBasicAccountingInformation,
            QueryInformationJobObject,
        };
        let mut accounting = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
        let size = u32::try_from(std::mem::size_of_val(&accounting)).unwrap_or(u32::MAX);
        // SAFETY: `accounting` is one structure of `size` bytes, the class the call is asked
        // for; the returned length is optional and passed as null.
        let read = unsafe {
            QueryInformationJobObject(
                self.0.as_raw_handle(),
                JobObjectBasicAccountingInformation,
                (&raw mut accounting).cast(),
                size,
                std::ptr::null_mut(),
            )
        };
        if read == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(accounting.ActiveProcesses)
    }

    /// Lifts the kill-on-close limit and closes the job: the processes left in it keep running.
    pub(crate) fn release(self) -> io::Result<()> {
        set_job_limit(&self.0, 0)
    }
}

/// Sets the job's limit flags to `limit` and nothing else.
fn set_job_limit(
    job: &OwnedHandle,
    limit: windows_sys::Win32::System::JobObjects::JOB_OBJECT_LIMIT,
) -> io::Result<()> {
    use windows_sys::Win32::System::JobObjects::{
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation,
        SetInformationJobObject,
    };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = limit;
    let size = u32::try_from(std::mem::size_of_val(&limits)).unwrap_or(u32::MAX);
    // SAFETY: `limits` is one structure of `size` bytes, the class the call is told, and the job
    // handle is open for the call with `JOB_OBJECT_SET_ATTRIBUTES`.
    let set = unsafe {
        SetInformationJobObject(
            job.as_raw_handle(),
            JobObjectExtendedLimitInformation,
            (&raw const limits).cast(),
            size,
        )
    };
    if set == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Lets the threads of the process `pid` run, a child this process started with
/// `CREATE_SUSPENDED` and has not waited for: until that wait its number names no other process,
/// and its one suspended thread cannot exit, so the threads listed under the number are its own.
/// The standard library closes the thread handle `CreateProcessW` returns, so the thread is found
/// in a Toolhelp list of the system's threads. An error when none is found.
pub(crate) fn resume_suspended(pid: u32) -> io::Result<()> {
    use windows_sys::Win32::Foundation::INVALID_HANDLE_VALUE;
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
    };

    // SAFETY: plain FFI call with plain values; the invalid-handle answer is checked first.
    let listed = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0) };
    if listed == INVALID_HANDLE_VALUE {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `CreateToolhelp32Snapshot` returned an open handle that nothing else owns.
    let listed = unsafe { OwnedHandle::from_raw_handle(listed) };
    let mut entry = THREADENTRY32 {
        dwSize: u32::try_from(std::mem::size_of::<THREADENTRY32>()).unwrap_or(u32::MAX),
        ..THREADENTRY32::default()
    };
    let mut resumed = 0usize;
    // SAFETY: the list handle is open for the call and `entry` is a live THREADENTRY32 whose
    // `dwSize` says so.
    let mut more = unsafe { Thread32First(listed.as_raw_handle(), &raw mut entry) } != 0;
    while more {
        if entry.th32OwnerProcessID == pid {
            resume_thread_of(entry.th32ThreadID, pid)?;
            resumed += 1;
        }
        // SAFETY: as for `Thread32First`.
        more = unsafe { Thread32Next(listed.as_raw_handle(), &raw mut entry) } != 0;
    }
    if resumed == 0 {
        return Err(io::Error::other(format!(
            "no thread of the started process {pid} was found"
        )));
    }
    Ok(())
}

/// Resumes thread `tid`, once the open handle confirms that it belongs to process `pid`.
fn resume_thread_of(tid: u32, pid: u32) -> io::Result<()> {
    use windows_sys::Win32::System::Threading::{
        GetProcessIdOfThread, OpenThread, ResumeThread, THREAD_QUERY_LIMITED_INFORMATION,
        THREAD_SUSPEND_RESUME,
    };
    // SAFETY: plain FFI call with plain values; a null handle is checked before any use.
    let opened = unsafe {
        OpenThread(
            THREAD_SUSPEND_RESUME | THREAD_QUERY_LIMITED_INFORMATION,
            0,
            tid,
        )
    };
    if opened.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `OpenThread` returned an open handle that nothing else owns.
    let thread = unsafe { OwnedHandle::from_raw_handle(opened) };
    // SAFETY: the thread handle is open for the call and holds the query right.
    if unsafe { GetProcessIdOfThread(thread.as_raw_handle()) } != pid {
        return Err(io::Error::other(format!(
            "thread {tid} no longer belongs to process {pid}"
        )));
    }
    // SAFETY: the thread handle is open for the call and holds `THREAD_SUSPEND_RESUME`.
    if unsafe { ResumeThread(thread.as_raw_handle()) } == u32::MAX {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}
