use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant, SystemTime};

use super::*;

/// A person's plain writer, standing in for the app's confined one.
struct PlainWriter(PathBuf);

impl VaultWriter for PlainWriter {
    fn write(&self, path: &str, bytes: &[u8]) -> Result<(), String> {
        let target = self.0.join(path);
        if let Some(folder) = target.parent() {
            fs::create_dir_all(folder).map_err(|error| error.to_string())?;
        }
        fs::write(target, bytes).map_err(|error| error.to_string())
    }

    fn remove(&self, path: &str) -> Result<(), String> {
        match fs::remove_file(self.0.join(path)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }
}

struct Fixture {
    _dirs: (tempfile::TempDir, tempfile::TempDir),
    vault: PathBuf,
    stores: PathBuf,
}

impl Fixture {
    fn new(files: &[(&str, &str)]) -> Self {
        let vault_dir = tempfile::tempdir().unwrap();
        let stores_dir = tempfile::tempdir().unwrap();
        let vault = fs::canonicalize(vault_dir.path()).unwrap();
        for (path, text) in files {
            write(&vault, path, text);
        }
        Self {
            stores: stores_dir.path().to_path_buf(),
            _dirs: (vault_dir, stores_dir),
            vault,
        }
    }

    fn store(&self) -> UndoStore {
        UndoStore::new(&self.stores, &self.vault)
    }

    fn writer(&self) -> PlainWriter {
        PlainWriter(self.vault.clone())
    }

    fn read(&self, path: &str) -> Option<String> {
        fs::read_to_string(self.vault.join(path)).ok()
    }
}

fn write(root: &Path, path: &str, text: &str) {
    let target = root.join(path);
    fs::create_dir_all(target.parent().unwrap()).unwrap();
    fs::write(target, text).unwrap();
}

fn git(root: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(root)
        .args(args)
        .output()
        .unwrap();
    assert!(output.status.success(), "git {args:?} failed");
    String::from_utf8(output.stdout).unwrap()
}

#[test]
fn a_rename_is_one_group_put_back_whole_or_refused_whole() {
    let fixture = Fixture::new(&[
        ("capabilities/old.md", "---\ntitle: Old\n---\n"),
        ("capabilities/user.md", "uses [[capabilities/old]]\n"),
        ("capabilities/other.md", "untouched\n"),
    ]);
    let store = fixture.store();
    let turn = store.begin_turn("conversation-a").unwrap().turn_id;
    // One rename: the file moves and its referrer is rewritten in the same write.
    fs::remove_file(fixture.vault.join("capabilities/old.md")).unwrap();
    write(
        &fixture.vault,
        "capabilities/new.md",
        "---\ntitle: New\n---\n",
    );
    write(
        &fixture.vault,
        "capabilities/user.md",
        "uses [[capabilities/new]]\n",
    );
    assert_eq!(
        store.close_group("conversation-a", &turn, false).unwrap(),
        3
    );
    // A second write of the same turn is a group of its own.
    write(
        &fixture.vault,
        "capabilities/other.md",
        "edited by the agent\n",
    );
    store.end_turn("conversation-a", &turn, false).unwrap();

    let changes = store.changes("conversation-a").unwrap();
    assert_eq!(changes.groups.len(), 2);
    let rename = changes.groups.first().unwrap();
    let kinds: Vec<(&str, FileChange)> = rename
        .files
        .iter()
        .map(|file| (file.path.as_str(), file.change))
        .collect();
    assert_eq!(
        kinds,
        [
            ("capabilities/new.md", FileChange::Created),
            ("capabilities/old.md", FileChange::Deleted),
            ("capabilities/user.md", FileChange::Modified),
        ]
    );

    // A person edits one file of the rename: the whole group is refused and nothing moves.
    write(
        &fixture.vault,
        "capabilities/new.md",
        "---\ntitle: New, by hand\n---\n",
    );
    let refused = store
        .undo("conversation-a", Some(&rename.id), &fixture.writer())
        .unwrap();
    assert!(refused.restored.is_empty());
    assert_eq!(
        refused.refused.first().unwrap().edited,
        ["capabilities/new.md"]
    );
    assert_eq!(
        fixture.read("capabilities/user.md").unwrap(),
        "uses [[capabilities/new]]\n"
    );
    assert!(fixture.read("capabilities/old.md").is_none());

    // Once the person's edit is gone the group goes back whole, and the other group stays.
    write(
        &fixture.vault,
        "capabilities/new.md",
        "---\ntitle: New\n---\n",
    );
    let undone = store
        .undo("conversation-a", Some(&rename.id), &fixture.writer())
        .unwrap();
    assert_eq!(undone.restored, std::slice::from_ref(&rename.id));
    assert_eq!(
        fixture.read("capabilities/old.md").unwrap(),
        "---\ntitle: Old\n---\n"
    );
    assert_eq!(
        fixture.read("capabilities/user.md").unwrap(),
        "uses [[capabilities/old]]\n"
    );
    assert!(fixture.read("capabilities/new.md").is_none());
    assert_eq!(
        fixture.read("capabilities/other.md").unwrap(),
        "edited by the agent\n"
    );
}

#[test]
fn a_folder_that_is_not_a_repository_is_undone_and_no_repository_appears() {
    let fixture = Fixture::new(&[("notes/a.md", "first\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("plain").unwrap().turn_id;
    write(&fixture.vault, "notes/a.md", "agent\n");
    write(&fixture.vault, "notes/b.md", "created\n");
    store.end_turn("plain", &turn, false).unwrap();

    let outcome = store.undo("plain", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(fixture.read("notes/a.md").unwrap(), "first\n");
    assert!(fixture.read("notes/b.md").is_none());
    assert!(outcome.changes.groups.iter().all(|group| group.undone));
    for root in [&fixture.vault, &fixture.stores] {
        let repository = walk_names(root)
            .into_iter()
            .find(|name| name.contains(".git"));
        assert_eq!(repository, None, "{}", root.display());
    }
}

fn walk_names(root: &Path) -> Vec<String> {
    let mut names = Vec::new();
    for entry in fs::read_dir(root).unwrap().flatten() {
        names.push(entry.path().to_string_lossy().into_owned());
        if entry.file_type().unwrap().is_dir() {
            names.extend(walk_names(&entry.path()));
        }
    }
    names
}

#[test]
fn a_dirty_repository_shows_the_same_git_status_before_the_turn_and_after_its_undo() {
    let fixture = Fixture::new(&[("tracked.md", "committed\n")]);
    git(&fixture.vault, &["init", "--quiet"]);
    for (key, value) in [
        ("user.name", "atlas test"),
        ("user.email", "test@example.invalid"),
        ("commit.gpgsign", "false"),
        ("core.autocrlf", "false"),
        ("core.hooksPath", ".no-hooks"),
    ] {
        git(&fixture.vault, &["config", key, value]);
    }
    git(&fixture.vault, &["add", "tracked.md"]);
    git(&fixture.vault, &["commit", "--quiet", "-m", "one"]);
    // The person's own unfinished work: a modified tracked file and an untracked note.
    write(&fixture.vault, "tracked.md", "the person's edit\n");
    write(&fixture.vault, "draft.md", "untracked\n");
    let status = || {
        git(
            &fixture.vault,
            &["status", "--porcelain=v1", "--untracked-files=all"],
        )
    };
    let head = || git(&fixture.vault, &["rev-parse", "HEAD"]);
    let before = (status(), head());

    let store = fixture.store();
    let turn = store.begin_turn("dirty").unwrap().turn_id;
    assert_eq!(
        (status(), head()),
        before,
        "the snapshot itself changes nothing Git sees"
    );
    write(&fixture.vault, "tracked.md", "the agent's edit\n");
    write(&fixture.vault, "agent.md", "new\n");
    store.end_turn("dirty", &turn, false).unwrap();
    assert_ne!(status(), before.0);

    store.undo("dirty", None, &fixture.writer()).unwrap();
    assert_eq!((status(), head()), before);
    assert_eq!(fixture.read("tracked.md").unwrap(), "the person's edit\n");
}

#[test]
fn a_file_the_person_edited_after_the_turn_is_refused_and_keeps_their_bytes() {
    let fixture = Fixture::new(&[("a.md", "before\n"), ("b.md", "before b\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("later-edit").unwrap().turn_id;
    write(&fixture.vault, "a.md", "agent\n");
    store.close_group("later-edit", &turn, false).unwrap();
    write(&fixture.vault, "b.md", "agent b\n");
    store.end_turn("later-edit", &turn, false).unwrap();
    write(&fixture.vault, "a.md", "the person's later edit\n");

    let listed = store.changes("later-edit").unwrap();
    let edited: Vec<bool> = listed
        .groups
        .iter()
        .flat_map(|group| group.files.iter().map(|file| file.edited_since))
        .collect();
    assert_eq!(edited, [true, false]);

    let outcome = store.undo("later-edit", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.refused.len(), 1);
    assert_eq!(outcome.refused.first().unwrap().edited, ["a.md"]);
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(fixture.read("a.md").unwrap(), "the person's later edit\n");
    assert_eq!(fixture.read("b.md").unwrap(), "before b\n");
}

#[test]
fn undo_puts_back_the_binding_files_and_never_the_audit_logs() {
    let logs = [
        ".ontology-atlas/activity.jsonl",
        ".ontology-atlas/llm-audit.jsonl",
        ".ontology-atlas/agent-activity.json",
        ".ontology-atlas/map-analysis.jsonl",
    ];
    let mut files: Vec<(&str, &str)> = logs.iter().map(|log| (*log, "{\"line\":1}\n")).collect();
    files.push(("a.md", "before\n"));
    files.push((BINDING_FILES[0], "{\"projects\":{}}\n"));
    let fixture = Fixture::new(&files);
    let store = fixture.store();
    let turn = store.begin_turn("audit").unwrap().turn_id;
    write(&fixture.vault, "a.md", "agent\n");
    write(
        &fixture.vault,
        BINDING_FILES[0],
        "{\"projects\":{\"p\":\"/code\"}}\n",
    );
    write(&fixture.vault, BINDING_FILES[1], "{\"receipt\":1}\n");
    for log in logs {
        write(&fixture.vault, log, "{\"line\":1}\n{\"line\":2}\n");
    }
    store.end_turn("audit", &turn, false).unwrap();

    store.undo("audit", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert_eq!(
        fixture.read(BINDING_FILES[0]).unwrap(),
        "{\"projects\":{}}\n"
    );
    assert!(fixture.read(BINDING_FILES[1]).is_none());
    for log in logs {
        assert_eq!(
            fixture.read(log).unwrap(),
            "{\"line\":1}\n{\"line\":2}\n",
            "{log}"
        );
    }
}

/// Measures the snapshot on 20,000 notes. A cold store reads and copies every note once; after
/// that a turn reads only files whose stamp moved.
#[test]
fn a_twenty_thousand_note_vault_is_read_once_and_then_only_where_stamps_moved() {
    const NOTES: usize = 20_000;
    let fixture = Fixture::new(&[]);
    let settled = SystemTime::now() - Duration::from_secs(60);
    let mut vault_bytes = 0;
    for index in 0..NOTES {
        let text = format!(
            "---\ntitle: Note {index}\nkind: capability\n---\n\n{}\n",
            "Body text of a typical note, a few sentences long. ".repeat(30)
        );
        vault_bytes += text.len() as u64;
        let path = fixture
            .vault
            .join(format!("folder-{}/note-{index}.md", index % 200));
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, text).unwrap();
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(settled)
            .unwrap();
    }
    let store = fixture.store();

    let cold = store.begin_turn("large").unwrap();
    assert_eq!(cold.cost.files, NOTES);
    assert_eq!(cold.cost.read_files, NOTES);
    assert_eq!(cold.cost.stored_bytes, vault_bytes);
    store.end_turn("large", &cold.turn_id, false).unwrap();

    let warm = store.begin_turn("large").unwrap();
    assert_eq!(
        warm.cost.read_files, 0,
        "a settled note with an unmoved stamp is not read again"
    );
    write(&fixture.vault, "folder-7/note-7.md", "the agent's edit\n");
    let group_started = Instant::now();
    assert_eq!(store.close_group("large", &warm.turn_id, false).unwrap(), 1);
    let group_ms = group_started.elapsed().as_millis();
    store.end_turn("large", &warm.turn_id, false).unwrap();

    println!(
        "agent-undo {NOTES} notes, {vault_bytes} bytes: cold snapshot {} ms, warm snapshot {} ms, \
         one group {group_ms} ms, store {} bytes",
        cold.elapsed_ms, warm.elapsed_ms, warm.store_bytes
    );
}

#[test]
fn past_the_kept_conversations_the_oldest_goes_and_the_rest_still_undo() {
    let fixture = Fixture::new(&[("a.md", "version 0\n")]);
    let store = fixture.store();
    for conversation in 0..=KEPT_CONVERSATIONS {
        let id = format!("conversation-{conversation}");
        let turn = store.begin_turn(&id).unwrap().turn_id;
        write(
            &fixture.vault,
            "a.md",
            &format!("version {}\n", conversation + 1),
        );
        store.end_turn(&id, &turn, false).unwrap();
        // Records are ordered by their last change, which the clock must tell apart.
        std::thread::sleep(Duration::from_millis(2));
    }
    assert!(matches!(
        store.undo("conversation-0", None, &fixture.writer()),
        Err(UndoError::UnknownConversation)
    ));
    let newest = format!("conversation-{KEPT_CONVERSATIONS}");
    let outcome = store.undo(&newest, None, &fixture.writer()).unwrap();
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(
        fixture.read("a.md").unwrap(),
        format!("version {KEPT_CONVERSATIONS}\n")
    );
}
