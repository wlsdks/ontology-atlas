//! What a picked folder is, over real folders: an empty one, somebody else's, and a note too large.

#![allow(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "a test may write its own temporary folder"
)]

use confined_files::{VAULT_NOTE_MAX_BYTES, VaultRoot};
use folder_answers::picked_folder::read_picked_folder;

const CONCEPT: &str = "---\nkind: domain\ntitle: Pay\n---\n";
const PROSE: &str = "# Read me first\n";

#[test]
fn the_empty_folder_create_made_is_gone_on_in() {
    let project = tempfile::tempdir().expect("a folder");
    std::fs::write(project.path().join("package.json"), "{}").expect("a build file");
    let root = VaultRoot::open(project.path()).expect("a root");
    assert_eq!(read_picked_folder(&root).map, None);
    let atlas = project.path().join("atlas");
    std::fs::create_dir(&atlas).expect("the map's folder");
    assert_eq!(read_picked_folder(&root).map.as_deref(), Some("atlas"));
    std::fs::write(atlas.join(".DS_Store"), "").expect("what Finder leaves");
    assert_eq!(read_picked_folder(&root).map.as_deref(), Some("atlas"));
    std::fs::create_dir(atlas.join(".git")).expect("somebody's repository");
    let taken = read_picked_folder(&root);
    assert_eq!((taken.map, taken.atlas_taken), (None, true));
}

#[test]
fn documents_beside_an_empty_atlas_folder_are_documents() {
    let notes = tempfile::tempdir().expect("a folder");
    std::fs::write(notes.path().join("plan.md"), PROSE).expect("a document");
    std::fs::create_dir(notes.path().join("atlas")).expect("an empty folder");
    let root = VaultRoot::open(notes.path()).expect("a root");
    assert_eq!(read_picked_folder(&root).map, None);
}

#[test]
fn a_note_larger_than_any_reader_takes_is_not_read() {
    let folder = tempfile::tempdir().expect("a folder");
    let path = folder.path().join("dump.md");
    std::fs::write(&path, CONCEPT).expect("a note");
    let root = VaultRoot::open(folder.path()).expect("a root");
    assert_eq!(read_picked_folder(&root).map.as_deref(), Some(""));
    let note = std::fs::File::options().write(true).open(&path);
    note.and_then(|note| note.set_len(VAULT_NOTE_MAX_BYTES + 1))
        .expect("a large note");
    assert_eq!(read_picked_folder(&root).map, None);
}
