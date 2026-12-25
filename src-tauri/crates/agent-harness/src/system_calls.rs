//! The only code in this crate that is `unsafe`: a thread's quality of service and the random source.
//! Every function exported here is safe to call, and every `unsafe` block says why it is sound.
//! `#![deny(unsafe_code)]` in `lib.rs` and the app's `unsafe_confined.rs` refuse `unsafe` anywhere else
//! in the crate.

pub(crate) mod macos;
