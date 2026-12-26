//! Whether Atlas opens as the person logs in. macOS keeps it and System Settings can change it, so it is
//! asked each time (`app_shell/opens_with_mac.rs`), and turning it needs the app itself.

pub(crate) mod operations;
pub(crate) mod reads;
