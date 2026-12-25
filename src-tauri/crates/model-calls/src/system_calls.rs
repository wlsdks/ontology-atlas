//! The only code in this crate that is `unsafe`: the memory map candle reads model weights through,
//! and on Windows the calls the log needs. Every function exported here is safe to call, and every
//! `unsafe` block says why it is sound. `#![deny(unsafe_code)]` in `lib.rs` and the app's
//! `unsafe_confined.rs` refuse `unsafe` anywhere else in the crate.

pub(crate) mod model_weights;
#[cfg(windows)]
pub(crate) mod windows;
