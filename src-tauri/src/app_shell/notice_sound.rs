//! The sound a notice is given with, by the name each system has for its own.

pub(crate) const NOTICE_SOUND: &str = if cfg!(target_os = "macos") {
    "NSUserNotificationDefaultSoundName"
} else if cfg!(windows) {
    "Default"
} else {
    "message-new-instant"
};
