//! What Atlas last copied from each note vault, in the open folder's
//! `.ontology-atlas/note-vault-copies.json`: the vault a copy folder belongs to, and the sha256 of
//! each copy as Atlas wrote it. A folder's name cannot tell two vaults apart, and a copy's bytes
//! cannot tell a note the vault changed from a copy the person edited. The files stay the truth:
//! the record decides only what a bring may replace, and a copy it does not vouch for is kept.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use ::confined_files::{
    FormatStanding, Replaces, Revision, SidecarError, VaultSidecar, format_standing,
    prune_set_aside, set_aside,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

const RECORD_FILENAME: &str = "note-vault-copies.json";
const RECORD_FORMAT: u32 = 1;
/// 20,000 copies of one vault take about 4 MiB; a file past this is not one Atlas wrote.
const RECORD_MAX_BYTES: u64 = 64 * 1024 * 1024;
/// Another writer of the record between the read and the replace is read again this many times.
const WRITE_ATTEMPTS: usize = 3;

/// One folder under `sources/obsidian/`.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
pub(super) struct RecordedFolder {
    /// The vault its copies came from, by canonical path.
    pub(super) vault: String,
    /// The sha256 Atlas last wrote, by the copy's path below the folder.
    pub(super) copies: BTreeMap<String, String>,
    #[serde(flatten)]
    kept_as_found: Map<String, Value>,
}

#[derive(Debug, Deserialize, Serialize)]
struct CopiesRecord {
    format: u32,
    folders: BTreeMap<String, RecordedFolder>,
    #[serde(flatten)]
    kept_as_found: Map<String, Value>,
}

impl CopiesRecord {
    fn empty() -> Self {
        Self {
            format: RECORD_FORMAT,
            folders: BTreeMap::new(),
            kept_as_found: Map::new(),
        }
    }
}

enum Stored {
    Absent,
    Own(CopiesRecord, Revision),
    /// Written by a newer Atlas: kept as it is, and nothing in it is used.
    Newer,
    Damaged,
}

fn stored_in(sidecar: &VaultSidecar) -> Result<Stored, SidecarError> {
    let Some(file) = sidecar.read_text(RECORD_FILENAME, RECORD_MAX_BYTES)? else {
        return Ok(Stored::Absent);
    };
    let standing = serde_json::from_str::<Value>(&file.text)
        .map(|value| format_standing(&value, "format", RECORD_FORMAT));
    Ok(match (standing, serde_json::from_str(&file.text)) {
        (Ok(FormatStanding::Newer), _) => Stored::Newer,
        (Ok(FormatStanding::Own), Ok(record)) => Stored::Own(record, file.revision),
        _ => Stored::Damaged,
    })
}

/// Every recorded copy folder, by its name; none when the record is absent, damaged, a newer
/// Atlas's or cannot be read, so nothing is replaced on its word.
#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
pub(super) fn recorded_folders(root: &Path) -> BTreeMap<String, RecordedFolder> {
    match stored_in(&VaultSidecar::of_real_path(root.to_path_buf())) {
        Ok(Stored::Own(record, _)) => record.folders,
        Ok(Stored::Absent | Stored::Newer | Stored::Damaged) => BTreeMap::new(),
        Err(error) => {
            log::warn!("the record of note-vault copies could not be read: {error}");
            BTreeMap::new()
        }
    }
}

/// Adds what one import placed to what the record says of its folder, keeping every other folder's
/// part as it was.
#[expect(
    clippy::disallowed_methods,
    reason = "the vault was granted where its command began"
)]
fn record_folder(
    root: &Path,
    bring: &NoteVaultBring,
    placed: &BTreeMap<String, String>,
) -> Result<(), String> {
    let sidecar = VaultSidecar::of_real_path(root.to_path_buf());
    let mut attempt = 1;
    loop {
        let (mut record, replaces) = match stored_in(&sidecar).map_err(|error| error.to_string())? {
            Stored::Absent => (CopiesRecord::empty(), Replaces::NoFile),
            Stored::Own(record, revision) => (record, Replaces::Read(revision)),
            Stored::Newer => return Err("a newer Atlas wrote it".into()),
            Stored::Damaged => {
                let kept_in = sidecar.create_folder().map_err(|error| error.to_string())?;
                set_aside(&kept_in.join(RECORD_FILENAME)).map_err(|error| error.to_string())?;
                prune_set_aside(&kept_in, std::time::SystemTime::now());
                (CopiesRecord::empty(), Replaces::NoFile)
            }
        };
        bring.add_to(
            record.folders.entry(bring.folder.clone()).or_default(),
            placed,
        );
        let text = serde_json::to_string(&record).map_err(|error| error.to_string())?;
        match sidecar.replace_text(RECORD_FILENAME, &text, replaces) {
            Err(SidecarError::Changed(_)) if attempt < WRITE_ATTEMPTS => attempt += 1,
            written => return written.map_err(|error| error.to_string()),
        }
    }
}

/// The vault and the copy folder one scan compared, shared by every offer it made.
#[derive(Debug)]
pub(crate) struct NoteVaultBring {
    pub(super) vault: String,
    pub(super) folder: String,
    /// What the record said of the folder when it was scanned.
    pub(super) recorded: RecordedFolder,
    /// The copies that held their note's bytes at the scan, whoever wrote them.
    pub(super) alike: BTreeMap<String, String>,
}

impl NoteVaultBring {
    /// Another import may have recorded newer copies since the scan, so of what the scan vouched
    /// for only the paths the record still tells the same of are filled in.
    fn add_to(&self, entry: &mut RecordedFolder, placed: &BTreeMap<String, String>) {
        if entry.vault != self.vault && entry.vault != self.recorded.vault {
            entry.copies.clear();
        }
        entry.vault.clone_from(&self.vault);
        for (below, hash) in self.recorded.copies.iter().chain(&self.alike) {
            let since = entry.copies.get(below);
            if since.is_none() || since == self.recorded.copies.get(below) {
                entry.copies.insert(below.clone(), hash.clone());
            }
        }
        entry.copies.extend(
            placed
                .iter()
                .map(|(below, hash)| (below.clone(), hash.clone())),
        );
    }
}

/// How one offer of a note vault lands.
#[derive(Clone, Debug)]
pub(crate) struct NoteVaultCopy {
    pub(super) bring: Arc<NoteVaultBring>,
    /// The copy's path below its copy folder.
    pub(super) below: String,
    /// The sha256 of the copy it may replace; without one it only fills a free path.
    pub(crate) replaces: Option<String>,
}

/// The copies one import placed, recorded together when it ends or is stopped. An import carries
/// the offers of one scan at most, since a newer scan withdraws the older one's.
#[derive(Debug, Default)]
pub(crate) struct BroughtCopies {
    bring: Option<Arc<NoteVaultBring>>,
    placed: BTreeMap<String, String>,
}

impl BroughtCopies {
    pub(crate) fn add(&mut self, copy: &NoteVaultCopy, sha256: String) {
        self.bring.get_or_insert_with(|| copy.bring.clone());
        self.placed.insert(copy.below.clone(), sha256);
    }

    /// A record that cannot be written costs no note: the next bring keeps what it cannot vouch
    /// for. So the copies stand, and the log says why.
    pub(crate) fn record(self, root: &Path) {
        let Some(bring) = self.bring else {
            return;
        };
        if let Err(error) = record_folder(root, &bring, &self.placed) {
            log::warn!("the note-vault copies could not be recorded: {error}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn copies(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(below, hash)| ((*below).to_string(), (*hash).to_string()))
            .collect()
    }

    /// A large bring ends after the confirm was opened again: the second bring was compared with
    /// the record as it stood before the first one's hashes.
    #[test]
    fn a_bring_scanned_earlier_takes_back_nothing_another_recorded_since() {
        let before = RecordedFolder {
            vault: "/v".into(),
            copies: copies(&[("a.md", "a1"), ("b.md", "b1")]),
            kept_as_found: Map::new(),
        };
        let bring = NoteVaultBring {
            vault: "/v".into(),
            folder: "v".into(),
            recorded: before.clone(),
            alike: copies(&[("a.md", "a-old"), ("b.md", "b-alike"), ("d.md", "d1")]),
        };
        let mut entry = RecordedFolder {
            copies: copies(&[("a.md", "a2"), ("b.md", "b1"), ("c.md", "c1")]),
            ..before
        };

        bring.add_to(&mut entry, &copies(&[("e.md", "e1")]));

        let expected = [
            ("a.md", "a2"),
            ("b.md", "b-alike"),
            ("c.md", "c1"),
            ("d.md", "d1"),
            ("e.md", "e1"),
        ];
        assert_eq!(entry.copies, copies(&expected));
    }

    #[test]
    fn a_folder_another_vault_took_meanwhile_keeps_none_of_its_hashes() {
        let bring = NoteVaultBring {
            vault: "/v".into(),
            folder: "v".into(),
            recorded: RecordedFolder::default(),
            alike: BTreeMap::new(),
        };
        let mut entry = RecordedFolder {
            vault: "/other".into(),
            copies: copies(&[("a.md", "theirs")]),
            kept_as_found: Map::new(),
        };
        bring.add_to(&mut entry, &copies(&[("b.md", "ours")]));
        assert_eq!(entry.vault, "/v");
        assert_eq!(entry.copies, copies(&[("b.md", "ours")]));
    }
}
