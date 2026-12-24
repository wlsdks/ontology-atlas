//! What the app asks a model, and what of it leaves the computer. What other modules may ask stands
//! here, and the compiler refuses them everything below but `commands`, which the structure rules
//! leave to `lib.rs` (T24).
//!
//! A key never crosses to the page and leaves this process only for the host it is for. A body
//! another module sends goes out only with the line the transfer log already holds for it. Nothing
//! is asked without a person's press.

mod agent_turn;
mod chat;
mod cloud_model;
pub(crate) mod commands;
mod embed;
mod fetch;
mod folder_side;
mod http;
mod local_endpoint;
mod logged;
mod requests;
mod verify;

#[cfg(test)]
mod tests;

// What does a model say, and who may stop it?

/// Ends the requests and turns of a window that went, or of every window.
pub(crate) use agent_turn::command::end_requests_of;
/// What a model answered, with the line's host and time.
pub(crate) use chat::LlmChatEcho;
/// The question about commits and pull requests, to a model on this computer; the whole of it, its
/// line and its Stop included.
pub(crate) use chat::source::{SourceModelCapacity, SourceQuestion, ask_about_sources};
/// Holds the request the page prepared, for work that its Stop ends.
pub(crate) use requests::claim_request;

// What does a turn need of the folder? The tool server answers, and the root installs it.

/// A tool as the model sees it, and its input schema as the page held it.
pub(crate) use agent_turn::{ordered_json::tool_schema, provider::AgentTool};
/// What the tool server answered to a call, and to a write the person applied.
pub(crate) use agent_turn::{protocol::ApplyHeldReply, tool_branches::ServerReply};
/// What the questions of a [`FolderSide`] carry.
pub(crate) use folder_side::{Conversation, ToolCall, WriteToHold};
/// The questions a turn asks, and the one that is installed.
pub(crate) use folder_side::{FolderSide, InstalledFolderSide};

// What does a text mean, as numbers? Asked of the built-in model or of a runner on this computer.

/// Why there are no numbers, by the code the page has words for.
pub(crate) use embed::EmbedError;
/// A runner on this computer; any other address is refused before anything is asked.
pub(crate) use embed::LocalRunner;
/// The longest passage or question a source takes, in characters.
pub(crate) use embed::MAX_PASSAGE_CHARS;
/// The model Atlas downloads and runs in a process of its own.
pub(crate) use embed::builtin::client::BuiltinModel;
/// The built-in model over a store a measurement prepared.
#[cfg(test)]
pub(crate) use embed::builtin::measured::{model_of_measured_store, serve_measured_store};
/// The built-in model's process: whether this one was started as it, and its whole run.
pub(crate) use embed::builtin::worker::{is_embed_worker, run_embed_worker};
/// How far the built-in model's download and conversion are, and where it runs.
pub(crate) use embed::builtin::{ModelProgress, ModelStage, infer::ModelRuntime};
/// Refuses what [`LocalRunner`] would, and asks the runner nothing: it may not even run.
pub(crate) use embed::check_runner_address_and_model;
/// The embedding models a runner lists.
pub(crate) use embed::runner_embedding_models;
/// Ends a build and wakes it if it waits for its turn.
pub(crate) use embed::turn_wait::stop_embedding;
/// Any source of vectors, and one build with it. A source writes its own lines, in the folder the
/// caller names: the caller answers for that folder's grant.
pub(crate) use embed::{BuildPlan, EmbedSession, Embedder, RunEnd};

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
pub(crate) use logged::{LoggedPost, OutcomeWord, send_with_line};
