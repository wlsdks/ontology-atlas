//! The commands of the page that ask Git, with the shapes of their answers. Only the app's root names
//! them, to register them.
//!
//! A line takes a whole file, as a command is a function and two macros of Tauri's: what is no
//! command there and no answer of one is `pub(super)` at most.

pub(crate) use super::briefing::prs::cache::*;
pub(crate) use super::briefing::prs::inventory::*;
pub(crate) use super::briefing::prs::*;
pub(crate) use super::briefing::source_chat::*;
pub(crate) use super::briefing::*;
pub(crate) use super::commits::*;
pub(crate) use super::discard::*;
pub(crate) use super::document::version_text::*;
pub(crate) use super::document::*;
pub(crate) use super::enclosing::*;
pub(crate) use super::held_text::*;
pub(crate) use super::identity::*;
pub(crate) use super::incoming::*;
pub(crate) use super::merge_stop::*;
pub(crate) use super::passages::*;
pub(crate) use super::recheck::causes::*;
pub(crate) use super::recheck::cited::*;
pub(crate) use super::recheck::*;
pub(crate) use super::releases::*;
pub(crate) use super::remote::*;
pub(crate) use super::repository_changes::*;
pub(crate) use super::repository_commit::*;
pub(crate) use super::repository_history::opened::*;
pub(crate) use super::repository_history::*;
pub(crate) use super::setup::*;
pub(crate) use super::snapshot::*;
pub(crate) use super::status::*;
pub(crate) use super::summary_freshness::*;
