//! What the graph tests share: a vault planted in a folder, read as the server reads it.

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests plant the files of a vault, which the document cache then reads"
)]
#![allow(
    dead_code,
    reason = "each test file uses the part of this module it needs"
)]

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use confined_files::VaultRoot;
use ontology_graph::{compile, CompiledGraph};
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};

/// From this many files a vault is kept between runs instead of planted per test.
///
/// Planting is what made the adversarial vaults slow, not the graph. Profiled in release on an
/// M-series Mac (2026-11-29), `two_nodes_that_share_a_hub_are_explained_through_it` spent 2.6 s
/// writing its 50,000 files, 2.4 s deleting them with the temporary folder, 0.6 s reading them and
/// under 0.2 s compiling and answering. A large vault is therefore planted once, in Cargo's
/// per-target temporary folder under a name made of its contents, and read from there by every
/// test and every later run that plants the same files. It is still a real folder read through the
/// vault walk, so nothing about the read changes.
const KEPT_FROM: usize = 1_000;

/// One planting at a time, so two tests that want the same large vault write it once.
static PLANTING: Mutex<()> = Mutex::new(());

pub struct PlantedVault {
    /// The folder of a small vault, deleted with this value; a kept vault has none.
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
        fs::write(path, text).expect("file");
    }
}

fn read(folder: &Path) -> Vec<LoadedDocument> {
    let root = VaultRoot::open(folder).expect("vault");
    LoadedVault::load(&root, &DocumentCache::new())
        .expect("reads")
        .documents()
        .to_vec()
}

/// The kept folder that holds exactly `files`, written first if no run wrote it yet. The files go
/// to a staging folder that is renamed into place whole, so a run cut short leaves no half vault
/// under the final name.
fn kept_folder(files: &[(String, String)]) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    files.hash(&mut hasher);
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join("ontology-graph-vaults");
    let folder = base.join(format!("{:016x}-{}", hasher.finish(), files.len()));
    let _one_at_a_time = PLANTING
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if folder.is_dir() {
        return folder;
    }
    fs::create_dir_all(&base).expect("kept vaults folder");
    let staging = tempfile::tempdir_in(&base).expect("staging folder");
    write_files(staging.path(), files);
    let staged = staging.keep();
    if fs::rename(&staged, &folder).is_err() {
        // Another test binary renamed the same vault into place first.
        assert!(
            folder.is_dir(),
            "could not keep the planted vault at {}",
            folder.display()
        );
        fs::remove_dir_all(&staged).expect("staging folder removed");
    }
    folder
}

pub fn plant(files: &[(String, String)]) -> PlantedVault {
    if files.len() >= KEPT_FROM {
        return PlantedVault {
            documents: read(&kept_folder(files)),
            _directory: None,
        };
    }
    let directory = tempfile::tempdir().expect("temp dir");
    write_files(directory.path(), files);
    PlantedVault {
        documents: read(directory.path()),
        _directory: Some(directory),
    }
}

pub fn compiled(files: &[(String, String)]) -> CompiledGraph {
    compile(&plant(files).documents).expect("compiles")
}
