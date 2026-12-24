use std::fs;

use super::*;

const NEWER_RECORD: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/conversation.json");
const NEWER_TURN_TEXT: &str = "written in a newer Atlas turn\n";

fn agent_turn(store: &UndoStore, vault: &Path, conversation: &str, path: &str, text: &str) {
    let turn = store.begin_turn(conversation, false).unwrap().turn_id;
    fs::write(vault.join(path), text).unwrap();
    store
        .end_turn(conversation, &turn, false, AgentWindow::Unknown)
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(5));
}

#[test]
fn a_newer_undo_record_is_kept_as_it_is() {
    let vault_dir = tempfile::tempdir().unwrap();
    let stores = tempfile::tempdir().unwrap();
    let vault = fs::canonicalize(vault_dir.path()).unwrap();
    fs::write(vault.join("a.md"), "start\n").unwrap();
    let store = UndoStore::new(stores.path(), &vault).with_retention(0, u64::MAX);
    agent_turn(&store, &vault, "older", "c.md", "c\n");
    agent_turn(&store, &vault, "newer", "a.md", NEWER_TURN_TEXT);
    let newer = store.record_path("newer");
    fs::write(&newer, NEWER_RECORD).unwrap();
    agent_turn(&store, &vault, "middle", "e.md", "e\n");
    fs::write(vault.join("a.md"), "a person's text\n").unwrap();
    agent_turn(&store, &vault, "latest", "d.md", "d\n");

    assert_eq!(fs::read(&newer).unwrap(), NEWER_RECORD);
    let content = ContentStore::open(store.dir.join(CONTENT_FOLDER));
    for kept in ["start\n", NEWER_TURN_TEXT] {
        assert!(
            content.keeps(&content_hash(kept.as_bytes())),
            "the copy the newer record names is kept: {kept:?}"
        );
    }
    assert!(matches!(
        store.changes("newer"),
        Err(UndoError::WrittenByNewerAtlas)
    ));
    assert_eq!(fs::read(&newer).unwrap(), NEWER_RECORD);
}

#[test]
fn a_newer_record_keeps_its_copies_and_the_sweep_still_runs() {
    let vault_dir = tempfile::tempdir().unwrap();
    let stores = tempfile::tempdir().unwrap();
    let vault = fs::canonicalize(vault_dir.path()).unwrap();
    fs::write(vault.join("a.md"), "start\n").unwrap();
    fs::write(vault.join("b.md"), "only the first turn names this\n").unwrap();
    let store = UndoStore::new(stores.path(), &vault).with_retention(0, u64::MAX);
    agent_turn(&store, &vault, "newer", "a.md", NEWER_TURN_TEXT);
    fs::write(store.record_path("newer"), NEWER_RECORD).unwrap();
    agent_turn(&store, &vault, "first", "b.md", "b, rewritten\n");
    agent_turn(&store, &vault, "second", "b.md", "b, again\n");
    agent_turn(&store, &vault, "latest", "c.md", "c\n");

    let content = ContentStore::open(store.dir.join(CONTENT_FOLDER));
    assert!(
        !content.keeps(&content_hash(b"only the first turn names this\n")),
        "a copy no kept record names is swept"
    );
    for kept in ["start\n", NEWER_TURN_TEXT] {
        assert!(content.keeps(&content_hash(kept.as_bytes())), "{kept:?}");
    }
}
