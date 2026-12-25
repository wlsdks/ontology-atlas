//! Conversations the engine holds. For each this module starts the program, carries its lines, reads
//! what the judge needs from the disk, and takes the judge's allows through the door.

mod facts;
mod held;
mod host;
pub(crate) mod operations;
mod start;
#[cfg(test)]
mod tests;
mod undo;

pub(crate) use facts::{CheckDocument, DocumentCheck};
pub(crate) use held::{Conversations, NeedsOfConversations};
