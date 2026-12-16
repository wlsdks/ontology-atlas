//! The version of each vault file this session last gave an agent a time for, and last wrote: the
//! time and a SHA-256 of the bytes. A write that names that time as `expected_mtime` is checked
//! against those bytes, since an edit inside the clock's grain (about 16 ms on Windows, one tick
//! elsewhere) keeps a file's time. A time this session never gave is judged by the time alone.
//! A later read at the same time becomes the baseline in its place, so a write made from the
//! earlier read is checked against the later bytes: by the time alone, as before this check.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use confined_files::ModifiedTime;
use sha2::{Digest, Sha256};
use vault_document::LoadedDocument;

pub type BytesDigest = [u8; 32];

pub fn digest_of(bytes: &[u8]) -> BytesDigest {
    Sha256::digest(bytes).into()
}

#[derive(Clone, Copy)]
struct Version {
    modified: ModifiedTime,
    digest: BytesDigest,
}

/// One entry per slug, the latest given or written: bounded by the vault's files.
#[derive(Default)]
pub struct ServedVersions {
    by_slug: Mutex<HashMap<String, Version>>,
}

impl ServedVersions {
    fn versions(&self) -> std::sync::MutexGuard<'_, HashMap<String, Version>> {
        // A thread that panicked while holding the lock left whole entries behind; the session goes on.
        self.by_slug.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// `slug` was given or written at `modified` with bytes of `digest`.
    pub fn note(&self, slug: &str, modified: ModifiedTime, digest: BytesDigest) {
        self.versions()
            .insert(slug.to_string(), Version { modified, digest });
    }

    /// A read gave `document`'s time: the version it was read as.
    pub fn note_document(&self, document: &LoadedDocument) {
        if let Some(milliseconds) = document.modified_ms() {
            let modified = ModifiedTime::from_milliseconds(milliseconds);
            self.note(document.slug(), modified, document.digest());
        }
    }

    pub fn forget(&self, slug: &str) {
        self.versions().remove(slug);
    }

    /// Whether this session gave `slug` at the time `expected` with bytes other than `current`'s.
    /// `false` when its latest version of `slug` has another time, or there is none.
    pub fn gave_other_bytes(
        &self,
        slug: &str,
        expected: ModifiedTime,
        current: impl FnOnce() -> BytesDigest,
    ) -> bool {
        let Some(version) = self.versions().get(slug).copied() else {
            return false;
        };
        !version.modified.differs_from(expected) && version.digest != current()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AT: f64 = 1_797_385_181_531.25;

    #[test]
    fn only_other_bytes_at_the_time_given_are_another_version() {
        let served = ServedVersions::default();
        let given = digest_of(b"what the agent read");
        let edited = digest_of(b"a person's edit in the same tick");
        served.note("notes", ModifiedTime::from_milliseconds(AT), given);

        let at = |milliseconds| ModifiedTime::from_milliseconds(milliseconds);
        assert!(served.gave_other_bytes("notes", at(AT), || edited));
        assert!(served.gave_other_bytes("notes", at(AT + 0.5), || edited));
        assert!(!served.gave_other_bytes("notes", at(AT), || given));
        assert!(!served.gave_other_bytes("notes", at(AT + 1.0), || edited));
        assert!(!served.gave_other_bytes("other", at(AT), || edited));

        served.forget("notes");
        assert!(!served.gave_other_bytes("notes", at(AT), || edited));
    }
}
