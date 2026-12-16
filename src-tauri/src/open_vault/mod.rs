//! The folder each window has open, held in Rust: its identity, revision and graph snapshot,
//! and the latest request of each kind asked about it. `src/shared/lib/open-vault/` is the only
//! TypeScript that calls these commands; their messages are typed in `protocol.rs`.
//!
//! A window's open lasts until it sends a snapshot asking for a new open, reloads or closes;
//! any of these cancels every job of the open it replaces. A layout request and a project ranking
//! carry their own input and are numbered per window, not per open (`layout.rs`, `search.rs`):
//! only a reload or a closed window forgets those numbers.
//!
//! Known limit: a layout request the old page sent just before a reload, arriving after it, starts
//! the new page's numbering at its own number, and the new page's lower numbers are refused as
//! `cancelled` until they pass it. A per-page epoch on the wire would close it.

pub(crate) mod layout;
pub(crate) mod pool;
pub(crate) mod protocol;
mod requests;
pub(crate) mod search;
pub(crate) mod snapshot;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use tauri::ipc::{InvokeBody, Request};

use pool::{Pool, run_on};
use protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use requests::{Cancellation, RequestRegistry};
use snapshot::{GraphSnapshot, SnapshotMessage, decode_snapshot};

/// One window's open folder at its newest revision.
struct OpenFolder {
    identity: OpenVaultIdentity,
    snapshot: Arc<GraphSnapshot>,
    requests: Arc<RequestRegistry>,
}

#[derive(Default)]
pub(crate) struct OpenVaults {
    by_window: Mutex<HashMap<String, OpenFolder>>,
    last_open_id: Mutex<u32>,
    /// Each window's newest layout and project ranking numbers.
    numbered_by_window: Mutex<HashMap<String, Arc<RequestRegistry>>>,
}

impl OpenVaults {
    /// Keeps `message.snapshot` as the next revision of the open it names, or as revision 1 of a
    /// new open when it names none (open id 0).
    fn accept_snapshot(
        &self,
        window: &str,
        message: SnapshotMessage,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let mut by_window = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let snapshot = Arc::new(message.snapshot);
        if message.open_id == 0 {
            let identity = OpenVaultIdentity {
                open_id: self.next_open_id(),
                revision: 1,
            };
            let replaced = by_window.insert(
                window.to_string(),
                OpenFolder {
                    identity,
                    snapshot,
                    requests: Arc::default(),
                },
            );
            if let Some(replaced) = replaced {
                replaced.requests.close();
            }
            return Ok(identity);
        }
        let open = by_window
            .get_mut(window)
            .filter(|open| open.identity.open_id == message.open_id)
            .ok_or(OpenVaultError::StaleOpen)?;
        open.identity.revision = open.identity.revision.wrapping_add(1);
        open.snapshot = snapshot;
        Ok(open.identity)
    }

    /// Never 0, which a snapshot sends to ask for a new open.
    fn next_open_id(&self) -> u32 {
        let mut last = self
            .last_open_id
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *last = last.checked_add(1).unwrap_or(1);
        *last
    }

    /// The snapshot a request was asked on and its claim to be the newest of its kind; refused
    /// when the window has opened another folder or moved past the request's revision.
    pub(crate) fn begin_request(
        &self,
        window: &str,
        stamp: RequestStamp,
        kind: RequestKind,
    ) -> Result<(Arc<GraphSnapshot>, Cancellation), OpenVaultError> {
        let by_window = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let open = by_window
            .get(window)
            .filter(|open| open.identity.open_id == stamp.open_id)
            .ok_or(OpenVaultError::StaleOpen)?;
        if open.identity.revision != stamp.revision {
            return Err(OpenVaultError::StaleRevision);
        }
        let cancellation = open.requests.begin(kind, stamp.request)?;
        Ok((Arc::clone(&open.snapshot), cancellation))
    }

    /// Makes `number` the window's newest layout request, which outdates every older one of the
    /// window; a number at or below one already seen is refused as `cancelled`.
    pub(crate) fn begin_layout(
        &self,
        window: &str,
        number: u32,
    ) -> Result<Cancellation, OpenVaultError> {
        self.begin_numbered(window, RequestKind::Layout, number)
    }

    /// [`Self::begin_layout`] for a project ranking.
    pub(crate) fn begin_projects(
        &self,
        window: &str,
        number: u32,
    ) -> Result<Cancellation, OpenVaultError> {
        self.begin_numbered(window, RequestKind::Projects, number)
    }

    fn begin_numbered(
        &self,
        window: &str,
        kind: RequestKind,
        number: u32,
    ) -> Result<Cancellation, OpenVaultError> {
        let registry = Arc::clone(
            self.numbered_by_window
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .entry(window.to_string())
                .or_default(),
        );
        registry.begin(kind, number)
    }

    /// The newest snapshot the window's open holds.
    fn snapshot_of(&self, window: &str) -> Option<Arc<GraphSnapshot>> {
        self.by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .get(window)
            .map(|open| Arc::clone(&open.snapshot))
    }

    /// Ends the window's open and forgets its layout and ranking numbers: a reload or a closed
    /// window has nobody left to answer, and a reloaded page numbers its requests from 1 again.
    pub(crate) fn forget_window(&self, window: &str) {
        let removed = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(window);
        if let Some(removed) = removed {
            removed.requests.close();
        }
        let numbered = self
            .numbered_by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(window);
        if let Some(numbered) = numbered {
            numbered.close();
        }
    }
}

/// Takes one revision's names from the WebView as the bytes `snapshot.rs` reads and answers with
/// the identity it is now known by. Decoding runs on the read pool; a body over
/// `SNAPSHOT_BYTES_MAX` is refused as `snapshot-malformed` before it is read.
#[tauri::command]
pub(crate) async fn open_vault_snapshot(
    webview: tauri::Webview,
    state: tauri::State<'_, OpenVaults>,
    request: Request<'_>,
) -> Result<OpenVaultIdentity, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::SnapshotMalformed.into());
    };
    let body = body.clone();
    let message = run_on(Pool::Read, move || decode_snapshot(&body)).await?;
    let identity = state.accept_snapshot(webview.label(), message)?;
    if let Some(snapshot) = state.snapshot_of(webview.label()) {
        search::prepare_names(snapshot);
    }
    Ok(identity)
}
