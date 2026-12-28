//! The commands of the page that ask Git, with the shapes of their answers. Only the app's root names
//! them, to register them.
//!
//! A line takes a whole file, as a command is a function and two macros of Tauri's: what is no
//! command there and no answer of one is `pub(super)` at most.

pub use super::briefing::prs::cache::*;
pub use super::briefing::prs::inventory::*;
pub use super::briefing::prs::*;
pub use super::briefing::source_chat::*;
pub use super::briefing::source_model::*;
pub use super::briefing::*;
pub use super::commits::*;
pub use super::enclosing::*;
pub use super::incoming::*;
pub use super::releases::*;

pub use super::repository_history::opened::*;
pub use super::repository_history::*;
pub use super::setup::*;
pub use super::status::*;
