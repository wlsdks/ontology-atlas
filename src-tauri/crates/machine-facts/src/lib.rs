//! What Atlas holds of this computer: which processes run, and what they spend. No other code decides
//! when they are read, except to verify a process again before an act on it ([`listed_processes`],
//! [`with_folders`]).
//!
//! A [`ProcessFacts`] and a [`Load`] name folders, programs and ports of the person, so nothing here
//! can be printed or serialized.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod agent_tool;
mod limits;
mod listing;
mod load;
mod owner;
mod process_table;

/// What a read of this crate answers.
pub use actor_kit::Known;
pub use agent_tool::AgentTool;
pub use limits::TABLE_KEPT_FOR;
pub use listing::{
    Birth, Listing, ProcessFacts, listed_processes, self_and_ancestors, with_folders,
};
pub use load::{Load, ProcessLoad, Program, Runtime, ScriptName, TellsGitWatcher};
pub use owner::{HeldLoad, LoadReader, MachineFacts};
pub use process_table::{ProcessTable, SHELLS};
