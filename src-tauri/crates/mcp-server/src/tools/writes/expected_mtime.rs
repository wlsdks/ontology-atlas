//! The caller's `expected_mtime` against the file as it is now. The time cannot see an edit inside the
//! clock's grain, so a time this session gave with the file's bytes (`served_versions`) also needs
//! those bytes.

use confined_files::{ConfinedPath, ModifiedTime};
use vault_edit::SourceDocument;

use crate::served_versions::digest_of;
use crate::write_checkpoint::Permit;

/// Whether `expected` still names the version in `source`, which is `file` as the write read it.
pub fn is_current(
    permit: &Permit<'_>,
    expected: f64,
    file: &ConfinedPath,
    source: &SourceDocument,
) -> bool {
    let expected = ModifiedTime::from_milliseconds(expected);
    let same_time = source
        .modified
        .is_some_and(|current| !expected.differs_from(current));
    let gave_other_bytes = || {
        permit.vault().slug_of(file).is_some_and(|served_as| {
            permit
                .context()
                .served()
                // A source document is exact UTF-8, so its text is its bytes.
                .gave_other_bytes(&served_as, expected, || digest_of(source.raw.as_bytes()))
        })
    };
    same_time && !gave_other_bytes()
}

pub fn modified_ms(file: &ConfinedPath) -> Option<f64> {
    file.modified_time().map(ModifiedTime::milliseconds)
}
