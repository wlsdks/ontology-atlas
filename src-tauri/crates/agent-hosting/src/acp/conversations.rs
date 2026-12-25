//! Conversations the engine holds. For each this module starts the program, carries its lines, reads
//! what the judge needs from the disk, and takes the judge's allows through the door.

mod facts;
mod held;
mod host;
mod kept_allow;
pub mod operations;
mod start;
mod switch;
#[cfg(all(unix, any(test, feature = "test-hooks")))]
pub mod test_support;
#[cfg(test)]
#[cfg(unix)]
mod tests;
mod undo;

pub use facts::DocumentCheck;
pub use held::{Conversations, NeedsOfConversations};
