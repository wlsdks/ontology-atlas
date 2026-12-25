//! What a text means, as numbers, for search by meaning: asked of the built-in model or of a runner on
//! this computer.

/// Why there are no numbers, by the code the page has words for.
pub use super::embed::EmbedError;
/// A runner on this computer; any other address is refused before anything is asked.
pub use super::embed::LocalRunner;
/// The longest passage or question a source takes, in characters.
pub use super::embed::MAX_PASSAGE_CHARS;
/// The model Atlas downloads and runs in a process of its own.
pub use super::embed::builtin::client::BuiltinModel;
/// The built-in model over a store a measurement prepared.
#[cfg(any(test, feature = "test-hooks"))]
pub use super::embed::builtin::measured::{model_of_measured_store, serve_measured_store};
/// The built-in model's process: whether this one was started as it, and its whole run.
pub use super::embed::builtin::worker::{is_embed_worker, run_embed_worker};
/// How far the built-in model's download and conversion are, and where it runs.
pub use super::embed::builtin::{ModelProgress, ModelStage, infer::ModelRuntime};
/// Refuses what [`LocalRunner`] would, and asks the runner nothing: it may not even run.
pub use super::embed::check_runner_address_and_model;
/// The embedding models a runner lists.
pub use super::embed::runner_embedding_models;
/// Ends a build and wakes it if it waits for its turn.
pub use super::embed::turn_wait::stop_embedding;
/// Any source of vectors, and one build with it. A source writes its own lines, in the folder the
/// caller names: the caller answers for that folder's grant.
pub use super::embed::{BuildPlan, EmbedSession, Embedder, RunEnd};
