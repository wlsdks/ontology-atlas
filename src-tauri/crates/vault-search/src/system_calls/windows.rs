//! The Win32 call with no safe wrapper in the standard library or in a crate this app links: the
//! calling thread's background mode. The function is safe to call; the `unsafe` stays inside it.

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
