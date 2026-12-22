//! Stopping one dev server the page was offered in a port's row.

use std::path::Path;

use serde::Serialize;

#[cfg_attr(not(test), expect(dead_code, reason = "the stop is still a stub"))]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(
    tag = "status",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum ServerStop {
    Stopped {
        /// What the process held just before the signal.
        memory_bytes: Option<u64>,
    },
    StillRunning,
    /// Another process under the same session listens on the port.
    Again,
    /// The offer is gone or its process is not the same any more, so nothing was sent.
    Changed,
}

/// Stops the server of offer `offer_id` and logs the signal in `log_folder` first. No process of
/// `acp_pids` is ever signalled. `None`: not now, and nothing was sent.
pub(super) fn stop(
    _root: &Path,
    _offer_id: u64,
    _acp_pids: &[u32],
    _log_folder: &Path,
) -> Option<ServerStop> {
    None
}
