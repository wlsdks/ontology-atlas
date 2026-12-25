//! Undo for what an agent turn wrote to a vault, without Git: a content-addressed copy of the
//! vault's Markdown and its two binding files, taken as the turn starts and kept in the app's data
//! folder, and the write groups the turn made. It works in a folder that is not a repository,
//! never runs `git`, and never reads or writes `.git`.

mod agent_window;
mod content_store;
mod conversation_record;
mod cut_short_turn;
mod durable_write;
mod held_back;
mod tools_at_work;
mod undo_error;
mod undo_store;
mod vault_scan;
mod vault_writer;

pub use agent_window::AgentWindow;
pub use conversation_record::{ChangedByOthers, NotSeen};
pub use cut_short_turn::CutShortTurn;
pub use held_back::HeldBack;
pub use tools_at_work::{NextScan, ToolMay, ToolsAtWork};
pub use undo_error::UndoError;
pub use undo_store::{
    ChangedFile, ChangedGroup, ConversationChanges, EveryMark, FileChange, KEEP_COPY_BYTES,
    KEEP_RECORDS_FOR_DAYS, MarkedBy, MarkedStore, RefusedFile, RefusedGroup, TurnBegun,
    UndoOutcome, UndoStore,
};
pub use vault_scan::{BINDING_FILES, ScanCost, tracks};
pub use vault_writer::VaultWriter;

#[cfg(test)]
mod fault_tests;
#[cfg(test)]
mod tests;
