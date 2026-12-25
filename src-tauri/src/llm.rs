//! What the app asks a model, and what of it leaves the computer. What other modules may ask stands
//! here and, for search by meaning, in `meaning`. The compiler refuses them everything else below but
//! `commands`, which the structure rules leave to `lib.rs` (T24). The requests, their log and the keys
//! are the crate `model-calls`; only this module and `secrets` name it. A turn with the folder's tools is the crate `vault-agent`.
//!
//! A key never crosses to the page and leaves this process only for the host it is for. A body
//! another module sends goes out only with the line the transfer log already holds for it. Nothing
//! is asked without a person's press.

pub(crate) mod commands;

pub(crate) use model_calls::meaning;
use model_calls::{fetch, http};

#[cfg(test)]
mod tests;

/// The folder and its tools as a turn asks them, which the root installs.
pub(crate) use vault_agent::llm::InstalledFolderSide;
/// Ends the requests and turns of a window that went, or of every window.
pub(crate) use vault_agent::llm::end_requests_of;

// How does another module reach the network? A GET has no body.

/// One GET over https, with no line in the transfer log.
pub(crate) use fetch::Get;
/// Every TLS client in the process needs it once, the updater's too.
pub(crate) use http::install_tls_provider;
/// What ends a [`Get`] early, who receives its answer as it comes, and why it failed.
pub(crate) use http::{Failure, Flow, Receive, Stop};

/// The updater plugin has no TLS of its own: its HTTPS is the feature this crate names on the
/// reqwest both link. This stops compiling when a plugin release links another reqwest, whose
/// update checks would fail with every test green.
const _: fn(tauri_plugin_updater::UpdaterBuilder) -> tauri_plugin_updater::UpdaterBuilder =
    |updater| updater.configure_client(|client: reqwest::ClientBuilder| client);
