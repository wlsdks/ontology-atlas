//! Win32 calls with no safe wrapper in the standard library: a process's creation time, a job that
//! ends every process in it, letting a process started suspended run, and the free space of a volume.
//! Each function is safe to call; the `unsafe` stays inside it.

pub(crate) mod terminal_job;

use std::io;
use std::os::windows::io::{AsHandle as _, AsRawHandle, FromRawHandle, OwnedHandle};
use windows_sys::Win32::Foundation::{ERROR_ACCESS_DENIED, FILETIME, GetLastError};
use windows_sys::Win32::System::Threading::{
    GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
};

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
        creation_time_of(self.0.as_handle())
    }
}

/// The number and the creation time of the process an open handle names.
pub(crate) fn number_and_creation(
    process: std::os::windows::io::BorrowedHandle<'_>,
) -> io::Result<(u32, u64)> {
    use windows_sys::Win32::System::Threading::GetProcessId;
    // SAFETY: the handle is open for the borrow's lifetime.
    let pid = unsafe { GetProcessId(process.as_raw_handle()) };
    if pid == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok((pid, creation_time_of(process)?))
}

fn creation_time_of(process: std::os::windows::io::BorrowedHandle<'_>) -> io::Result<u64> {
    {
        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        // SAFETY: the handle is open for the borrow's lifetime and every out pointer is a live,
        // writable FILETIME.
        let read = unsafe {
            GetProcessTimes(
                process.as_raw_handle(),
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
        use windows_sys::Win32::System::JobObjects::JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        Ok(Self(new_job(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)?))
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

/// An unnamed job under `limit`, whose handle no child inherits and which holds only [`JOB_RIGHTS`].
fn new_job(
    limit: windows_sys::Win32::System::JobObjects::JOB_OBJECT_LIMIT,
) -> io::Result<OwnedHandle> {
    use windows_sys::Win32::Foundation::{DuplicateHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::CreateJobObjectW;
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    // SAFETY: null attributes and a null name ask for an unnamed job whose handle no child
    // inherits; a null answer is checked before any use.
    let created = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
    if created.is_null() {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: `CreateJobObjectW` returned an open handle that nothing else owns.
    let full = unsafe { OwnedHandle::from_raw_handle(created) };
    set_job_limit(&full, limit)?;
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
    Ok(unsafe { OwnedHandle::from_raw_handle(narrowed) })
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

/// Lets a thread that was started suspended run, such as the main thread of a child spawned with
/// `CREATE_SUSPENDED` (`ChildExt::main_thread_handle`).
pub(crate) fn resume_thread(thread: std::os::windows::io::BorrowedHandle<'_>) -> io::Result<()> {
    use windows_sys::Win32::System::Threading::ResumeThread;
    // SAFETY: the thread handle is open for the borrow's lifetime, and the main thread handle a
    // process creation returns holds `THREAD_SUSPEND_RESUME`.
    if unsafe { ResumeThread(thread.as_raw_handle()) } == u32::MAX {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// Bytes the current user may still write on the volume holding `path`.
pub(crate) fn free_space(path: &std::path::Path) -> io::Result<u64> {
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
