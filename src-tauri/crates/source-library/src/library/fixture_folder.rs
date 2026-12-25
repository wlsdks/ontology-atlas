//! Temporary folders holding a vault, planted files and offers, shared by the Library tests.

use std::fs;
use std::path::Path;
use std::sync::Mutex;

use super::source_import::{ImportControl, SourceImportResult, import_sources};
use super::source_picker::remember_source_path;

/// Over the 64-byte floor, so discovery offers it.
pub(super) const PLAN_PDF_BYTES: &[u8] = &[b'x'; 64];

const DISCOVERY_CASES: &str =
    include_str!("../../../../../tests/fixtures/source-discovery-cases.json");

pub(super) fn discovery_cases() -> serde_json::Value {
    serde_json::from_str(DISCOVERY_CASES).unwrap()
}

pub(super) fn offer_as_picked(path: &Path) -> String {
    let offer_key = path.to_string_lossy().to_string();
    remember_source_path(
        offer_key.clone(),
        confined_files::verbatim::canonicalize(path).unwrap(),
    );
    offer_key
}

pub(super) fn fixture_with_vault(label: &str) -> (crate::test_folder::TestFolder, String) {
    let root = crate::test_folder::TestFolder::new(label);
    fs::create_dir_all(root.join("vault")).unwrap();
    let vault = confined_files::verbatim::canonicalize(root.join("vault"))
        .unwrap()
        .to_string_lossy()
        .into_owned();
    (root, vault)
}

/// Drops share one "last drop" slot, so tests that drop take turns.
pub(super) fn take_drop_turn() -> std::sync::MutexGuard<'static, ()> {
    static TURN: Mutex<()> = Mutex::new(());
    TURN.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Holds its own path from the end on, so that two names differ however long the folder's path is.
pub(super) fn plant_file(path: &Path, bytes: usize) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let name = path.as_os_str().as_encoded_bytes();
    let body: Vec<u8> = name.iter().rev().copied().cycle().take(bytes).collect();
    fs::write(path, body).unwrap();
}

pub(super) fn import_offered(vault: &str, keys: &[String]) -> Vec<SourceImportResult> {
    import_sources(vault, keys, &ImportControl::default()).unwrap()
}

/// The test vault's note that Git cannot carry as committed: its name is Hangul.
pub(super) const HANGUL_NOTE: &str = "\u{d55c}\u{ae00} \u{b178}\u{d2b8}.md";
const HANGUL_NOTE_TEXT: &str = "---\ntags: [\u{ba54}\u{baa8}]\n---\n\u{d55c}\u{ae00} \u{c81c}\u{baa9} \u{b178}\u{d2b8}. [[Project Alpha]]\u{c640} \u{c5f0}\u{acb0}.\n";
const NOTE_VAULT_FIXTURE: &str = "../../../tests/fixtures/note-vault/obsidian-vault";

/// An open folder (`atlas/`, granted by the caller) and beside it a copy of the committed test
/// vault named `obsidian-vault`, completed with the two files the repository cannot hold: an
/// 8-byte `Attachments/architecture.png` and the Hangul-named note. Both paths are canonical.
pub(super) fn note_vault_fixture(
    label: &str,
) -> (crate::test_folder::TestFolder, std::path::PathBuf, String) {
    let temp = crate::test_folder::TestFolder::canonical(label);
    let vault = temp.join("obsidian-vault");
    copy_tree(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join(NOTE_VAULT_FIXTURE),
        &vault,
    );
    fs::create_dir_all(vault.join("Attachments")).unwrap();
    fs::write(
        vault.join("Attachments/architecture.png"),
        b"\x89PNG\r\n\x1a\n",
    )
    .unwrap();
    fs::write(vault.join(HANGUL_NOTE), HANGUL_NOTE_TEXT).unwrap();
    fs::create_dir_all(temp.join("atlas")).unwrap();
    let root = temp.join("atlas").to_string_lossy().into_owned();
    (temp, vault, root)
}

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_tree(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).unwrap();
        }
    }
}
