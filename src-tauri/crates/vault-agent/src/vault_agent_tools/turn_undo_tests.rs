use std::path::Path;

use agent_undo::VaultWriter;

use super::StoredTurn;
use crate::llm::TurnUndo;
use granted_vault::{EnforcedScope, initialize_undo_store, store_of};

struct Disk<'a>(&'a Path);

impl VaultWriter for Disk<'_> {
    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        _: Option<u32>,
        _: Option<&[u8]>,
    ) -> Result<(), String> {
        std::fs::write(self.0.join(path), bytes).map_err(|error| error.to_string())
    }

    fn remove(&self, path: &str, _: &[u8]) -> Result<(), String> {
        std::fs::remove_file(self.0.join(path)).map_err(|error| error.to_string())
    }

    fn holds_unsaved_words(&self, _: &str) -> bool {
        false
    }
}

/// Runs `turn` in a vault with one note and undoes it; answers what each named file holds then.
fn undone<const FILES: usize>(
    label: &str,
    files: [&str; FILES],
    turn: impl FnOnce(&Path, StoredTurn),
) -> [Option<String>; FILES] {
    let temporary = tempfile::tempdir().expect("a temporary folder");
    std::fs::create_dir_all(temporary.path().join("vault")).unwrap();
    let vault = confined_files::verbatim::canonicalize(temporary.path().join("vault")).unwrap();
    std::fs::write(vault.join("note.md"), "before\n").unwrap();
    initialize_undo_store(
        std::env::temp_dir().join(format!("atlas-agent-turn-undo-{}", std::process::id())),
    );
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    let root = vault.to_string_lossy().into_owned();
    turn(&vault, StoredTurn::begin(&root, label).unwrap());
    let (store, _) = store_of(&root).unwrap();
    store.undo(label, None, &Disk(&vault)).unwrap();
    files.map(|file| std::fs::read_to_string(vault.join(file)).ok())
}

/// A change's time decides whose it is, and the record begins a clock step before the write.
fn let_the_clock_pass() {
    std::thread::sleep(std::time::Duration::from_millis(60));
}

#[test]
fn an_undo_takes_back_the_agents_writes_and_leaves_what_others_saved_before_them() {
    let [note, added, others] = undone(
        "turn-undo-others",
        ["note.md", "added.md", "others.md"],
        |vault, mut record| {
            std::fs::write(vault.join("others.md"), "a person's\n").unwrap();
            let_the_clock_pass();
            record.before_write();
            std::fs::write(vault.join("note.md"), "the agent's\n").unwrap();
            record.after_write();
            record.before_write();
            std::fs::write(vault.join("added.md"), "the agent's\n").unwrap();
            record.after_write();
        },
    );
    assert_eq!(note.as_deref(), Some("before\n"));
    assert_eq!(added, None);
    assert_eq!(others.as_deref(), Some("a person's\n"));
}

#[test]
fn a_turn_that_panics_after_a_write_can_still_be_undone() {
    let [note] = undone("turn-undo-panic", ["note.md"], |vault, mut record| {
        let vault = vault.to_path_buf();
        let turn = std::thread::spawn(move || {
            record.before_write();
            std::fs::write(vault.join("note.md"), "the agent's\n").unwrap();
            panic!("planted");
        });
        turn.join().unwrap_err();
    });
    assert_eq!(note.as_deref(), Some("before\n"));
}
