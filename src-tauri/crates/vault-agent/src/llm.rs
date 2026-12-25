//! A model's turn with the folder's tools, and the checks and tickets of a request the page makes. The
//! requests, their log and the keys are the crate `model-calls`. The compiler refuses the others
//! everything below but what is named here and `commands`, which the app leaves to its root (T24).
//!
//! A key never crosses to the page and leaves this process only for the host it is for. Nothing is
//! asked without a person's press.

mod agent_turn;
pub mod commands;
mod folder_side;
mod requests;
mod secrets;
mod verify;

use model_calls::{chat, http, local_endpoint, logged};

#[cfg(all(test, unix))]
mod tests {
    mod tool_replies;
}

/// Ends the requests and turns of a window that went, or of every window.
pub use agent_turn::command::end_requests_of;

// What does a turn need of the folder? The tool server answers, and the root installs it.

/// A tool as the model sees it, and its input schema as the page held it.
pub(crate) use agent_turn::{ordered_json::tool_schema, provider::AgentTool};
/// What the tool server answered to a call, and to a write the person applied.
pub(crate) use agent_turn::{protocol::ApplyHeldReply, tool_branches::ServerReply};
/// The questions a turn asks, and the one that is installed.
pub use folder_side::InstalledFolderSide;
/// What the questions of a [`FolderSide`] carry.
pub(crate) use folder_side::{Conversation, ToolCall, WriteToHold};
pub(crate) use folder_side::{FolderSide, TurnUndo};
