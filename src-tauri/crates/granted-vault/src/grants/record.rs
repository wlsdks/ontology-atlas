//! A record of granted folders on the disk: a JSON list of paths, format 1. A later format must be
//! an object whose `format` is its number: that alone reads here as a newer Atlas's, which keeps its
//! name and its bytes, grants nothing and is written over by no grant
//! (`docs/architecture/detail/persistence.md` 2.1).

use std::collections::HashSet;
use std::io;
use std::path::{Path, PathBuf};

use ::confined_files::{FolderFlush, StoredError, StoredRecord, read_stored, replace_stored};
use serde::de::Error as _;

use super::comparable;
use super::narrowing::Narrowing;

/// A record of granted folders is a few kilobytes; one past this is no list this build wrote.
pub(super) const GRANT_RECORD_MAX_BYTES: usize = 1024 * 1024;
/// The list's own format, which names no number.
const GRANT_RECORD_FORMAT: u32 = 1;
/// Another writer of the record between the read and the save is read again this many times.
const SAVE_ATTEMPTS: usize = 3;

pub(super) fn read_record(store: &Path) -> io::Result<StoredRecord<Vec<String>>> {
    read_stored(store, "format", GRANT_RECORD_FORMAT, |bytes| {
        if bytes.len() > GRANT_RECORD_MAX_BYTES {
            return Err(serde_json::Error::custom("past the size of any such list"));
        }
        serde_json::from_slice(bytes)
    })
}

/// The roots a prior launch persisted. A record written only by a genuine grant is the Rust-owned
/// proof of the person's earlier choice that restore re-grants from.
///
/// One that cannot be used restores nothing and stays where it is: the person picks the folder
/// again, and the save of that pick sets a damaged record aside, as it is evidence of the person's
/// consent.
pub(super) fn read_persisted(store: &Path) -> Vec<String> {
    let why = match read_record(store) {
        Ok(StoredRecord::Own(roots)) => return roots.to_vec(),
        Ok(StoredRecord::Absent) => return Vec::new(),
        Ok(StoredRecord::Newer) => StoredError::WrittenByNewerAtlas.to_string(),
        Ok(StoredRecord::Damaged(damage)) => format!("it is damaged: {}", damage.why),
        Err(error) => error.to_string(),
    };
    log::error!(
        "no folder is restored from the granted folders in {}: {why}",
        store.display()
    );
    Vec::new()
}

/// Changes what the record holds now as `edit` does and adds `chosen`, sorted. `edit` runs again when
/// another writer came between. An entry this launch could not restore stays: its drive may not be
/// attached.
pub(super) fn change_record(
    store: &Path,
    chosen: &HashSet<PathBuf>,
    mut edit: impl FnMut(&mut Vec<String>),
) -> Result<(), StoredError> {
    let mut attempt = 1;
    let flushed = loop {
        let mut roots = read_record(store)?.or_first(Vec::new)?;
        edit(&mut roots);
        for root in chosen {
            add_root(&mut roots, root);
        }
        roots.sort();
        let json = serde_json::to_vec_pretty(&*roots).map_err(io::Error::from)?;
        match replace_stored(store, &mut roots, &json) {
            Err(StoredError::Changed) if attempt < SAVE_ATTEMPTS => attempt += 1,
            saved => break saved?,
        }
    };
    if let FolderFlush::Failed(error) = flushed {
        log::warn!(
            "saved the granted folders to {} but could not flush its folder: {error}",
            store.display()
        );
    }
    Ok(())
}

/// Whether `recorded`, as the record spells it, is `root`.
fn is_root(recorded: &str, root: &Path) -> bool {
    comparable(Path::new(recorded)) == comparable(root)
}

fn add_root(roots: &mut Vec<String>, root: &Path) {
    if !roots.iter().any(|recorded| is_root(recorded, root)) {
        roots.push(root.to_string_lossy().into_owned());
    }
}

impl Narrowing {
    /// Changes a list of the record as this says.
    pub(super) fn apply_to(&self, roots: &mut Vec<String>) {
        roots.retain(|root| !self.taken.iter().any(|taken| is_root(root, taken)));
        for root in &self.added {
            add_root(roots, root);
        }
    }
}
