//! What Atlas holds of this computer. No other code decides when its processes are listed, except
//! to verify them again before an act on one of them ([`listed_processes`], [`with_folders`]).
//!
//! A [`ProcessFacts`] names folders of the person, so nothing here can be printed or serialized.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod agent_tool;
mod limits;
mod listing;
mod process_table;

/// What a read of this crate answers.
pub use actor_kit::Known;
pub use agent_tool::AgentTool;
pub use limits::TABLE_KEPT_FOR;
pub use listing::{
    Birth, Listing, ProcessFacts, listed_processes, self_and_ancestors, with_folders,
};
pub use process_table::{MachineFacts, ProcessTable};
