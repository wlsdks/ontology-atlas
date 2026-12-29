//! The one page of the system's settings that Atlas opens for a port macOS holds.

/// Whether macOS took the request; false on every other system.
pub fn open_airplay() -> bool {
    #[cfg(target_os = "macos")]
    return crate::macos::settings_page::open_airplay();
    #[cfg(not(target_os = "macos"))]
    false
}
