//! What the graph tests share: a vault planted in a folder, read as the server reads it.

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

use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use confined_files::VaultRoot;
use ontology_graph::{CompiledGraph, compile};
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

/// The kept folder that holds exactly `files`, planted first unless a run finished planting it.
/// The files go to a staging folder that is renamed into place whole, and only then is the marker
/// beside it written. A folder without its marker is planted again: a run cut short between the
/// two, or a cache that kept the folder and dropped its files (rust-cache keeps every folder under
/// `target/` and empties it). A lock file beside it lets one test at a time check and plant,
/// whether the tests share a process (`cargo test`) or each has one (nextest).
fn kept_folder(files: &[(String, String)]) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    files.hash(&mut hasher);
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join("ontology-graph-vaults");
    let name = format!("{:016x}-{}", hasher.finish(), files.len());
    let folder = base.join(&name);
    let planted = base.join(format!("{name}.planted"));
    fs::create_dir_all(&base).expect("kept vaults folder");
    let planting = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(base.join(format!("{name}.lock")))
        .expect("planting lock file");
    planting.lock().expect("planting lock");
    if planted.is_file() && folder.is_dir() {
        return folder;
    }
    let _ = fs::remove_file(&planted);
    if folder.exists() {
        fs::remove_dir_all(&folder).expect("unfinished vault removed");
    }
    let staging = tempfile::tempdir_in(&base).expect("staging folder");
    write_files(staging.path(), files);
    fs::rename(staging.keep(), &folder).expect("planted vault moved into place");
    fs::write(&planted, "").expect("planted marker");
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
