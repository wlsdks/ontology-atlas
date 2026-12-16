//! The caller's `expected_mtime` against the file as it is now: a stale write is a conflict. The
//! time cannot see an edit inside the clock's grain, so a time this session gave with the file's
//! bytes (`served_versions`) also needs those bytes.

use confined_files::{ConfinedPath, ModifiedTime, VaultConflict, WriteError};
use vault_document::LoadedDocument;
use vault_edit::SourceDocument;

use crate::error::ToolError;
use crate::served_versions::{BytesDigest, digest_of};
use crate::write_checkpoint::{Permit, failure_answer};

/// `expected` is the time the caller last saw; `source` is `file` as the write read it.
pub fn require_current(
    permit: &Permit<'_>,
    slug: &str,
    expected: Option<f64>,
    file: &ConfinedPath,
    source: &SourceDocument,
) -> Result<(), ToolError> {
    // A source document is exact UTF-8, so its text is its bytes.
    let served_as = permit.vault().slug_of(file);
    require_version(
        permit,
        slug,
        expected,
        served_as.as_deref(),
        source.modified,
        || digest_of(source.raw.as_bytes()),
    )
}

/// [`require_current`] for a document the vault was read as.
pub fn require_current_document(
    permit: &Permit<'_>,
    slug: &str,
    expected: Option<f64>,
    document: &LoadedDocument,
) -> Result<(), ToolError> {
    let current = document.modified_ms().map(ModifiedTime::from_milliseconds);
    require_version(
        permit,
        slug,
        expected,
        Some(document.slug()),
        current,
        || document.digest(),
    )
}

fn require_version(
    permit: &Permit<'_>,
    slug: &str,
    expected: Option<f64>,
    served_as: Option<&str>,
    current: Option<ModifiedTime>,
    current_digest: impl FnOnce() -> BytesDigest,
) -> Result<(), ToolError> {
    let Some(expected) = expected else {
        return Ok(());
    };
    let expected_time = ModifiedTime::from_milliseconds(expected);
    let differs = current.is_none_or(|current| expected_time.differs_from(current))
        || served_as.is_some_and(|served_as| {
            permit
                .context()
                .served()
                .gave_other_bytes(served_as, expected_time, current_digest)
        });
    if !differs {
        return Ok(());
    }
    Err(failure_answer(WriteError::Conflict(VaultConflict {
        slug: slug.to_string(),
        expected_modified: Some(expected_time),
        current_modified: current,
    })))
}

pub fn modified_ms(file: &ConfinedPath) -> Option<f64> {
    file.modified_time().map(ModifiedTime::milliseconds)
}
