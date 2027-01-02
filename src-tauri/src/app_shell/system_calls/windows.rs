//! What the shell of Windows says of the screen.

use windows_sys::Win32::UI::Shell::{
    QUERY_USER_NOTIFICATION_STATE, QUNS_ACCEPTS_NOTIFICATIONS, QUNS_QUIET_TIME,
    SHQueryUserNotificationState,
};

/// No app fills the screen, no talk is given on it, and it is not locked. `true` where Windows does not say.
pub(crate) fn is_screen_free() -> bool {
    let mut state: QUERY_USER_NOTIFICATION_STATE = QUNS_ACCEPTS_NOTIFICATIONS;
    // SAFETY: the call writes one number to the pointer, which is valid and ours until it returns.
    let answered = unsafe { SHQueryUserNotificationState(&raw mut state) };
    answered < 0 || matches!(state, QUNS_ACCEPTS_NOTIFICATIONS | QUNS_QUIET_TIME)
}
