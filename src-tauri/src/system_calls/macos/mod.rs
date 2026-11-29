//! macOS calls with no safe wrapper in a crate this app links: the kernel's process records
//! (`libproc`), the host's memory and CPU counters (Mach), `sysctl`, a thread's quality of
//! service, IOKit's accelerator statistics, and the Objective-C pieces the typed `objc2` crates
//! do not cover. Every function here is safe to call; the `unsafe` stays inside it.

pub(crate) mod accelerator;
pub(crate) mod folder_panel;
pub(crate) mod host;
pub(crate) mod processes;
pub(crate) mod webview;

/// Moves the calling thread to the utility quality-of-service class; answers the error number,
/// 0 when it moved.
pub(crate) fn lower_current_thread_to_utility() -> i32 {
    // SAFETY: changes only the calling thread's own scheduling class; the class is a constant
    // and the relative priority 0 is in range.
    unsafe { libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0) }
}
