//! The latest request number per kind for one open folder. A job holds a [`Cancellation`] and
//! checks it inside its loops; an outdated job stops and answers `cancelled`, so only the newest
//! request of each kind is ever answered.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

use super::protocol::{OpenVaultError, RequestKind};

#[derive(Debug, Default)]
pub(crate) struct RequestRegistry {
    latest_layout: AtomicU32,
    latest_hex_layout: AtomicU32,
    latest_neural_layout: AtomicU32,
    latest_branch_layout: AtomicU32,
    latest_search: AtomicU32,
    latest_index_filter: AtomicU32,
    latest_documents_filter: AtomicU32,
    latest_similar_title: AtomicU32,
    latest_projects: AtomicU32,
    latest_documents: AtomicU32,
    latest_document_bodies: AtomicU32,
    latest_desk_read: AtomicU32,
    latest_desk: AtomicU32,
    /// Set when the window opens another folder or closes: every job of this open is outdated.
    closed: AtomicBool,
}

impl RequestRegistry {
    /// Makes `number` the newest request of `kind`. A number at or below one already seen
    /// arrived late and is refused at once.
    pub(crate) fn begin(
        self: &Arc<Self>,
        kind: RequestKind,
        number: u32,
    ) -> Result<Cancellation, OpenVaultError> {
        let cancellation = Cancellation {
            registry: Arc::clone(self),
            kind,
            number,
        };
        let previous = self.latest(kind).fetch_max(number, Ordering::SeqCst);
        if previous >= number {
            return Err(OpenVaultError::Cancelled);
        }
        cancellation.check()?;
        Ok(cancellation)
    }

    pub(crate) fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
    }

    fn latest(&self, kind: RequestKind) -> &AtomicU32 {
        match kind {
            RequestKind::Layout => &self.latest_layout,
            RequestKind::HexLayout => &self.latest_hex_layout,
            RequestKind::NeuralLayout => &self.latest_neural_layout,
            RequestKind::BranchLayout => &self.latest_branch_layout,
            RequestKind::Search => &self.latest_search,
            RequestKind::IndexFilter => &self.latest_index_filter,
            RequestKind::DocumentsFilter => &self.latest_documents_filter,
            RequestKind::SimilarTitle => &self.latest_similar_title,
            RequestKind::Projects => &self.latest_projects,
            RequestKind::Documents => &self.latest_documents,
            RequestKind::DocumentBodies => &self.latest_document_bodies,
            RequestKind::DeskRead => &self.latest_desk_read,
            RequestKind::Desk => &self.latest_desk,
        }
    }
}

/// One request's claim to be the newest of its kind.
#[derive(Debug)]
pub(crate) struct Cancellation {
    registry: Arc<RequestRegistry>,
    kind: RequestKind,
    number: u32,
}

impl Cancellation {
    /// Two atomic loads: cheap enough for every layout iteration and every 1,024 names.
    pub(crate) fn is_cancelled(&self) -> bool {
        self.registry.closed.load(Ordering::SeqCst)
            || self.registry.latest(self.kind).load(Ordering::SeqCst) != self.number
    }

    pub(crate) fn check(&self) -> Result<(), OpenVaultError> {
        if self.is_cancelled() {
            Err(OpenVaultError::Cancelled)
        } else {
            Ok(())
        }
    }
}
