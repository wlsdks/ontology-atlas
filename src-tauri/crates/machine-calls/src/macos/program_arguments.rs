//! The one read of another process's arguments. The kernel answers them in a block that also holds
//! the process's environment, so the caller owns the block and erases it.

/// Fills `block` with the argument count, the program's path, the arguments and the environment of
/// `pid`; answers how many bytes were written. `None` when the kernel refuses, or when `block` is
/// full: of a block too long for it the kernel writes the end, where the environment is.
pub(crate) fn program_arguments(pid: u32, block: &mut [u8]) -> Option<usize> {
    let pid = libc::pid_t::try_from(pid).ok()?;
    let mut name = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
    let name_length = libc::c_uint::try_from(name.len()).ok()?;
    let mut size = block.len();
    // SAFETY: `name` holds the three integers the call is told of; the buffer is `size` writable
    // bytes, so the kernel writes no more; no new value is passed.
    let status = unsafe {
        libc::sysctl(
            name.as_mut_ptr(),
            name_length,
            block.as_mut_ptr().cast(),
            &raw mut size,
            std::ptr::null_mut(),
            0,
        )
    };
    (status == 0 && size < block.len()).then_some(size)
}
