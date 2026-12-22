//! macOS calls with no safe wrapper in a crate this app links: the kernel's process records
//! (`libproc`), the host's memory and CPU counters (Mach), `sysctl`, a thread's quality of
//! service, the random source, IOKit's accelerator statistics, and the Objective-C pieces the
//! typed `objc2` crates do not cover. Every function here is safe to call; the `unsafe` stays
//! inside it.

pub(crate) mod accelerator;
pub(crate) mod host;
pub(crate) mod processes;
pub(crate) mod program_arguments;
pub(crate) mod title_bar;
pub(crate) mod unseen_window;
pub(crate) mod webview;

/// Moves the calling thread to the utility quality-of-service class; answers the error number,
/// 0 when it moved.
pub(crate) fn lower_current_thread_to_utility() -> i32 {
    // SAFETY: changes only the calling thread's own scheduling class; the class is a constant
    // and the relative priority 0 is in range.
    unsafe { libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0) }
}

/// Moves the calling thread to the background quality-of-service class, the lowest macOS
/// schedules work in; answers the error number, 0 when it moved.
pub(crate) fn lower_current_thread_to_background() -> i32 {
    // SAFETY: changes only the calling thread's own scheduling class; the class is a constant
    // and the relative priority 0 is in range.
    unsafe { libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_BACKGROUND, 0) }
}

/// Whether the calling thread runs in the background quality-of-service class.
pub(crate) fn current_thread_is_background() -> bool {
    // The kernel may answer a class this `libc` enum does not name, so it lands in a plain
    // integer of the enum's size rather than in the enum, where an unnamed value is undefined.
    let mut class: u32 = 0;
    let mut relative: libc::c_int = 0;
    // SAFETY: `pthread_self` names the live calling thread. `class` is a local `u32`, the size
    // and alignment of `qos_class_t` (`repr(u32)`), and only its bits are written; `relative` is
    // a local `c_int`, the type the call writes.
    let status = unsafe {
        libc::pthread_get_qos_class_np(
            libc::pthread_self(),
            (&raw mut class).cast::<libc::qos_class_t>(),
            &raw mut relative,
        )
    };
    status == 0 && class == libc::qos_class_t::QOS_CLASS_BACKGROUND as u32
}

/// Fills `bytes` from the operating system's random source; false when it refuses. At most 256
/// bytes a call, as `getentropy` allows.
pub(crate) fn fill_random(bytes: &mut [u8]) -> bool {
    if bytes.len() > 256 {
        return false;
    }
    // SAFETY: the buffer is `bytes.len()` writable bytes and the call is told that length, so it
    // writes no more.
    let status = unsafe { libc::getentropy(bytes.as_mut_ptr().cast(), bytes.len()) };
    status == 0
}
