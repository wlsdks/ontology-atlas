//! What the graph tests share: a vault in a folder, on disk or in memory, read as the server reads it.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests plant the files of a vault, which the document cache then reads"
)]
// `allow`, not `expect`: every integration-test binary compiles this module and leaves
// a different part unused, and one that uses all of it would find nothing to expect.
#![allow(
    dead_code,
    reason = "each test file uses the part of this module it needs"
)]

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, UNIX_EPOCH};

use confined_files::{MemoryFileIn, MemoryFolder, VaultRoot};
use ontology_graph::{CompiledGraph, compile};
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};

/// From this many files a vault is held in memory instead of planted in a folder.
///
/// The files were the cost of the adversarial vaults, not the graph: `two_nodes_that_share_a_hub`
/// spent 2.6 s writing its 50,000 files, 2.4 s deleting them, 0.6 s reading them and under 0.2 s
/// compiling and answering (release, M-series Mac, 2026-11-29), and the ten large vaults of these
/// tests left 272,000 files in the build folder. A vault held in memory is read through the same vault
/// walk, cache and body reads as one on disk (`MemoryFolder`), and
/// `a_vault_held_in_memory_answers_as_its_files_on_disk_do` holds the two equal.
const HELD_FROM: usize = 1_000;

/// When every file of a vault was last changed, in milliseconds: an answer carries the newest.
const CHANGED_MS: u64 = 1_750_000_000_000;

/// The large vaults of this process. A graph reads a body again when a query asks for it, so the
/// folder outlives the documents read from it.
static HELD: Mutex<Vec<Arc<MemoryFolder>>> = Mutex::new(Vec::new());

pub struct PlantedVault {
    /// The folder on disk, deleted with this value; a vault held in memory has none.
    _directory: Option<tempfile::TempDir>,
    pub documents: Vec<LoadedDocument>,
}

/// A uid that is a valid lowercase UUIDv4 and differs for each `number`.
pub fn uid(number: usize) -> String {
    format!("{number:08x}-0000-4000-8000-000000000000")
}

/// One node file: a kind, a uid and the lines the caller adds.
pub fn node(number: usize, kind: &str, extra: &str) -> String {
    format!(
        "---\nuid: {}\nkind: {kind}\ntitle: Node {number}\n{extra}---\n\nBody {number}.\n",
        uid(number)
    )
}

fn write_files(folder: &Path, files: &[(String, String)]) {
    for (name, text) in files {
        let path = folder.join(name);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("folder");
        }
        fs::write(&path, text).expect("file");
        fs::OpenOptions::new()
            .write(true)
            .open(&path)
            .and_then(|file| file.set_modified(UNIX_EPOCH + Duration::from_millis(CHANGED_MS)))
            .expect("file time");
    }
}

fn read(root: &VaultRoot) -> Vec<LoadedDocument> {
    LoadedVault::load(root, &DocumentCache::new())
        .expect("reads")
        .documents()
        .to_vec()
}

/// `files` in a folder on disk.
pub fn planted_on_disk(files: &[(String, String)]) -> PlantedVault {
    let directory = tempfile::tempdir().expect("temp dir");
    write_files(directory.path(), files);
    PlantedVault {
        documents: read(&VaultRoot::open(directory.path()).expect("vault")),
        _directory: Some(directory),
    }
}

/// `files` in a folder held in memory until the process ends.
pub fn held_in_memory(files: &[(String, String)]) -> PlantedVault {
    let folder = MemoryFolder::new(
        files
            .iter()
            .map(|(name, text)| MemoryFileIn {
                relative: name.clone(),
                modified_ms: CHANGED_MS.cast_signed(),
                bytes: Some(text.clone().into_bytes()),
            })
            .collect(),
    )
    .expect("holds the files");
    let documents = read(&folder.root());
    HELD.lock()
        .unwrap_or_else(PoisonError::into_inner)
        .push(folder);
    PlantedVault {
        documents,
        _directory: None,
    }
}

pub fn plant(files: &[(String, String)]) -> PlantedVault {
    if files.len() >= HELD_FROM {
        held_in_memory(files)
    } else {
        planted_on_disk(files)
    }
}

pub fn compiled(files: &[(String, String)]) -> CompiledGraph {
    compile(&plant(files).documents).expect("compiles")
}
