//! The only code in this crate that is `unsafe`: the calls that lower a thread's priority and, for
//! tests, a write to the environment. Every function exported here is safe to call, and every `unsafe`
//! block says why it is sound. `#![deny(unsafe_code)]` in `lib.rs` and the app's `unsafe_confined.rs`
//! refuse `unsafe` anywhere else in the crate.

#[cfg(test)]
pub(crate) mod environment;
#[cfg(target_os = "macos")]
pub(crate) mod macos;
#[cfg(windows)]
pub(crate) mod windows;
