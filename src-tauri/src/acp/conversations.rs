//! Conversations the engine holds. For each this module starts the program, carries its lines, reads
//! what the judge needs from the disk, and takes the judge's allows through the door.

mod facts;
mod held;
mod host;
mod kept_allow;
pub(crate) mod operations;
mod start;
mod switch;
#[cfg(test)]
#[cfg(unix)]
pub(crate) mod tests;
mod undo;

pub(crate) use facts::DocumentCheck;
pub(crate) use held::{Conversations, NeedsOfConversations};
