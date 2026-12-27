use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime};
use test_git_settings as _;

use super::*;

/// A person's plain writer, standing in for the app's confined one.
struct PlainWriter(PathBuf);

impl VaultWriter for PlainWriter {
    fn holds_unsaved_words(&self, _: &str) -> bool {
        false
    }

    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        mode: Option<u32>,
        _replaces: Option<&[u8]>,
    ) -> Result<(), String> {
        let target = self.0.join(path);
        if let Some(folder) = target.parent() {
            fs::create_dir_all(folder).map_err(|error| error.to_string())?;
        }
        fs::write(&target, bytes).map_err(|error| error.to_string())?;
        #[cfg(unix)]
        if let Some(mode) = mode {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&target, fs::Permissions::from_mode(mode))
                .map_err(|error| error.to_string())?;
        }
        #[cfg(not(unix))]
        let _ = mode;
        Ok(())
    }

    fn remove(&self, path: &str, replaces: &[u8]) -> Result<(), String> {
        let target = self.0.join(path);
        match fs::read(&target) {
            Ok(held) if held != replaces => Err("the file changed".to_string()),
            Ok(_) => fs::remove_file(&target).map_err(|error| error.to_string()),
            Err(_) => Ok(()),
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
    let turn = store.begin_turn("conversation-a", false).unwrap().turn_id;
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
        store
            .close_group("conversation-a", &turn, false, AgentWindow::Unknown)
            .unwrap(),
        3
    );
    // A second write of the same turn is a group of its own.
    write(
        &fixture.vault,
        "capabilities/other.md",
        "edited by the agent\n",
    );
    store
        .end_turn("conversation-a", &turn, false, AgentWindow::Unknown)
        .unwrap();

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
        refused_files(&refused),
        [("capabilities/new.md".to_string(), HeldBack::Edited)]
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
    let turn = store.begin_turn("plain", false).unwrap().turn_id;
    write(&fixture.vault, "notes/a.md", "agent\n");
    write(&fixture.vault, "notes/b.md", "created\n");
    store
        .end_turn("plain", &turn, false, AgentWindow::Unknown)
        .unwrap();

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
    let turn = store.begin_turn("dirty", false).unwrap().turn_id;
    assert_eq!(
        (status(), head()),
        before,
        "the snapshot itself changes nothing Git sees"
    );
    write(&fixture.vault, "tracked.md", "the agent's edit\n");
    write(&fixture.vault, "agent.md", "new\n");
    store
        .end_turn("dirty", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert_ne!(status(), before.0);

    store.undo("dirty", None, &fixture.writer()).unwrap();
    assert_eq!((status(), head()), before);
    assert_eq!(fixture.read("tracked.md").unwrap(), "the person's edit\n");
}

fn refused_files(outcome: &UndoOutcome) -> Vec<(String, HeldBack)> {
    outcome
        .refused
        .iter()
        .flat_map(|group| &group.files)
        .map(|file| (file.path.clone(), file.reason))
        .collect()
}

/// Two writes of one conversation change the same file. The older one is held back by the newer, not
/// by the person, and goes back once the newer has.
#[test]
fn a_file_a_later_write_changed_again_is_held_back_by_that_write() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("twice", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "first\n");
    store
        .close_group("twice", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "a.md", "second\n");
    store
        .end_turn("twice", &turn, false, AgentWindow::Unknown)
        .unwrap();
    let reasons = || -> Vec<Option<HeldBack>> {
        let changes = store.changes("twice").unwrap();
        let files = changes.groups.iter().flat_map(|group| &group.files);
        files.map(|file| file.held_back).collect()
    };
    let undo = |group| store.undo("twice", Some(group), &fixture.writer()).unwrap();

    assert_eq!(reasons(), [Some(HeldBack::LaterWrite), None]);
    let later = vec![("a.md".to_string(), HeldBack::LaterWrite)];
    assert_eq!(refused_files(&undo("1-1")), later);
    write(&fixture.vault, "a.md", "the person's\n");
    assert_eq!(reasons(), [Some(HeldBack::Edited); 2]);
    write(&fixture.vault, "a.md", "second\n");

    assert!(undo("1-2").refused.is_empty());
    assert_eq!(reasons(), [None, None]);
    assert!(undo("1-1").refused.is_empty());
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
}

/// Where the disk opens a file under either letter case, a rename that changes only that is refused
/// for what it is, never as the person's edit, and the file stays.
#[test]
fn a_rename_of_letter_case_alone_is_refused_for_that_reason() {
    for (from, to) in [
        ("notes/plan.md", "notes/Plan.md"),
        ("notes/plan.md", "Notes/plan.md"),
    ] {
        let fixture = Fixture::new(&[(from, "the plan\n"), ("user.md", "uses plan\n")]);
        if !fixture.vault.join("USER.md").exists() {
            return;
        }
        let store = fixture.store();
        let turn = store.begin_turn("case", false).unwrap().turn_id;
        let renamed = if to.starts_with("Notes") {
            ("notes", "Notes")
        } else {
            (from, to)
        };
        fs::rename(fixture.vault.join(renamed.0), fixture.vault.join(renamed.1)).unwrap();
        write(&fixture.vault, "user.md", "uses Plan\n");
        store
            .end_turn("case", &turn, false, AgentWindow::Unknown)
            .unwrap();

        let outcome = store.undo("case", None, &fixture.writer()).unwrap();
        assert_eq!(
            refused_files(&outcome),
            [(from.to_string(), HeldBack::LetterCase)]
        );
        assert_eq!(fixture.read(to).unwrap(), "the plan\n");
        assert_eq!(fixture.read("user.md").unwrap(), "uses Plan\n");
    }
}

#[test]
fn a_file_the_person_edited_after_the_turn_is_refused_and_keeps_their_bytes() {
    let fixture = Fixture::new(&[("a.md", "before\n"), ("b.md", "before b\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("later-edit", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "agent\n");
    store
        .close_group("later-edit", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "b.md", "agent b\n");
    store
        .end_turn("later-edit", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "a.md", "the person's later edit\n");

    let listed = store.changes("later-edit").unwrap();
    let held_back: Vec<Option<HeldBack>> = listed
        .groups
        .iter()
        .flat_map(|group| group.files.iter().map(|file| file.held_back))
        .collect();
    assert_eq!(held_back, [Some(HeldBack::Edited), None]);

    let outcome = store.undo("later-edit", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.refused.len(), 1);
    assert_eq!(
        refused_files(&outcome),
        [("a.md".to_string(), HeldBack::Edited)]
    );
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
    let turn = store.begin_turn("audit", false).unwrap().turn_id;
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
    store
        .end_turn("audit", &turn, false, AgentWindow::Unknown)
        .unwrap();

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

/// A cold store reads and copies every note once; after that a turn reads only files whose stamp
/// moved. The reads are counted, so a few hundred notes show it as well as a large vault would.
#[test]
fn a_vault_is_read_once_and_then_only_where_stamps_moved() {
    const NOTES: usize = 400;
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
            .join(format!("folder-{}/note-{index}.md", index % 20));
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

    let cold = store.begin_turn("many", false).unwrap();
    assert_eq!(cold.cost.files, NOTES);
    assert_eq!(cold.cost.read_files, NOTES);
    assert_eq!(cold.cost.stored_bytes, vault_bytes);
    store
        .end_turn("many", &cold.turn_id, false, AgentWindow::Unknown)
        .unwrap();

    let warm = store.begin_turn("many", false).unwrap();
    assert_eq!(
        warm.cost.read_files, 0,
        "a settled note with an unmoved stamp is not read again"
    );
    write(&fixture.vault, "folder-7/note-7.md", "the agent's edit\n");
    assert_eq!(
        store
            .close_group("many", &warm.turn_id, false, AgentWindow::Unknown)
            .unwrap(),
        1
    );
    store
        .end_turn("many", &warm.turn_id, false, AgentWindow::Unknown)
        .unwrap();
}

/// A person's save while an agent turn is open is theirs: undoing the turn leaves it, and a file the
/// agent wrote after the person goes back to the person's bytes, not to the turn's start.
#[test]
fn a_person_s_write_during_an_open_turn_is_never_undone() {
    let fixture = Fixture::new(&[("a.md", "a before\n"), ("c.md", "c before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("together", false).unwrap().turn_id;
    store
        .person_write("a.md", || {
            fs::write(fixture.vault.join("a.md"), "a by the person\n")
        })
        .unwrap();
    store
        .person_write("c.md", || {
            fs::write(fixture.vault.join("c.md"), "c by the person\n")
        })
        .unwrap();
    write(&fixture.vault, "b.md", "b by the agent\n");
    write(&fixture.vault, "c.md", "c by the agent after the person\n");
    store
        .end_turn("together", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let outcome = store.undo("together", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(fixture.read("a.md").unwrap(), "a by the person\n");
    assert_eq!(fixture.read("b.md"), None);
    assert_eq!(fixture.read("c.md").unwrap(), "c by the person\n");
}

fn clock_ms() -> i64 {
    let since = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap();
    i64::try_from(since.as_millis()).unwrap()
}

/// Now, as the page tells it: a disk's clock may stand up to 16 ms behind (`CLOCK_STEP_MS`).
fn tool_start_ms() -> i64 {
    clock_ms() - 20
}

/// The window of a reading that begins now, with no tool at work: later than every write before it.
fn quiet() -> AgentWindow {
    std::thread::sleep(Duration::from_millis(5));
    AgentWindow::QuietUntil(clock_ms())
}

fn others_of(store: &UndoStore, conversation: &str) -> Vec<String> {
    let changes = store.changes(conversation).unwrap();
    changes
        .changed_by_others
        .into_iter()
        .flat_map(|changed| changed.files)
        .collect()
}

/// Another editor's save between two of the agent's writes: the undo keeps those words, also in a
/// file the agent wrote before and after, and the record names the file.
#[test]
fn another_editor_s_save_between_the_agent_s_writes_survives_the_undo() {
    let fixture = Fixture::new(&[("a.md", "a before\n"), ("mine.md", "mine before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("editor", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "a by the person\n");
    write(&fixture.vault, "mine.md", "mine by the person\n");
    let closed = store.close_group("editor", &turn, false, quiet());
    assert_eq!(closed.unwrap(), 0);
    let began = tool_start_ms();
    write(&fixture.vault, "a.md", "a by the agent\n");
    store
        .end_turn("editor", &turn, false, AgentWindow::Since(began))
        .unwrap();
    assert_eq!(others_of(&store, "editor"), ["a.md", "mine.md"]);

    store.undo("editor", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a by the person\n");
    assert_eq!(fixture.read("mine.md").unwrap(), "mine by the person\n");
}

/// Two agents in turn in one folder: the undo of the first keeps all that the second wrote, also in
/// a file both changed.
#[test]
fn another_conversation_s_later_writes_survive_the_undo() {
    let fixture = Fixture::new(&[("both.md", "before\n"), ("own.md", "own before\n")]);
    let store = fixture.store();
    let first = store.begin_turn("built-in", false).unwrap().turn_id;
    write(&fixture.vault, "both.md", "by the first\n");
    store
        .close_group("built-in", &first, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "own.md", "own by the first\n");
    store
        .end_turn("built-in", &first, false, AgentWindow::Unknown)
        .unwrap();
    let second = store.begin_turn("hosted", false).unwrap().turn_id;
    write(&fixture.vault, "both.md", "by the second\n");
    write(&fixture.vault, "new.md", "new by the second\n");
    store
        .end_turn("hosted", &second, false, AgentWindow::Unknown)
        .unwrap();

    let outcome = store.undo("built-in", None, &fixture.writer()).unwrap();
    assert_eq!(
        refused_files(&outcome),
        [("both.md".to_string(), HeldBack::Edited)]
    );
    assert_eq!(fixture.read("both.md").unwrap(), "by the second\n");
    assert_eq!(fixture.read("new.md").unwrap(), "new by the second\n");
    assert_eq!(fixture.read("own.md").unwrap(), "own before\n");
}

/// One scan finds both: the disk's own time of change tells the earlier save from the agent's.
#[test]
fn a_file_changed_before_the_agent_s_tool_began_is_not_the_agent_s() {
    let fixture = Fixture::new(&[("a.md", "a before\n"), ("mine.md", "mine before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("clock", false).unwrap().turn_id;
    std::thread::sleep(Duration::from_millis(50));
    write(&fixture.vault, "mine.md", "mine by the person\n");
    std::thread::sleep(Duration::from_millis(50));
    let began = tool_start_ms();
    write(&fixture.vault, "a.md", "a by the agent\n");
    store
        .end_turn("clock", &turn, false, AgentWindow::Since(began))
        .unwrap();
    assert_eq!(others_of(&store, "clock"), ["mine.md"]);
    store.undo("clock", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a before\n");
    assert_eq!(fixture.read("mine.md").unwrap(), "mine by the person\n");
}

/// A folder's rename leaves the times of the files in it alone, and an undo still puts it all back.
#[test]
fn a_folder_the_agent_renamed_goes_back_whole() {
    let fixture = Fixture::new(&[("notes/a.md", "a\n"), ("notes/b.md", "b\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("move", false).unwrap().turn_id;
    std::thread::sleep(Duration::from_millis(50));
    let began = tool_start_ms();
    fs::rename(fixture.vault.join("notes"), fixture.vault.join("archive")).unwrap();
    store
        .end_turn("move", &turn, false, AgentWindow::Since(began))
        .unwrap();
    assert!(others_of(&store, "move").is_empty());
    store.undo("move", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("notes/a.md").unwrap(), "a\n");
    assert_eq!(fixture.read("archive/a.md"), None);
}

/// The agent writes a folder, then puts it in the place of the person's: the files keep the time
/// they were written at, before the last scan, and the person's text still comes back.
#[test]
fn a_folder_replaced_by_one_the_agent_prepared_gives_the_person_s_back() {
    let fixture = Fixture::new(&[("docs/index.md", "by the person\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("swap", false).unwrap().turn_id;
    let began = tool_start_ms();
    write(&fixture.vault, "draft/index.md", "by the agent\n");
    std::thread::sleep(Duration::from_millis(20));
    store
        .close_group("swap", &turn, false, AgentWindow::Since(began))
        .unwrap();
    std::thread::sleep(Duration::from_millis(20));
    let began = tool_start_ms();
    fs::remove_dir_all(fixture.vault.join("docs")).unwrap();
    fs::rename(fixture.vault.join("draft"), fixture.vault.join("docs")).unwrap();
    store
        .end_turn("swap", &turn, false, AgentWindow::Since(began))
        .unwrap();
    assert!(others_of(&store, "swap").is_empty());
    store.undo("swap", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("docs/index.md").unwrap(), "by the person\n");
    assert_eq!(fixture.read("draft/index.md"), None);
}

/// The folder was quiet when the reading began, and a tool started and wrote before it ended.
#[test]
fn a_write_that_began_during_a_quiet_reading_is_the_agent_s() {
    let fixture = Fixture::new(&[
        ("a.md", "a before\n"),
        ("mine.md", "mine\n"),
        ("gone.md", "gone\n"),
    ]);
    let store = fixture.store();
    let turn = store.begin_turn("quiet", false).unwrap().turn_id;
    write(&fixture.vault, "mine.md", "mine by the person\n");
    fs::remove_file(fixture.vault.join("gone.md")).unwrap();
    std::thread::sleep(Duration::from_millis(50));
    let reading = tool_start_ms();
    write(&fixture.vault, "a.md", "a by the agent\n");
    store
        .end_turn("quiet", &turn, false, AgentWindow::QuietUntil(reading))
        .unwrap();
    assert_eq!(others_of(&store, "quiet"), ["gone.md", "mine.md"]);
    store.undo("quiet", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a before\n");
    assert_eq!(fixture.read("gone.md"), None);
}

/// Nobody can tell a save made while a long command runs from the command's, so the answer says so.
#[test]
fn a_group_says_when_the_agent_was_at_work_long_enough_to_hide_a_save() {
    let fixture = Fixture::new(&[("a.md", "a before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("long", false).unwrap().turn_id;
    for (text, began) in [
        ("brief\n", tool_start_ms()),
        ("long\n", clock_ms() - 60_000),
    ] {
        write(&fixture.vault, "a.md", text);
        store
            .close_group("long", &turn, false, AgentWindow::Since(began))
            .unwrap();
    }
    let groups = store.changes("long").unwrap().groups;
    let told: Vec<bool> = groups.iter().map(|group| group.may_hold_others).collect();
    assert_eq!(told, [false, true]);
}

/// A write that joins the group before it, with another editor's save between the two.
#[test]
fn a_joined_group_goes_back_to_the_words_saved_between_its_two_writes() {
    let fixture = Fixture::new(&[("a.md", "a before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("joined", false).unwrap().turn_id;
    let agent = |text| {
        let began = tool_start_ms();
        write(&fixture.vault, "a.md", text);
        store
            .close_group("joined", &turn, true, AgentWindow::Since(began))
            .unwrap();
    };
    agent("first by the agent\n");
    write(&fixture.vault, "a.md", "by the person\n");
    store.close_group("joined", &turn, false, quiet()).unwrap();
    agent("second by the agent\n");
    store.end_turn("joined", &turn, false, quiet()).unwrap();
    store.undo("joined", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "by the person\n");
}

#[test]
fn a_refused_save_leaves_the_agent_s_edit_the_turn_s_to_undo() {
    let fixture = Fixture::new(&[("a.md", "a before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("refused", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "a by the agent\n");
    store
        .person_write("a.md", || Err::<(), _>("changed on disk"))
        .unwrap_err();
    store
        .end_turn("refused", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store.undo("refused", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a before\n");
}

/// The API-key agent writes through the app's own commands, so in its turn those writes are its
/// own and come back on undo.
#[test]
fn a_turn_that_writes_through_the_app_keeps_those_writes_its_own() {
    let fixture = Fixture::new(&[("a.md", "a before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("api-key", true).unwrap().turn_id;
    store
        .person_write("a.md", || {
            fs::write(fixture.vault.join("a.md"), "a by the agent\n")
        })
        .unwrap();
    store
        .end_turn("api-key", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store.undo("api-key", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a before\n");
}

/// The no-card rule asks this verdict, so a write the scan would never copy asks first.
#[test]
fn only_a_file_the_scan_copies_counts_as_tracked() {
    let fixture = Fixture::new(&[
        ("notes/plain.md", "kept\n"),
        ("target/doc/notes.md", "generated\n"),
        (
            "target/CACHEDIR.TAG",
            "Signature: 8a477f597d28d172789f06886806bc55\n",
        ),
    ]);
    let root = &fixture.vault;
    let deep = |levels: usize| {
        let mut path: Vec<String> = (0..levels - 1).map(|level| format!("d{level}")).collect();
        path.push("note.md".into());
        path.join("/")
    };
    assert!(tracks(root, "notes/plain.md"));
    assert!(tracks(root, "notes/not-yet/made.md"));
    assert!(tracks(root, "notes\\plain.md"));
    assert!(
        tracks(root, &deep(13)),
        "13 segments sit at the walk's last level"
    );
    assert!(!tracks(root, &deep(14)));
    assert!(!tracks(root, "target/doc/notes.md"));
    assert!(!tracks(root, "target/new.md"));
    assert!(!tracks(root, "pkg/node_modules/readme.md"));
    // The one vault walk skips build output as the app's map and the agent's program do.
    assert!(!tracks(root, "build/notes.md"));
    assert!(!tracks(root, "dist/notes.md"));
    assert!(!tracks(root, "out/notes.md"));
    assert!(!tracks(root, "capabilities\\.github\\x.md"));
    assert!(!tracks(root, ".ontology-atlas/library-collections.json"));
    assert!(tracks(root, ".ontology-atlas/project-sources.json"));
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(root.join("notes"), root.join("linked")).unwrap();
        assert!(!tracks(root, "linked/plain.md"));
    }
    // The verdict and the scan agree on every file that exists.
    write(root, &deep(13), "deep\n");
    write(root, &deep(14).replace("d0/", "e0/"), "too deep\n");
    let copies = tempfile::tempdir().unwrap();
    let content = content_store::ContentStore::open(copies.path().to_path_buf());
    let scanned = vault_scan::scan(
        root,
        &vault_scan::VaultScan::default(),
        &content,
        &std::collections::BTreeSet::default(),
    )
    .unwrap()
    .next;
    let mut listed: Vec<&str> = scanned.files.keys().map(String::as_str).collect();
    listed.sort_unstable();
    assert_eq!(listed, [deep(13).as_str(), "notes/plain.md"]);
}

fn record_count(fixture: &Fixture) -> usize {
    let key = vault_index::vault_key(&fixture.vault);
    fs::read_dir(fixture.stores.join(key).join("conversations"))
        .map_or(0, |entries| entries.flatten().count())
}

/// A mapping run spreads one job over many conversations, so a count would drop the run's oldest
/// while it still runs. Records go by age and by the bytes their copies take.
#[test]
fn twenty_one_writing_conversations_all_still_undo_and_empty_ones_evict_nothing() {
    let fixture = Fixture::new(&[]);
    let store = fixture.store();
    for conversation in 0..21 {
        let id = format!("run-{conversation}");
        let turn = store.begin_turn(&id, false).unwrap().turn_id;
        write(
            &fixture.vault,
            &format!("note-{conversation}.md"),
            "the agent's\n",
        );
        store
            .end_turn(&id, &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
    assert_eq!(record_count(&fixture), 21);
    for conversation in 0..25 {
        let id = format!("quiet-{conversation}");
        let turn = store.begin_turn(&id, false).unwrap().turn_id;
        store
            .end_turn(&id, &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
    assert_eq!(
        record_count(&fixture),
        21,
        "a turn that writes nothing writes no record"
    );
    let outcome = store.undo("run-0", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(fixture.read("note-0.md"), None);
}

#[test]
fn a_record_past_its_days_or_the_byte_budget_goes_and_the_newest_stays() {
    let fixture = Fixture::new(&[("a.md", "start\n")]);
    let aged = fixture.store().with_retention(0, u64::MAX);
    for conversation in 0..3 {
        let id = format!("old-{conversation}");
        let turn = aged.begin_turn(&id, false).unwrap().turn_id;
        write(&fixture.vault, &format!("old-{conversation}.md"), "x\n");
        aged.end_turn(&id, &turn, false, AgentWindow::Unknown)
            .unwrap();
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(
        record_count(&fixture),
        1,
        "only the newest outlives a zero-day keep"
    );

    let budget = fixture.store().with_retention(i64::MAX, 30);
    for conversation in 0..3 {
        let id = format!("large-{conversation}");
        let turn = budget.begin_turn(&id, false).unwrap().turn_id;
        write(
            &fixture.vault,
            "a.md",
            &format!("rewrite {conversation} {}\n", "x".repeat(20)),
        );
        budget
            .end_turn(&id, &turn, false, AgentWindow::Unknown)
            .unwrap();
        std::thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(budget.changes("large-2").unwrap().groups.len(), 1);
    assert!(matches!(
        budget.undo("large-0", None, &fixture.writer()),
        Err(UndoError::UnknownConversation)
    ));
}

/// A turn's last scan that fails keeps its writes: they are listed as not recorded yet, and the
/// next undo records and puts them back.
#[cfg(unix)]
#[test]
fn a_failed_final_scan_keeps_the_turn_s_writes_for_the_next_close() {
    use std::os::unix::fs::PermissionsExt;
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("failing", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "the agent's\n");
    fs::set_permissions(&fixture.vault, fs::Permissions::from_mode(0o000)).unwrap();
    let ended = store.end_turn("failing", &turn, false, AgentWindow::Unknown);
    fs::set_permissions(&fixture.vault, fs::Permissions::from_mode(0o755)).unwrap();
    // Nothing of a folder that cannot be listed is exact, so its scan is refused.
    assert!(
        matches!(ended, Err(UndoError::FolderUnreadable)),
        "{ended:?}"
    );
    assert!(store.changes("failing").unwrap().unrecorded);

    let outcome = store.undo("failing", None, &fixture.writer()).unwrap();
    assert_eq!(outcome.restored.len(), 1);
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert!(!outcome.changes.unrecorded);
}

/// Whether this process reads a folder with no permission bits (root does), which no test of an
/// unreadable folder can plant.
#[cfg(unix)]
fn reads_without_permission() -> bool {
    use std::os::unix::fs::PermissionsExt;
    let probe = tempfile::tempdir().unwrap();
    fs::set_permissions(probe.path(), fs::Permissions::from_mode(0o000)).unwrap();
    let read = fs::read_dir(probe.path()).is_ok();
    fs::set_permissions(probe.path(), fs::Permissions::from_mode(0o700)).unwrap();
    read
}

#[cfg(unix)]
fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}

#[cfg(unix)]
fn recorded(changes: &ConversationChanges) -> Vec<(String, FileChange)> {
    changes
        .groups
        .iter()
        .flat_map(|group| &group.files)
        .map(|file| (file.path.clone(), file.change))
        .collect()
}

#[cfg(unix)]
fn not_seen(changes: &ConversationChanges) -> Vec<(u32, Vec<String>)> {
    changes
        .not_seen
        .iter()
        .map(|not_seen| (not_seen.turn, not_seen.folders.clone()))
        .collect()
}

/// Unreadable for the turn's first scan only: its notes were never copied, so reading them at the
/// close must not make them the agent's creations, which an undo would delete. What the agent
/// wrote there stays, and the record says undo did not cover the folder.
#[cfg(unix)]
#[test]
fn a_folder_the_first_scan_could_not_read_is_left_out_of_the_turn() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[("private/kept.md", "the person's\n"), ("a.md", "before\n")]);
    let private = fixture.vault.join("private");
    let store = fixture.store();
    set_mode(&private, 0o000);
    let begun = store.begin_turn("first", false);
    set_mode(&private, 0o755);
    let turn = begun.unwrap().turn_id;
    write(&fixture.vault, "a.md", "the agent's\n");
    write(&fixture.vault, "private/new.md", "the agent's note\n");
    store
        .end_turn("first", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let outcome = store.undo("first", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("private/kept.md").unwrap(), "the person's\n");
    assert_eq!(
        fixture.read("private/new.md").unwrap(),
        "the agent's note\n"
    );
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert_eq!(
        recorded(&outcome.changes),
        [("a.md".to_string(), FileChange::Modified)]
    );
    assert_eq!(
        not_seen(&outcome.changes),
        [(1, vec!["private".to_string()])]
    );
}

/// Unreadable for a later scan only: that scan would list the folder's notes as deleted by the
/// agent and the next as created by it, so undoing the later group alone would delete notes the
/// turn never touched. Nothing below the folder is recorded for the rest of the turn.
#[cfg(unix)]
#[test]
fn a_folder_a_later_scan_could_not_read_is_left_out_for_the_rest_of_the_turn() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[("private/kept.md", "the person's\n"), ("a.md", "before\n")]);
    let private = fixture.vault.join("private");
    let store = fixture.store();
    let turn = store.begin_turn("later", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "the agent's\n");
    set_mode(&private, 0o000);
    let closed = store.close_group("later", &turn, false, AgentWindow::Unknown);
    set_mode(&private, 0o755);
    assert_eq!(closed.unwrap(), 1);
    write(&fixture.vault, "b.md", "the agent's too\n");
    store
        .end_turn("later", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let latest = store
        .changes("later")
        .unwrap()
        .groups
        .last()
        .unwrap()
        .id
        .clone();
    store
        .undo("later", Some(&latest), &fixture.writer())
        .unwrap();
    assert_eq!(fixture.read("private/kept.md").unwrap(), "the person's\n");
    assert_eq!(fixture.read("b.md"), None);
    let outcome = store.undo("later", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("private/kept.md").unwrap(), "the person's\n");
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert_eq!(
        recorded(&outcome.changes),
        [
            ("a.md".to_string(), FileChange::Modified),
            ("b.md".to_string(), FileChange::Created)
        ]
    );
    assert_eq!(
        not_seen(&outcome.changes),
        [(1, vec!["private".to_string()])]
    );
}

/// A folder no scan could read, as one the person locked: undo stays available for the rest of
/// the vault, every turn.
#[cfg(unix)]
#[test]
fn a_folder_no_scan_could_read_leaves_undo_for_the_rest_of_the_vault() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[("private/kept.md", "the person's\n"), ("a.md", "before\n")]);
    let private = fixture.vault.join("private");
    let store = fixture.store();
    set_mode(&private, 0o000);
    let ran = (|| {
        let turn = store.begin_turn("locked", false)?.turn_id;
        write(&fixture.vault, "a.md", "the agent's\n");
        store.end_turn("locked", &turn, false, AgentWindow::Unknown)?;
        store.undo("locked", None, &fixture.writer())
    })();
    set_mode(&private, 0o755);
    let outcome = ran.unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert_eq!(fixture.read("private/kept.md").unwrap(), "the person's\n");
    assert_eq!(
        not_seen(&outcome.changes),
        [(1, vec!["private".to_string()])]
    );
}

/// Only the folder that could not be read is left out, not the folder around it.
#[cfg(unix)]
#[test]
fn only_the_folder_that_could_not_be_read_is_left_out_not_its_parent() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[
        ("notes/private/kept.md", "the person's\n"),
        ("notes/b.md", "before\n"),
    ]);
    let private = fixture.vault.join("notes/private");
    let store = fixture.store();
    set_mode(&private, 0o000);
    let ran = (|| {
        let turn = store.begin_turn("nested", false)?.turn_id;
        write(&fixture.vault, "notes/b.md", "the agent's\n");
        write(&fixture.vault, "notes/c.md", "new\n");
        store.end_turn("nested", &turn, false, AgentWindow::Unknown)?;
        store.undo("nested", None, &fixture.writer())
    })();
    set_mode(&private, 0o755);
    let outcome = ran.unwrap();
    assert_eq!(fixture.read("notes/b.md").unwrap(), "before\n");
    assert_eq!(fixture.read("notes/c.md"), None);
    assert_eq!(
        fixture.read("notes/private/kept.md").unwrap(),
        "the person's\n"
    );
    assert_eq!(
        recorded(&outcome.changes),
        [
            ("notes/b.md".to_string(), FileChange::Modified),
            ("notes/c.md".to_string(), FileChange::Created)
        ]
    );
    assert_eq!(
        not_seen(&outcome.changes),
        [(1, vec!["notes/private".to_string()])]
    );
}

/// The agent writes a note below a folder the turn could not see, twice. The later groups read
/// the folder again, but from the agent's own first write: recording that would put the note
/// back half way. It is not undone at all, and the record names its folder.
#[cfg(unix)]
#[test]
fn a_note_the_agent_wrote_below_a_folder_not_seen_is_never_half_undone() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[("private/kept.md", "the person's\n"), ("a.md", "before\n")]);
    let private = fixture.vault.join("private");
    let store = fixture.store();
    set_mode(&private, 0o000);
    let begun = store.begin_turn("twice", false);
    set_mode(&private, 0o755);
    let turn = begun.unwrap().turn_id;
    write(&fixture.vault, "private/kept.md", "the agent's first\n");
    write(&fixture.vault, "a.md", "the agent's\n");
    assert_eq!(
        store
            .close_group("twice", &turn, false, AgentWindow::Unknown)
            .unwrap(),
        1
    );
    write(&fixture.vault, "private/kept.md", "the agent's second\n");
    store
        .end_turn("twice", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let outcome = store.undo("twice", None, &fixture.writer()).unwrap();
    assert_eq!(
        fixture.read("private/kept.md").unwrap(),
        "the agent's second\n"
    );
    assert_eq!(fixture.read("a.md").unwrap(), "before\n");
    assert_eq!(
        recorded(&outcome.changes),
        [("a.md".to_string(), FileChange::Modified)]
    );
    assert_eq!(
        not_seen(&outcome.changes),
        [(1, vec!["private".to_string()])]
    );
}

/// A write below a folder undo cannot see would be in no group, so it is not one the no-card path
/// may apply: below a folder that cannot be listed now, or one a scan of the open turn missed even
/// once it reads again. A later turn that sees the folder tracks it again.
#[cfg(unix)]
#[test]
fn a_write_below_a_folder_undo_cannot_see_is_not_tracked() {
    if reads_without_permission() {
        return;
    }
    let fixture = Fixture::new(&[("private/kept.md", "the person's\n"), ("a.md", "before\n")]);
    let root = &fixture.vault;
    let private = root.join("private");
    let store = fixture.store();
    set_mode(&private, 0o000);
    let locked_now = (
        tracks(root, "private/new.md"),
        tracks(root, "private/deeper/new.md"),
        tracks(root, "a.md"),
    );
    let begun = store.begin_turn("asks", false);
    set_mode(&private, 0o755);
    assert_eq!(locked_now, (false, false, true));
    let turn = begun.unwrap().turn_id;

    assert!(
        tracks(root, "private/new.md"),
        "the folder lists again; the turn did not see it"
    );
    assert!(!store.tracks("private/new.md"));
    assert!(!store.tracks("private\\new.md"));
    assert!(store.tracks("a.md"));
    assert!(store.tracks("public/new.md"));
    assert_eq!(
        store
            .close_group("asks", &turn, false, AgentWindow::Unknown)
            .unwrap(),
        0
    );
    assert!(
        !store.tracks("private/new.md"),
        "a scan that reads it again does not make the turn see it"
    );
    store
        .end_turn("asks", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let next = store.begin_turn("asks", false).unwrap().turn_id;
    assert!(store.tracks("private/new.md"));
    store
        .end_turn("asks", &next, false, AgentWindow::Unknown)
        .unwrap();
}

/// Taking the folder off the list mid-turn lets the turn end; the store goes then.
#[test]
fn a_store_forgotten_during_a_turn_goes_when_the_turn_ends() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("leaving", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "the agent's\n");
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    assert!(dir.exists(), "the open turn still has its baseline");
    store
        .end_turn("leaving", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert!(!dir.exists());
}

/// The page that would have ended the turn is gone, at a reload as at a quit.
#[test]
fn a_store_forgotten_during_a_turn_goes_when_the_app_ends_the_turn() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    store.begin_turn("leaving", false).unwrap();
    write(&fixture.vault, "a.md", "the agent's\n");
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    UndoStore::end_open_turns(&fixture.stores, EndsTurns::OfAPage).unwrap();
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    assert!(!dir.exists());
}

/// The folder is chosen again before the turn it left the list in has ended.
#[test]
fn a_turn_after_the_folder_came_back_keeps_its_undo_and_nothing_from_before() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let left = store.begin_turn("own", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "one\n");
    store
        .close_group("own", &left, false, AgentWindow::Unknown)
        .unwrap();
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();

    let turn = store.begin_turn("own", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "two\n");
    store
        .end_turn("own", &turn, false, AgentWindow::Unknown)
        .unwrap();

    assert_eq!(store.changes("own").unwrap().groups.len(), 1);
    store.undo("own", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "one\n");
}

/// What the next launch reads after the folder was removed and chosen again during `turn`, which
/// `end` ends: the turn's undo, and nothing the removal deleted.
fn assert_the_turn_alone_outlives_the_removal(end: impl FnOnce(&Fixture, &str)) {
    let fixture = Fixture::new(&[("a.md", "before\n"), ("b.md", "before\n")]);
    let store = fixture.store();
    for (conversation, text) in [("other", "zero\n"), ("own", "one\n")] {
        let earlier = store.begin_turn(conversation, false).unwrap().turn_id;
        write(&fixture.vault, "a.md", text);
        store
            .end_turn(conversation, &earlier, false, AgentWindow::Unknown)
            .unwrap();
    }
    let turn = store.begin_turn("own", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "two\n");
    store
        .close_group("own", &turn, false, AgentWindow::Unknown)
        .unwrap();
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    UndoStore::chosen_again(&fixture.stores, &fixture.vault).unwrap();
    write(&fixture.vault, "b.md", "two\n");
    end(&fixture, &turn);

    store.forget_this_launch();
    assert!(store.changes("other").unwrap().groups.is_empty());
    let groups = store.changes("own").unwrap().groups;
    assert_eq!(
        groups.iter().map(|group| group.turn).collect::<Vec<_>>(),
        [2, 2]
    );
    store.undo("own", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "one\n");
    assert_eq!(fixture.read("b.md").unwrap(), "before\n");
}

#[test]
fn a_turn_keeps_its_undo_when_its_folder_is_removed_and_chosen_again_before_it_ends() {
    assert_the_turn_alone_outlives_the_removal(|fixture, turn| {
        fixture
            .store()
            .end_turn("own", turn, false, AgentWindow::Unknown)
            .unwrap();
    });
}

#[test]
fn a_turn_the_app_ends_keeps_its_undo_when_its_folder_was_chosen_again() {
    assert_the_turn_alone_outlives_the_removal(|fixture, _| {
        UndoStore::end_open_turns(&fixture.stores, EndsTurns::OfAPage).unwrap();
    });
}

#[test]
fn what_a_removal_could_not_delete_at_the_turns_end_goes_before_the_next_turn() {
    use confined_files::fault_points::{Fault, FaultRun};
    assert_the_turn_alone_outlives_the_removal(|fixture, turn| {
        let store = fixture.store();
        let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
        let other = dir.join("conversations").join(format!(
            "{}.json",
            &crate::content_store::content_hash(b"other")[..16]
        ));
        let refused = FaultRun::under(&other, 0, Fault::Fails);
        store
            .end_turn("own", turn, false, AgentWindow::Unknown)
            .unwrap_err();
        drop(refused);
        let next = store.begin_turn("own", false).unwrap().turn_id;
        store
            .end_turn("own", &next, false, AgentWindow::Unknown)
            .unwrap();
    });
}

#[test]
fn a_folder_removed_once_more_after_it_was_chosen_again_loses_its_store() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("leaving", false).unwrap().turn_id;
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    UndoStore::chosen_again(&fixture.stores, &fixture.vault).unwrap();
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    store
        .end_turn("leaving", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert!(
        !fixture
            .stores
            .join(vault_index::vault_key(&fixture.vault))
            .exists()
    );
}

#[test]
fn forgetting_every_store_leaves_none_that_says_whose_it_is() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let other = Fixture::new(&[("a.md", "before\n")]);
    for vault in [&fixture.vault, &other.vault] {
        let store = UndoStore::new(&fixture.stores, vault);
        let turn = store.begin_turn("own", false).unwrap().turn_id;
        write(vault, "a.md", "two\n");
        store
            .end_turn("own", &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
    UndoStore::forget_every(&fixture.stores).unwrap();
    for vault in [&fixture.vault, &other.vault] {
        let dir = fixture.stores.join(vault_index::vault_key(vault));
        assert!(!dir.exists());
        assert!(vault.join("a.md").exists());
    }
}

/// Clear all is the person's word for every store, one that cannot say whose it is too.
#[test]
fn forgetting_every_store_takes_those_that_do_not_say_whose_they_are() {
    let fixture = Fixture::new(&[]);
    let place = |name: &str| fixture.stores.join(name);
    for (name, owner) in [
        ("0000000000000001", None),
        ("0000000000000002", Some("cut sho")),
        ("0000000000000003", Some(r#"{ "format": 999 }"#)),
    ] {
        std::fs::create_dir_all(place(name).join("conversations")).unwrap();
        if let Some(owner) = owner {
            std::fs::write(place(name).join("root.txt"), owner).unwrap();
        }
    }
    std::fs::create_dir_all(place("not-a-store")).unwrap();
    std::fs::write(place("0000000000000004"), "a file").unwrap();
    UndoStore::forget_every(&fixture.stores).unwrap();
    for name in ["0000000000000001", "0000000000000002", "0000000000000003"] {
        assert!(!place(name).exists(), "{name}");
    }
    assert!(place("not-a-store").exists());
    assert!(place("0000000000000004").exists());
}

/// A folder no list ever held, as in the app's own folder, may be worked in again before a launch.
#[test]
fn a_turn_begun_in_a_cleared_store_loses_what_was_cleared_and_keeps_its_own_undo() {
    let fixture = Fixture::new(&[("a.md", "one")]);
    let store = fixture.store();
    let turn = |text: &str| {
        let id = store.begin_turn("talk", false).unwrap().turn_id;
        write(&fixture.vault, "a.md", text);
        store
            .end_turn("talk", &id, false, AgentWindow::Unknown)
            .unwrap();
    };
    turn("two");
    let (_marks, marked) = UndoStore::mark_every(&fixture.stores);
    marked.unwrap();
    turn("three");
    UndoStore::settle_marked(&fixture.stores, |_, _| MarkedStore::Delete).unwrap();
    assert_eq!(store.changes("talk").unwrap().groups.len(), 1);
}

#[test]
fn marks_taken_back_leave_the_one_that_was_there() {
    let fixture = Fixture::new(&[]);
    let store = fixture.store();
    store.begin_turn("talk", false).unwrap();
    let decided = || {
        let seen = std::cell::Cell::new(None);
        UndoStore::settle_marked(&fixture.stores, |_, by| {
            seen.set(Some(by));
            MarkedStore::Leave
        })
        .unwrap();
        seen.get()
    };
    let every = || UndoStore::mark_every(&fixture.stores).0;
    let marks = every();
    assert_eq!(decided(), Some(MarkedBy::Everything));
    marks.take_back().unwrap();
    assert_eq!(decided(), None);
    UndoStore::mark_taken_off(&fixture.stores, &fixture.vault).unwrap();
    every().take_back().unwrap();
    assert_eq!(decided(), Some(MarkedBy::Folder));
}

#[cfg(unix)]
#[test]
fn no_store_is_deleted_through_a_link() {
    let fixture = Fixture::new(&[("notes/a.md", "the person's\n")]);
    std::fs::create_dir_all(&fixture.stores).unwrap();
    let linked = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    std::os::unix::fs::symlink(&fixture.vault, &linked).unwrap();
    UndoStore::forget_every(&fixture.stores).unwrap();
    let _ = UndoStore::forget(&fixture.stores, &fixture.vault);
    assert_eq!(fixture.read("notes/a.md").unwrap(), "the person's\n");

    let elsewhere = Fixture::new(&[]);
    let behind = elsewhere.vault.join("0000000000000001");
    std::fs::create_dir_all(&behind).unwrap();
    std::fs::write(behind.join("kept"), "x").unwrap();
    let stores = elsewhere.stores.join("linked-stores");
    std::os::unix::fs::symlink(&elsewhere.vault, &stores).unwrap();
    UndoStore::forget_every(&stores).unwrap_err();
    assert!(behind.join("kept").exists());
}

#[test]
fn an_entry_that_vanishes_during_a_deletion_leaves_none_of_the_others() {
    use confined_files::fault_points::{Fault, FaultRun};
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("own", false).unwrap().turn_id;
    write(&fixture.vault, "a.md", "two\n");
    store
        .end_turn("own", &turn, false, AgentWindow::Unknown)
        .unwrap();
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    for name in ["conversations", "content"] {
        let entry = dir.join(name);
        let vanishing = entry.clone();
        let taken = FaultRun::under(
            &entry,
            0,
            Fault::Meanwhile(Box::new(move || {
                std::fs::remove_dir_all(vanishing).unwrap();
            })),
        );
        UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
        drop(taken);
        assert!(!dir.exists(), "{name}");
        let turn = store.begin_turn("own", false).unwrap().turn_id;
        write(&fixture.vault, "a.md", name);
        store
            .end_turn("own", &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
}

#[test]
fn a_store_that_could_not_be_deleted_is_said_and_deleted_at_the_next_end() {
    use confined_files::fault_points::{Fault, FaultRun};
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("leaving", false).unwrap().turn_id;
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    let refused = FaultRun::under(&dir, 0, Fault::Fails);
    store
        .end_turn("leaving", &turn, false, AgentWindow::Unknown)
        .unwrap_err();
    drop(refused);
    UndoStore::end_open_turns(&fixture.stores, EndsTurns::OfAPage).unwrap();
    assert!(!dir.exists());
}

/// The page that opened the turn is gone, so nothing would ever close it.
#[test]
fn a_store_a_reload_could_not_delete_holds_no_turn_open() {
    use confined_files::fault_points::{Fault, FaultRun};
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = fixture.store();
    store.begin_turn("leaving", false).unwrap();
    UndoStore::forget(&fixture.stores, &fixture.vault).unwrap();
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    let refused = FaultRun::under(&dir, 0, Fault::Fails);
    UndoStore::end_open_turns(&fixture.stores, EndsTurns::OfAPage).unwrap_err();
    drop(refused);

    let turn = store.begin_turn("another", false).unwrap().turn_id;
    store
        .end_turn("another", &turn, false, AgentWindow::Unknown)
        .unwrap();
}

/// One file being written as the scan reads it costs that file's change in this group, never the
/// snapshot, and an undo counts it as the person's edit in progress.
#[test]
fn a_file_that_keeps_changing_is_marked_and_the_scan_goes_on() {
    let fixture = Fixture::new(&[("busy.md", "busy\n"), ("a.md", "before\n")]);
    let store = fixture.store();
    let busy = fixture.vault.join("busy.md");
    let first = store.begin_turn("busy", false).unwrap();
    store
        .end_turn("busy", &first.turn_id, false, AgentWindow::Unknown)
        .unwrap();

    vault_scan::KEEPS_CHANGING
        .lock()
        .unwrap()
        .insert(busy.clone());
    let turn = store.begin_turn("busy", false).unwrap();
    assert_eq!(turn.cost.unstable_files, 1);
    write(&fixture.vault, "a.md", "the agent's\n");
    let closed = store.end_turn("busy", &turn.turn_id, false, AgentWindow::Unknown);
    vault_scan::KEEPS_CHANGING.lock().unwrap().remove(&busy);
    closed.unwrap();
    let changes = store.changes("busy").unwrap();
    assert_eq!(changes.groups.len(), 1);
    assert_eq!(changes.groups[0].files.len(), 1);

    let edit = store.begin_turn("busy-edit", false).unwrap().turn_id;
    write(&fixture.vault, "busy.md", "the agent's busy\n");
    store
        .end_turn("busy-edit", &edit, false, AgentWindow::Unknown)
        .unwrap();
    vault_scan::KEEPS_CHANGING
        .lock()
        .unwrap()
        .insert(busy.clone());
    let outcome = store.undo("busy-edit", None, &fixture.writer());
    vault_scan::KEEPS_CHANGING.lock().unwrap().remove(&busy);
    assert_eq!(outcome.unwrap().refused.len(), 1);
}

/// A deleted `0600` file comes back `0600`, with bytes that are not UTF-8 left exactly as they were.
#[cfg(unix)]
#[test]
fn a_put_back_file_has_its_bytes_and_its_mode() {
    use std::os::unix::fs::PermissionsExt;
    let fixture = Fixture::new(&[]);
    let secret = fixture.vault.join("private.md");
    fs::write(&secret, [0x23, 0x20, 0xff, 0xfe, 0x0a]).unwrap();
    fs::set_permissions(&secret, fs::Permissions::from_mode(0o600)).unwrap();
    let store = fixture.store();
    let turn = store.begin_turn("mode", false).unwrap().turn_id;
    fs::remove_file(&secret).unwrap();
    store
        .end_turn("mode", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store.undo("mode", None, &fixture.writer()).unwrap();
    assert_eq!(fs::read(&secret).unwrap(), [0x23, 0x20, 0xff, 0xfe, 0x0a]);
    assert_eq!(
        fs::metadata(&secret).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

/// A copy whose bytes a crash cut short is refused once, and the next scan of the same bytes keeps
/// it again, so the following undo works; a reopened store reads the new copy.
#[test]
fn a_damaged_copy_is_kept_again_by_the_next_put() {
    let dir = tempfile::tempdir().unwrap();
    let bytes = b"the version a turn started from\n";
    let hash = content_store::content_hash(bytes);
    content_store::ContentStore::open(dir.path().to_path_buf())
        .put(&hash, bytes)
        .unwrap();
    let pack = dir.path().join("00000000.pack");
    let mut damaged = fs::read(&pack).unwrap();
    damaged.truncate(damaged.len() - 4);
    fs::write(&pack, damaged).unwrap();

    let store = content_store::ContentStore::open(dir.path().to_path_buf());
    assert!(matches!(store.get(&hash), Err(UndoError::CopyDamaged)));
    assert!(
        store.put(&hash, bytes).unwrap() > 0,
        "the damaged copy left the index"
    );
    assert_eq!(store.get(&hash).unwrap(), bytes);
    let reopened = content_store::ContentStore::open(dir.path().to_path_buf());
    assert_eq!(reopened.get(&hash).unwrap(), bytes);
}

/// A person's save runs while a turn's start is scanning the vault: the scan holds no lock across
/// its reads. The scan is parked between two waits of one barrier, so the save either finishes
/// while it is parked or the test fails; the channel's timeout only keeps a regression from
/// hanging the run.
#[test]
fn a_person_s_save_is_not_blocked_by_a_turn_s_start_scanning() {
    let fixture = Fixture::new(&[("a.md", "a before\n")]);
    let store = std::sync::Arc::new(fixture.store());
    let parked = std::sync::Arc::new(std::sync::Barrier::new(2));
    *vault_scan::SCAN_PAUSE.lock().unwrap() = Some((fixture.vault.clone(), parked.clone()));
    let starting = {
        let store = store.clone();
        std::thread::spawn(move || store.begin_turn("parked", false))
    };
    parked.wait();
    let (saved, done) = std::sync::mpsc::channel();
    let saving = {
        let store = store.clone();
        let path = fixture.vault.join("a.md");
        std::thread::spawn(move || {
            let written = store.person_write("a.md", || fs::write(&path, "a by the person\n"));
            let _ = saved.send(written.is_ok());
        })
    };
    let finished_while_scanning = done.recv_timeout(Duration::from_secs(30));
    parked.wait();
    let turn = starting.join().unwrap().unwrap().turn_id;
    saving.join().unwrap();
    assert_eq!(finished_while_scanning, Ok(true));
    // The save landed during the snapshot, so it is the person's, not the turn's.
    write(&fixture.vault, "b.md", "b by the agent\n");
    store
        .end_turn("parked", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store.undo("parked", None, &fixture.writer()).unwrap();
    assert_eq!(fixture.read("a.md").unwrap(), "a by the person\n");
    assert_eq!(fixture.read("b.md"), None);
}

/// The folder leaves the list while a turn's start is scanning: the turn is already on its way, so
/// it keeps its store to its end like any open one.
#[test]
fn a_store_forgotten_while_a_turn_starts_goes_when_that_turn_ends() {
    let fixture = Fixture::new(&[("a.md", "before\n")]);
    let store = std::sync::Arc::new(fixture.store());
    let parked = std::sync::Arc::new(std::sync::Barrier::new(2));
    *vault_scan::SCAN_PAUSE.lock().unwrap() = Some((fixture.vault.clone(), parked.clone()));
    let starting = {
        let store = store.clone();
        std::thread::spawn(move || store.begin_turn("starting", false))
    };
    parked.wait();
    let forgetting = {
        let (stores, vault) = (fixture.stores.clone(), fixture.vault.clone());
        std::thread::spawn(move || UndoStore::forget(&stores, &vault))
    };
    // Long enough for the forget to reach its wait; a slower one finds the turn open and passes.
    std::thread::sleep(Duration::from_millis(100));
    parked.wait();
    let turn = starting.join().unwrap().unwrap().turn_id;
    forgetting.join().unwrap().unwrap();

    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    assert!(dir.exists(), "the turn still has its baseline");
    write(&fixture.vault, "a.md", "the agent's\n");
    store
        .end_turn("starting", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert!(!dir.exists());
}

/// A note may be its owner's alone, and the store holds copies of it.
#[cfg(unix)]
#[test]
fn every_file_of_the_store_is_its_owners_alone() {
    use std::os::unix::fs::PermissionsExt;
    let fixture = Fixture::new(&[("a.md", "private\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("private", false).unwrap().turn_id;
    fs::write(fixture.vault.join("a.md"), "changed\n").unwrap();
    store
        .end_turn("private", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let mut folders = vec![fixture.stores.join(vault_index::vault_key(&fixture.vault))];
    let mut files = 0;
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(folder).unwrap().map(Result::unwrap) {
            if entry.file_type().unwrap().is_dir() {
                folders.push(entry.path());
                continue;
            }
            files += 1;
            let mode = entry.metadata().unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600, "{:?} is {mode:o}", entry.path());
        }
    }
    assert!(files >= 4, "only {files} files");
}

/// A write cut short by a crash leaves its temporary file; the store removes every one another
/// process left when it is first used, and keeps the files it names.
#[test]
fn temporary_files_a_crash_left_in_the_store_are_swept_at_open() {
    let fixture = Fixture::new(&[("a.md", "a\n")]);
    let dir = fixture.stores.join(vault_index::vault_key(&fixture.vault));
    let left = [
        dir.join("vault-scan.partial-1"),
        dir.join("vault-scan.json.partial-1-0"),
        dir.join("conversations/0123456789abcdef.json.partial-1-3"),
        dir.join("content/index.txt.partial"),
    ];
    for path in &left {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "half").unwrap();
    }
    let kept = dir.join("content/index.txt");
    fs::write(&kept, "").unwrap();
    let store = fixture.store();
    store.changes("nobody").unwrap();
    for path in &left {
        assert!(!path.exists(), "{path:?}");
    }
    assert!(kept.exists());
    // What the store writes from now on leaves no temporary file behind.
    let turn = store.begin_turn("swept", false).unwrap().turn_id;
    store
        .end_turn("swept", &turn, false, AgentWindow::Unknown)
        .unwrap();
    let names: Vec<String> = fs::read_dir(&dir)
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    assert!(
        names.iter().all(|name| !name.contains(".partial")),
        "{names:?}"
    );
}

/// A note past the size a walk reads is not copied and not tracked, so no group names it and an
/// undo never writes over it.
#[test]
fn a_file_past_the_size_cap_is_left_uncopied_and_untracked() {
    let fixture = Fixture::new(&[("a.md", "a\n")]);
    let big = fs::File::create(fixture.vault.join("huge.md")).unwrap();
    big.set_len(confined_files::VAULT_NOTE_MAX_BYTES + 1)
        .unwrap();
    assert!(!tracks(&fixture.vault, "huge.md"));
    let begun = fixture.store().begin_turn("big", false).unwrap();
    assert_eq!(begun.cost.oversized_files, 1);
    assert_eq!(begun.cost.files, 1);
    assert!(begun.cost.read_bytes < 1024, "{}", begun.cost.read_bytes);
}

/// "Undo 6" in the app is one undo per group of the latest request, the newest first, that stops at
/// the first refusal. A page the person edited in the middle keeps their words, nothing older than it
/// is touched, the request before it stays, and the list says exactly what still stands.
#[test]
fn a_request_undone_write_by_write_stops_at_the_person_s_edit_and_counts_what_stands() {
    let fixture = Fixture::new(&[("wiki/a.md", "a before\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("wiki", false).unwrap().turn_id;
    write(&fixture.vault, "wiki/earlier.md", "an earlier request's\n");
    store
        .end_turn("wiki", &turn, false, AgentWindow::Unknown)
        .unwrap();

    let turn = store.begin_turn("wiki", false).unwrap().turn_id;
    for page in ["wiki/a.md", "wiki/b.md", "wiki/c.md", "wiki/d.md"] {
        write(&fixture.vault, page, "the agent's\n");
        store
            .close_group("wiki", &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
    store
        .end_turn("wiki", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "wiki/b.md", "the person's\n");

    let changes = store.changes("wiki").unwrap();
    let latest = changes.groups.iter().map(|group| group.turn).max().unwrap();
    let request: Vec<String> = changes
        .groups
        .iter()
        .filter(|group| group.turn == latest)
        .map(|group| group.id.clone())
        .collect();
    assert_eq!(request.len(), 4);

    let mut listed = changes;
    let mut refused = Vec::new();
    for id in request.iter().rev() {
        let outcome = store.undo("wiki", Some(id), &fixture.writer()).unwrap();
        refused = refused_files(&outcome);
        listed = outcome.changes;
        if !refused.is_empty() {
            break;
        }
    }

    assert_eq!(refused, [("wiki/b.md".to_string(), HeldBack::Edited)]);
    assert_eq!(fixture.read("wiki/b.md").unwrap(), "the person's\n");
    assert_eq!(fixture.read("wiki/a.md").unwrap(), "the agent's\n");
    assert!(fixture.read("wiki/earlier.md").is_some());
    assert_eq!(fixture.read("wiki/c.md"), None);
    assert_eq!(fixture.read("wiki/d.md"), None);
    let standing: Vec<&str> = listed
        .groups
        .iter()
        .filter(|group| group.turn == latest && !group.undone)
        .flat_map(|group| &group.files)
        .map(|file| file.path.as_str())
        .collect();
    assert_eq!(standing, ["wiki/a.md", "wiki/b.md"]);
    assert_eq!(store.changes("wiki").unwrap(), listed);
}

/// A request that added a page, linked it from another and then changed it again goes back to the
/// folder it began with: the new page is gone and the changed one has its old bytes.
#[test]
fn a_request_that_added_one_page_and_changed_another_leaves_the_folder_as_it_was() {
    let fixture = Fixture::new(&[("wiki/index.md", "no link\n")]);
    let store = fixture.store();
    let turn = store.begin_turn("pages", false).unwrap().turn_id;
    write(&fixture.vault, "wiki/new.md", "first\n");
    store
        .close_group("pages", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "wiki/index.md", "see [[wiki/new]]\n");
    store
        .close_group("pages", &turn, false, AgentWindow::Unknown)
        .unwrap();
    write(&fixture.vault, "wiki/new.md", "second\n");
    store
        .end_turn("pages", &turn, false, AgentWindow::Unknown)
        .unwrap();

    for group in store.changes("pages").unwrap().groups.iter().rev() {
        let outcome = store
            .undo("pages", Some(&group.id), &fixture.writer())
            .unwrap();
        assert!(outcome.refused.is_empty());
    }
    assert_eq!(fixture.read("wiki/new.md"), None);
    assert_eq!(fixture.read("wiki/index.md").unwrap(), "no link\n");
}
