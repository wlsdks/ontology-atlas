//! A value made from the vault's documents alone, kept by the session for as long as the vault
//! reads the same: every document is the very read the document cache still holds, so a file that
//! changed, appeared or went away gives the next call a new value.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use vault_document::LoadedDocument;

/// Whether `documents` are the reads `kept` were: the same files, each read once and handed out
/// again by the cache.
pub fn same_reads(kept: &[LoadedDocument], documents: &[LoadedDocument]) -> bool {
    kept.len() == documents.len()
        && kept
            .iter()
            .zip(documents)
            .all(|(old, new)| old.is_same_read(new))
}

struct Kept<T> {
    /// The reads the value was made from, in the order the vault lists them.
    documents: Vec<LoadedDocument>,
    value: Arc<T>,
}

/// The last value made from one session's vault.
pub struct KeptForReads<T> {
    kept: Mutex<Option<Kept<T>>>,
    /// Values made, not reused, since the session began.
    made: AtomicUsize,
}

impl<T> Default for KeptForReads<T> {
    fn default() -> Self {
        Self {
            kept: Mutex::new(None),
            made: AtomicUsize::new(0),
        }
    }
}

impl<T> KeptForReads<T> {
    /// The value of `documents`: the kept one when it was made from these very reads, else the one
    /// `make` returns, kept for the next call. A failure is not kept.
    pub fn try_of<E>(
        &self,
        documents: &[LoadedDocument],
        make: impl FnOnce() -> Result<T, E>,
    ) -> Result<Arc<T>, E> {
        self.try_of_from(documents, |stale| {
            // A value that no longer matches the vault is never answered from again; let it go
            // before the new one is made, so the two are not held at once.
            drop(stale);
            make()
        })
    }

    /// As [`Self::try_of`], with `make` handed the stale value and the reads it was made from,
    /// when no answer still holds it, so it can make the new value out of the old.
    pub fn try_of_from<E>(
        &self,
        documents: &[LoadedDocument],
        make: impl FnOnce(Option<(Vec<LoadedDocument>, T)>) -> Result<T, E>,
    ) -> Result<Arc<T>, E> {
        let stale = {
            let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(kept) = kept
                .as_ref()
                .filter(|kept| same_reads(&kept.documents, documents))
            {
                return Ok(Arc::clone(&kept.value));
            }
            kept.take()
        };
        let stale = stale.and_then(|kept| {
            Arc::try_unwrap(kept.value)
                .ok()
                .map(|value| (kept.documents, value))
        });
        self.made.fetch_add(1, Ordering::Relaxed);
        let value = Arc::new(make(stale)?);
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        *kept = Some(Kept {
            documents: documents.to_vec(),
            value: Arc::clone(&value),
        });
        Ok(value)
    }

    /// How many times a value was made rather than reused.
    pub fn made(&self) -> usize {
        self.made.load(Ordering::Relaxed)
    }
}
