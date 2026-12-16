//! The only code in this crate that is `unsafe`: system calls with no safe wrapper in the
//! standard library or in a crate the app already links (`rustix`, the typed `objc2` crates),
//! one module per platform, plus the memory map candle reads model weights through and the
//! writes to the app's own environment, which hold their callers to one place. Every
//! function exported here is safe to call, and every `unsafe` block says why it is sound.
//! `#![deny(unsafe_code)]` in `lib.rs` and the tests in `unsafe_confined.rs` refuse `unsafe`
//! anywhere else in the crate.

pub(crate) mod environment;
#[cfg(target_os = "macos")]
pub(crate) mod macos;
pub(crate) mod model_weights;
#[cfg(unix)]
pub(crate) mod unix;
#[cfg(windows)]
pub(crate) mod windows;
