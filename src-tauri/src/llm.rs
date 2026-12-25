//! What the app asks a model, and what of it leaves the computer. What other modules may ask stands
//! here and, for search by meaning, in `meaning`. The compiler refuses them everything else below but
//! `commands`, which the structure rules leave to `lib.rs` (T24). The requests, their log and the keys
//! are the crate `model-calls`; only this module and `secrets` name it.
//!
//! A key never crosses to the page and leaves this process only for the host it is for. A body
//! another module sends goes out only with the line the transfer log already holds for it. Nothing
//! is asked without a person's press.

mod agent_turn;
pub(crate) mod commands;
mod folder_side;
mod requests;
mod source;
mod verify;

pub(crate) use model_calls::meaning;
use model_calls::{chat, fetch, http, local_endpoint, logged};

#[cfg(test)]
mod tests;

// What does a model say, and who may stop it?

/// Ends the requests and turns of a window that went, or of every window.
pub(crate) use agent_turn::command::end_requests_of;
/// What a model answered, with the line's host and time.
pub(crate) use chat::LlmChatEcho;
/// Holds the request the page prepared, for work that its Stop ends.
pub(crate) use requests::claim_request;
/// The question about commits and pull requests, to a model on this computer; the whole of it, its
/// line and its Stop included.
pub(crate) use source::{SourceModelCapacity, SourceQuestion, ask_about_sources};

// What does a turn need of the folder? The tool server answers, and the root installs it.

/// A tool as the model sees it, and its input schema as the page held it.
pub(crate) use agent_turn::{ordered_json::tool_schema, provider::AgentTool};
/// What the tool server answered to a call, and to a write the person applied.
pub(crate) use agent_turn::{protocol::ApplyHeldReply, tool_branches::ServerReply};
/// What the questions of a [`FolderSide`] carry.
pub(crate) use folder_side::{Conversation, ToolCall, WriteToHold};
/// The questions a turn asks, and the one that is installed.
pub(crate) use folder_side::{FolderSide, InstalledFolderSide, TurnUndo};

// How does another module reach the network? A body goes with its line, and a GET has no body.

/// One GET over https, with no line in the transfer log.
pub(crate) use fetch::Get;
/// Every TLS client in the process needs it once, the updater's too.
pub(crate) use http::install_tls_provider;
/// What ends a [`Get`] early, who receives its answer as it comes, and why it failed.
pub(crate) use http::{Failure, Flow, Receive, Stop};
/// [`send_with_line`] with a planted answer.
#[cfg(test)]
pub(crate) use logged::answer_with_line;
/// One request with a body, sent once to the host and with the bytes its line names.
pub(crate) use logged::{EndOfAnswer, LoggedPost, send_with_line};

/// The updater plugin has no TLS of its own: its HTTPS is the feature this crate names on the
/// reqwest both link. This stops compiling when a plugin release links another reqwest, whose
/// update checks would fail with every test green.
const _: fn(tauri_plugin_updater::UpdaterBuilder) -> tauri_plugin_updater::UpdaterBuilder =
    |updater| updater.configure_client(|client: reqwest::ClientBuilder| client);
