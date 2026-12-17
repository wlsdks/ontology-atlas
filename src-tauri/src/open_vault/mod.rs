//! The folder each window has open, held in Rust: its identity, revision and prepared names,
//! and the latest request of each kind asked about it. `src/shared/lib/open-vault/` is the only
//! TypeScript that calls these commands; their messages are typed in `protocol.rs`.
//!
//! A window's open lasts until it sends a snapshot asking for a new open, reloads or closes;
//! any of these cancels every job of the open it replaces. A layout request carries its own input
//! and is numbered per window, not per open (`layout.rs`): only a reload or a closed window forgets
//! that number.
//!
//! Known limit: a layout request the old page sent just before a reload, arriving after it, starts
//! the new page's numbering at its own number, and the new page's lower numbers are refused as
//! `cancelled` until they pass it. A per-page epoch on the wire would close it.

mod changes;
pub(crate) mod layout;
pub(crate) mod pool;
pub(crate) mod protocol;
mod requests;
pub(crate) mod search;
pub(crate) mod session;
pub(crate) mod snapshot;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod session_tests;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

use tauri::ipc::{InvokeBody, Request};

use pool::{Pool, run_on};
use protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use requests::{Cancellation, RequestRegistry};
use snapshot::{ChangeHead, PreparedSnapshot, SNAPSHOT_BYTES_MAX, change_head, changed, prepare};

/// One window's open folder at its newest revision.
struct OpenFolder {
    identity: OpenVaultIdentity,
    /// Every name prepared once, as the snapshot arrived.
    names: Arc<PreparedSnapshot>,
    requests: Arc<RequestRegistry>,
}

impl OpenFolder {
    /// The window's open, when it is the one `head` names at the very revision it changes.
    fn at<'a>(
        by_window: &'a mut HashMap<String, OpenFolder>,
        window: &str,
        head: ChangeHead,
    ) -> Result<&'a mut OpenFolder, OpenVaultError> {
        let open = by_window
            .get_mut(window)
            .filter(|open| open.identity.open_id == head.open_id)
            .ok_or(OpenVaultError::StaleOpen)?;
        if open.identity.revision != head.base_revision {
            return Err(OpenVaultError::StaleRevision);
        }
        Ok(open)
    }

    fn accept(&mut self, names: Arc<PreparedSnapshot>) -> OpenVaultIdentity {
        self.identity.revision = self.identity.revision.wrapping_add(1);
        self.names = names;
        self.identity
    }
}

#[derive(Default)]
pub(crate) struct OpenVaults {
    by_window: Mutex<HashMap<String, OpenFolder>>,
    last_open_id: Mutex<u32>,
    /// Each window's newest layout number.
    numbered_by_window: Mutex<HashMap<String, Arc<RequestRegistry>>>,
}

impl OpenVaults {
    /// Keeps `names` as the next revision of the open `open_id` names, or as revision 1 of a new
    /// open when it names none (0).
    fn accept_whole(
        &self,
        window: &str,
        open_id: u32,
        names: PreparedSnapshot,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let mut by_window = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let names = Arc::new(names);
        if open_id == 0 {
            let identity = OpenVaultIdentity {
                open_id: self.next_open_id(),
                revision: 1,
            };
            let replaced = by_window.insert(
                window.to_string(),
                OpenFolder {
                    identity,
                    names,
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
            .filter(|open| open.identity.open_id == open_id)
            .ok_or(OpenVaultError::StaleOpen)?;
        Ok(open.accept(names))
    }

    #[cfg(test)]
    fn accept_snapshot(
        &self,
        window: &str,
        message: snapshot::SnapshotMessage,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let names = PreparedSnapshot::new(&message.snapshot);
        self.accept_whole(window, message.open_id, names)
    }

    /// The names of the very revision `head` changes, or why the change fits nothing held here.
    fn base_of(
        &self,
        window: &str,
        head: ChangeHead,
    ) -> Result<Arc<PreparedSnapshot>, OpenVaultError> {
        let mut by_window = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        OpenFolder::at(&mut by_window, window, head).map(|open| Arc::clone(&open.names))
    }

    /// Keeps `names` as the revision after the one `head` names, if that is still the newest: a
    /// snapshot that arrived while the change was read stands.
    fn accept_change(
        &self,
        window: &str,
        head: ChangeHead,
        names: PreparedSnapshot,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let mut by_window = self
            .by_window
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let open = OpenFolder::at(&mut by_window, window, head)?;
        Ok(open.accept(Arc::new(names)))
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

    /// The names a request was asked on and its claim to be the newest of its kind; refused
    /// when the window has opened another folder or moved past the request's revision.
    pub(crate) fn begin_request(
        &self,
        window: &str,
        stamp: RequestStamp,
        kind: RequestKind,
    ) -> Result<(Arc<PreparedSnapshot>, Cancellation), OpenVaultError> {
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
        Ok((Arc::clone(&open.names), cancellation))
    }

    /// Makes `number` the window's newest layout request of `kind`, a view's, which outdates every
    /// older one; a number at or below one already seen is refused as `cancelled`.
    pub(crate) fn begin_layout(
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

    /// Ends the window's open and forgets its layout number: a reload or a closed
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

/// Takes the open folder's next revision from the WebView and answers with the identity it is now
/// known by: whole, as the bytes `name_match::wire` calls a snapshot, or as a change of the newest
/// revision. Reading and preparing run on the read pool, one body at a time, so the memory one body
/// may take is also the most they take together. A body over `SNAPSHOT_BYTES_MAX`, or a revision
/// that would be, is refused as `snapshot-malformed`; a change of another open or revision as
/// `stale-open` or `stale-revision`. A refusal leaves the newest revision as it was.
#[tauri::command]
pub(crate) async fn open_vault_snapshot(
    webview: tauri::Webview,
    state: tauri::State<'_, OpenVaults>,
    request: Request<'_>,
) -> Result<OpenVaultIdentity, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::SnapshotMalformed.into());
    };
    if body.len() > SNAPSHOT_BYTES_MAX {
        return Err(OpenVaultError::SnapshotMalformed.into());
    }
    let window = webview.label();
    let Some(head) = change_head(body)? else {
        let body = body.clone();
        let (open_id, names) = run_on(Pool::Read, move || prepare(&body)).await?;
        return Ok(state.accept_whole(window, open_id, names)?);
    };
    let base = state.base_of(window, head)?;
    let body = body.clone();
    let names = run_on(Pool::Read, move || changed(&base, &body)).await?;
    Ok(state.accept_change(window, head, names)?)
}
