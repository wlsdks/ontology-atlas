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
pub use super::discard::*;
pub use super::document::*;
pub use super::enclosing::*;
pub use super::held_text::*;
pub use super::identity::*;
pub use super::incoming::*;
pub use super::merge_stop::*;
pub use super::recheck::causes::*;
pub use super::recheck::*;
pub use super::releases::*;
pub use super::remote::*;
pub use super::repository_changes::*;
pub use super::repository_commit::*;
pub use super::repository_history::opened::*;
pub use super::repository_history::*;
pub use super::setup::*;
pub use super::snapshot::*;
pub use super::status::*;
pub use super::summary_freshness::*;
pub use super::turn::*;
