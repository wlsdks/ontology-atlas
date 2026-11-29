//! The kernel's per-process records through `libproc`: the pid listing, a process's BSD record,
//! its working folder, its executable and its resource usage. Each answer is copied out of a
//! buffer exactly the size the call is told, so nothing here reads past what the kernel wrote.

use std::mem::{size_of, MaybeUninit};

/// Every pid the kernel lists now, `None` when it refuses the listing.
pub(crate) fn all_process_ids() -> Option<Vec<libc::pid_t>> {
    // SAFETY: a null buffer of size 0 asks only for the number of pids.
    let estimate = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
    let estimate = usize::try_from(estimate).ok().filter(|count| *count > 0)?;
    /// Room for processes that start between the count and the listing.
    const LISTING_SLACK: usize = 64;
    let mut pids = vec![0 as libc::pid_t; estimate + LISTING_SLACK];
    let bytes = libc::c_int::try_from(pids.len() * size_of::<libc::pid_t>()).ok()?;
    // SAFETY: the buffer holds `bytes` bytes of pids, the size the call is told.
    let listed = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
    let listed = usize::try_from(listed).ok().filter(|count| *count > 0)?;
    pids.truncate(listed.min(pids.len()));
    Some(pids)
}

/// One `proc_pidinfo` record of type `T` for `flavor`, when the kernel wrote all of it.
fn process_record<T: Copy>(pid: libc::pid_t, flavor: libc::c_int) -> Option<T> {
    let mut info = MaybeUninit::<T>::zeroed();
    let size = libc::c_int::try_from(size_of::<T>()).ok()?;
    // SAFETY: the buffer is exactly one `T`, the size the call is told; each caller pairs `T`
    // with the flavor whose record it is.
    let written = unsafe { libc::proc_pidinfo(pid, flavor, 0, info.as_mut_ptr().cast(), size) };
    // SAFETY: the buffer was zeroed, and the kernel filled all `size` bytes; both records are
    // plain integers and byte arrays, valid for any bit pattern.
    (written == size).then(|| unsafe { info.assume_init() })
}

/// `PROC_PIDTBSDINFO`: owner, parent, name and start time.
pub(crate) fn bsd_info(pid: libc::pid_t) -> Option<libc::proc_bsdinfo> {
    process_record(pid, libc::PROC_PIDTBSDINFO)
}

/// `PROC_PIDVNODEPATHINFO`: the working folder and root folder.
pub(crate) fn vnode_path_info(pid: libc::pid_t) -> Option<libc::proc_vnodepathinfo> {
    process_record(pid, libc::PROC_PIDVNODEPATHINFO)
}

/// The executable's path as the kernel stores it.
pub(crate) fn executable_path(pid: libc::pid_t) -> Option<Vec<u8>> {
    /// `PROC_PIDPATHINFO_MAXSIZE` in `<libproc.h>`.
    const PATH_MAX_BYTES: usize = 4 * 1024;
    let mut buffer = vec![0u8; PATH_MAX_BYTES];
    // SAFETY: the buffer holds `PATH_MAX_BYTES` bytes, the size the call is told.
    let written =
        unsafe { libc::proc_pidpath(pid, buffer.as_mut_ptr().cast(), PATH_MAX_BYTES as u32) };
    let written = usize::try_from(written).ok().filter(|count| *count > 0)?;
    buffer.truncate(written.min(PATH_MAX_BYTES));
    Some(buffer)
}

fn resource_usage<T: Copy>(pid: libc::pid_t, flavor: libc::c_int) -> Option<T> {
    let mut info = MaybeUninit::<T>::zeroed();
    // SAFETY: the buffer is one `T`, the struct of the flavor each caller asks for.
    let status = unsafe { libc::proc_pid_rusage(pid, flavor, info.as_mut_ptr().cast()) };
    // SAFETY: the call succeeded and filled the struct, which holds only integers.
    (status == 0).then(|| unsafe { info.assume_init() })
}

/// `RUSAGE_INFO_V2`: CPU time and physical footprint.
pub(crate) fn resource_usage_v2(pid: libc::pid_t) -> Option<libc::rusage_info_v2> {
    resource_usage(pid, libc::RUSAGE_INFO_V2)
}

/// `RUSAGE_INFO_V4`: adds the lifetime-peak physical footprint.
#[cfg(test)]
pub(crate) fn resource_usage_v4(pid: libc::pid_t) -> Option<libc::rusage_info_v4> {
    resource_usage(pid, libc::RUSAGE_INFO_V4)
}

/// A process's current and lifetime-peak physical footprint in MiB, as Activity Monitor counts
/// it; NaN when the kernel does not answer.
#[cfg(test)]
pub(crate) fn footprint_mib(pid: u32) -> (f64, f64) {
    let mib = |bytes: u64| bytes as f64 / 1_048_576.0;
    libc::pid_t::try_from(pid)
        .ok()
        .and_then(resource_usage_v4)
        .map_or((f64::NAN, f64::NAN), |info| {
            (
                mib(info.ri_phys_footprint),
                mib(info.ri_lifetime_max_phys_footprint),
            )
        })
}
