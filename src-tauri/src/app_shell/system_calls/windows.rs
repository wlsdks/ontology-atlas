//! What the shell of Windows says of the screen, and where a window of Atlas stands on it.

use std::ptr;

use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::Shell::{
    QUERY_USER_NOTIFICATION_STATE, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_QUIET_TIME,
    SHQueryUserNotificationState,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, SetWindowPos,
};

/// No app fills the screen, no talk is given on it, and it is not locked. `true` where Windows does not say.
pub(crate) fn is_screen_free() -> bool {
    let mut state: QUERY_USER_NOTIFICATION_STATE = QUNS_ACCEPTS_NOTIFICATIONS;
    // SAFETY: the call writes one number to the pointer, which is valid and ours until it returns.
    let answered = unsafe { SHQueryUserNotificationState(&raw mut state) };
    answered < 0 || matches!(state, QUNS_ACCEPTS_NOTIFICATIONS | QUNS_QUIET_TIME)
}

/// Place and size at once: one after the other shows the window out of its place in between.
pub(crate) fn stands_in_one_step(window: HWND, (left, top): (i32, i32), (wide, high): (i32, i32)) {
    let keeps = SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER;
    // SAFETY: the call takes numbers alone and answers with an error for a window that is gone.
    let _ = unsafe { SetWindowPos(window, ptr::null_mut(), left, top, wide, high, keeps) };
}
