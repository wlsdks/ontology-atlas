//! The caller's `expected_mtime` against the file as it is now: a stale write is a conflict. The
//! time cannot see an edit inside the clock's grain, so a time this session gave with the file's
//! bytes (`served_versions`) also needs those bytes.

use confined_files::{ConfinedPath, ModifiedTime, VaultConflict, WriteError};
use vault_document::LoadedDocument;
use vault_edit::SourceDocument;

use crate::error::ToolError;
use crate::served_versions::{BytesDigest, digest_of};
use crate::write_checkpoint::{Permit, failure_answer};

/// Whether `expected` still names the version in `source`, which is `file` as the write read it.
pub fn is_current(
    permit: &Permit<'_>,
    expected: f64,
    file: &ConfinedPath,
    source: &SourceDocument,
) -> bool {
    // A source document is exact UTF-8, so its text is its bytes.
    let served_as = permit.vault().slug_of(file);
    is_version(
        permit,
        expected,
        served_as.as_deref(),
        source.modified,
        || digest_of(source.raw.as_bytes()),
    )
}

/// `expected` is the time the caller last saw; `source` is `file` as the write read it.
pub fn require_current(
    permit: &Permit<'_>,
    slug: &str,
    expected: Option<f64>,
    file: &ConfinedPath,
    source: &SourceDocument,
) -> Result<(), ToolError> {
    match expected {
        Some(expected) if !is_current(permit, expected, file, source) => {
            Err(changed(slug, expected, source.modified))
        }
        _ => Ok(()),
    }
}

/// [`require_current`] for a document the vault was read as.
pub fn require_current_document(
    permit: &Permit<'_>,
    slug: &str,
    expected: f64,
    document: &LoadedDocument,
) -> Result<(), ToolError> {
    let current = document.modified_ms().map(ModifiedTime::from_milliseconds);
    if is_version(permit, expected, Some(document.slug()), current, || {
        document.digest()
    }) {
        return Ok(());
    }
    Err(changed(slug, expected, current))
}

fn changed(slug: &str, expected: f64, current: Option<ModifiedTime>) -> ToolError {
    failure_answer(WriteError::Conflict(VaultConflict {
        slug: slug.to_string(),
        expected_modified: Some(ModifiedTime::from_milliseconds(expected)),
        current_modified: current,
    }))
}

fn is_version(
    permit: &Permit<'_>,
    expected: f64,
    served_as: Option<&str>,
    current: Option<ModifiedTime>,
    current_digest: impl FnOnce() -> BytesDigest,
) -> bool {
    let expected = ModifiedTime::from_milliseconds(expected);
    current.is_some_and(|current| !expected.differs_from(current))
        && !served_as.is_some_and(|served_as| {
            permit
                .context()
                .served()
                .gave_other_bytes(served_as, expected, current_digest)
        })
}

pub fn modified_ms(file: &ConfinedPath) -> Option<f64> {
    file.modified_time().map(ModifiedTime::milliseconds)
}
