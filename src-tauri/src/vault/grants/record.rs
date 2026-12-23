//! A record of granted folders on the disk: a JSON list of paths, with no format number. A newer
//! Atlas's file is told from it by its shape, so it keeps its name and its bytes, grants nothing
//! here and is written over by no grant (`docs/architecture/detail/persistence.md` 2.1).

use std::io;
use std::path::{Path, PathBuf};

use serde_json::Value;

/// A record of granted folders is a few kilobytes; one past this is no list this build wrote.
pub(super) const GRANT_RECORD_MAX_BYTES: u64 = 1024 * 1024;

pub(super) enum GrantRecord {
    Listed(Vec<String>),
    /// Whole JSON of another shape, or a file past [`GRANT_RECORD_MAX_BYTES`].
    Newer,
    /// No whole JSON: cut short by a crash, or edited by hand.
    Damaged(serde_json::Error),
    Unread(io::Error),
}

impl GrantRecord {
    pub(super) fn read(store: &Path) -> Self {
        match std::fs::symlink_metadata(store) {
            // The next save replaces the link or the folder's name, never what it leads to.
            Ok(meta) if !meta.is_file() => return Self::Listed(Vec::new()),
            Ok(meta) if meta.len() > GRANT_RECORD_MAX_BYTES => return Self::Newer,
            _ => {}
        }
        match std::fs::read(store) {
            Ok(bytes) => Self::parse(&bytes),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Self::Listed(Vec::new()),
            Err(error) => Self::Unread(error),
        }
    }

    fn parse(bytes: &[u8]) -> Self {
        let record: Value = match serde_json::from_slice(bytes) {
            Ok(record) => record,
            Err(error) => return Self::Damaged(error),
        };
        serde_json::from_value(record).map_or(Self::Newer, Self::Listed)
    }
}

/// The roots a prior launch persisted. A record written only by a genuine grant is the Rust-owned
/// proof of the person's earlier choice that restore re-grants from.
///
/// A damaged record is set aside (`confined_files::set_aside`) and kept, as it is evidence of the
/// person's consent, and the launch goes on with no restored roots: the person picks the folder
/// again.
pub(super) fn read_persisted(store: &Path) -> Vec<String> {
    match GrantRecord::read(store) {
        GrantRecord::Listed(roots) => return roots,
        GrantRecord::Damaged(error) => {
            // A failure is logged there, and the record stays where the next save looks again.
            let _ = set_aside_damaged(store, &error);
        }
        GrantRecord::Newer => log::warn!(
            "the granted folders in {} were written by a newer Atlas; kept, and none restored",
            store.display()
        ),
        GrantRecord::Unread(error) => log::error!(
            "could not read the granted folders from {}: {error}",
            store.display()
        ),
    }
    Vec::new()
}

fn set_aside_damaged(store: &Path, error: &serde_json::Error) -> io::Result<()> {
    match ::confined_files::set_aside(store) {
        Ok(aside) => {
            log::error!(
                "the granted folders in {} could not be read ({error}); kept as {}",
                store.display(),
                aside.display()
            );
            Ok(())
        }
        Err(rename_error) => {
            log::error!(
                "the granted folders in {} could not be read ({error}) nor set aside: {rename_error}",
                store.display()
            );
            Err(rename_error)
        }
    }
}

/// Writes `roots` as a sorted JSON list of paths; `kind` names the folders in the log. A record
/// this build cannot read is never replaced: the grant then holds for this launch only.
pub(super) fn write_record<'a>(store: &Path, roots: impl Iterator<Item = &'a PathBuf>, kind: &str) {
    match GrantRecord::read(store) {
        GrantRecord::Listed(_) => {}
        GrantRecord::Damaged(error) => {
            if set_aside_damaged(store, &error).is_err() {
                return;
            }
        }
        GrantRecord::Newer | GrantRecord::Unread(_) => {
            log::warn!(
                "the granted {kind} folders in {} are not this build's to replace; this grant holds until Atlas quits",
                store.display()
            );
            return;
        }
    }
    let mut roots: Vec<String> = roots.map(|p| p.to_string_lossy().to_string()).collect();
    roots.sort();
    // A plain `fs::write` truncates the record first: a crash in between leaves an empty or
    // half-written list, and the next launch forgets every folder the person chose.
    let written = store
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| serde_json::to_vec_pretty(&roots).map_err(io::Error::from))
        .and_then(|json| ::confined_files::write_file_durably(store, &json));
    match written {
        Ok(::confined_files::FolderFlush::Failed(error)) => log::warn!(
            "saved the granted {kind} folders to {} but could not flush its folder: {error}",
            store.display()
        ),
        Ok(_) => {}
        Err(error) => log::error!(
            "could not save the granted {kind} folders to {}: {error}",
            store.display()
        ),
    }
}
