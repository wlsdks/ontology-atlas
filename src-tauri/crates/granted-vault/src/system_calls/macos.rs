//! The macOS call with no safe wrapper in a crate the app links: a thread's quality of service.

/// Moves the calling thread to the utility quality-of-service class; answers the error number,
/// 0 when it moved.
pub(crate) fn lower_current_thread_to_utility() -> i32 {
    // SAFETY: changes only the calling thread's own scheduling class; the class is a constant
    // and the relative priority 0 is in range.
    unsafe { libc::pthread_set_qos_class_self_np(libc::qos_class_t::QOS_CLASS_UTILITY, 0) }
}
