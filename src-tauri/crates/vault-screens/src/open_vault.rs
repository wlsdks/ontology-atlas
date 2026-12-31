//! The folder each window has open, held in Rust: its identity, revision and prepared names,
//! and the latest request of each kind asked about it. `src/shared/lib/open-vault/` is the only
//! TypeScript that calls these commands; their messages are typed in `protocol.rs`. What other modules
//! may ask stands here, and everything below is private but `commands`, which the structure rules
//! leave to `lib.rs` (T24).
//!
//! `open_vault_start` opens a folder (`session.rs`) and only Rust numbers its revisions: the
//! watcher's batches move it, never the page. A window's open lasts until it opens another folder,
//! reloads or closes; any of these cancels every job of the open it replaces. A layout request
//! carries its own input and is numbered per window, not per open (`layout.rs`): only a reload or a
//! closed window forgets that number.
//!
//! Known limit: a layout request the old page sent just before a reload, arriving after it, starts
//! the new page's numbering at its own number, and the new page's lower numbers are refused as
//! `cancelled` until they pass it. A per-page epoch on the wire would close it.

mod changes;
pub mod commands;
mod document_answers;
mod edit;
mod evidence;
mod for_you;
mod graph_answers;
mod history_stamp;
mod layout;
mod library;
mod listed_folder;
mod map_analysis_record;
mod parts_in_flight;
mod picked_folder;
mod pool;
mod protocol;
mod recorded_unknowns;
mod requests;
mod search;
mod session;
mod snapshot;
mod tree_facts;
mod validation;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod session_tests;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};

use tauri::{Manager, Runtime};

use protocol::{RequestKind, RequestStamp};
use requests::{Cancellation, RequestRegistry};
use snapshot::PreparedSnapshot;

pub use evidence::concept_code_folder;
/// Where files stand on the map of the folder a window holds.
pub use evidence::places::{
    FilesAndCode, HeldMap, Reach, belongings_of_files, concept_names, folder_of_map,
    places_of_files,
};
/// Whether a panic's message holds words of a vault, which the log never does.
pub use layout::withholds_message;
/// The answer about a picked folder, whose TypeScript the app writes with those of another area.
#[cfg(feature = "typescript")]
pub use picked_folder::OpenedFolder;
#[cfg(test)]
pub(crate) use pool::while_every_thread_is_busy;
/// Work the size of a vault, on threads of its own.
pub use pool::{Pool, run_on};
pub use protocol::{OpenVaultError, OpenVaultIdentity};
pub use session::HeldFolders;

/// Gives the app what each window's open folder is held in.
pub fn manage<R: Runtime>(app: tauri::Builder<R>) -> tauri::Builder<R> {
    app.manage(OpenVaults::default())
        .manage(session::HeldFolders::default())
        .manage(parts_in_flight::PagesTaking::default())
        .manage(search::desk::QuestionDesks::default())
}

/// A folder changed on the disk: the windows that hold it move to its next revision.
pub fn folder_changed<R: Runtime>(
    app: &impl Manager<R>,
    root: &Path,
    batch: &granted_vault::VaultChangeBatch,
) {
    app.state::<session::HeldFolders>()
        .folder_changed(root, batch);
}

/// The window reloaded or closed, so nobody is left to answer.
pub fn forget_window<R: Runtime>(app: &impl Manager<R>, window: &str) {
    app.state::<session::HeldFolders>().forget_window(window);
    app.state::<OpenVaults>().forget_window(window);
    app.state::<search::desk::QuestionDesks>()
        .forget_window(window);
}

/// One window's open folder at its newest revision.
struct OpenFolder {
    identity: OpenVaultIdentity,
    /// Every name of the revision, prepared once as the held folder told them.
    names: Arc<PreparedSnapshot>,
    requests: Arc<RequestRegistry>,
}

#[derive(Default)]
pub struct OpenVaults {
    by_window: Mutex<HashMap<String, OpenFolder>>,
    last_open_id: Mutex<u32>,
    /// Each window's newest layout number.
    numbered_by_window: Mutex<HashMap<String, Arc<RequestRegistry>>>,
}

impl OpenVaults {
    /// Holds a snapshot's names as Rust's held folder would tell them: a new open at revision 1 when
    /// the message names none (0), else the next revision of the window's open.
    #[cfg(test)]
    fn accept_snapshot(
        &self,
        window: &str,
        message: &snapshot::SnapshotMessage,
    ) -> Result<OpenVaultIdentity, OpenVaultError> {
        let names = Arc::new(PreparedSnapshot::new(&message.snapshot));
        let identity = if message.open_id == 0 {
            OpenVaultIdentity {
                open_id: self.next_open_id(),
                revision: 1,
            }
        } else {
            let by_window = self
                .by_window
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            let open = by_window
                .get(window)
                .filter(|open| open.identity.open_id == message.open_id)
                .ok_or(OpenVaultError::StaleOpen)?;
            OpenVaultIdentity {
                revision: open.identity.revision.wrapping_add(1),
                ..open.identity
            }
        };
        self.accept_held(window, identity, names);
        Ok(identity)
    }

    /// Never 0, so no open is ever named by nothing.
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
