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
mod talk;
#[cfg(unix)]
mod wire;

#[cfg(unix)]
pub use atlas_side::{Found, Leaves, NotTaken, Taken, leave, take};
#[cfg(unix)]
pub use holder::run;
#[cfg(unix)]
pub use wire::Span;

/// In the holder's folder, which only this account can open.
#[cfg(unix)]
const SOCKET: &str = "held";

#[cfg(unix)]
fn is_ours_alone(folder: &std::path::Path) -> bool {
    use std::os::unix::fs::MetadataExt as _;
    std::fs::symlink_metadata(folder).is_ok_and(|entry| {
        entry.is_dir()
            && entry.uid() == rustix::process::getuid().as_raw()
            && entry.mode().trailing_zeros() >= 6
    })
}
