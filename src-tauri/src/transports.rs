//! The ways a call reaches Atlas. A transport takes the call, says who is asking and hands it to
//! the dispatcher; what the answer is, an operation decides.

pub(crate) mod page;
#[cfg(target_os = "macos")]
pub(crate) mod panel;
