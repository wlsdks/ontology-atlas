//! Keeps the terminals of the person's agents open while Atlas is closed.
//!
//! A program in a terminal lives as long as somebody has the other side of that terminal open. So as Atlas
//! leaves it gives them to a second program, the holder, which reads for it, and the next Atlas takes all of them
//! back with what was drawn meanwhile. While Atlas is open there is no holder.

#![forbid(unsafe_code)]

#[cfg(unix)]
mod atlas_side;
pub mod control_sequences;
pub mod history;
#[cfg(unix)]
mod holder;
#[cfg(unix)]
mod wire;

#[cfg(unix)]
pub use atlas_side::{Found, Leaves, Taken, leave, take};
#[cfg(unix)]
pub use holder::run;
#[cfg(unix)]
pub use wire::Span;

/// In the holder's folder, which only this account can open.
#[cfg(unix)]
const SOCKET: &str = "held";
