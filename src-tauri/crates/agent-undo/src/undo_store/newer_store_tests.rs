use std::collections::HashSet;
use std::fs;

use confined_files::fault_points::FaultRun;

use super::*;

const NEWER_INDEX: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/index.txt");
const NEWER_PACK: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/00000007.pack");
const NEWER_MARK: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/open-turn.json");
const NEWER_ROOT: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/vault-root");
const NEWER_SCAN: &[u8] =
    include_bytes!("../../../../tests/fixtures/format-plus-one/agent-undo/vault-scan.json");

struct Place {
    _folders: (tempfile::TempDir, tempfile::TempDir),
    vault: PathBuf,
    store: UndoStore,
}

impl Place {
    fn new() -> Self {
        let folders = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let vault = fs::canonicalize(folders.0.path()).unwrap();
        fs::write(vault.join("a.md"), "start\n").unwrap();
        let store = UndoStore::new(folders.1.path(), &vault).with_retention(0, u64::MAX);
        fs::create_dir_all(store.dir.join(CONTENT_FOLDER)).unwrap();
        Self {
            _folders: folders,
            vault,
            store,
        }
    }

    fn put(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.store.dir.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, bytes).unwrap();
        path
    }

    fn turn(&self, conversation: &str, text: &str) {
        let turn = self.store.begin_turn(conversation, false).unwrap().turn_id;
        fs::write(self.vault.join("a.md"), text).unwrap();
        self.store
            .end_turn(conversation, &turn, false, AgentWindow::Unknown)
            .unwrap();
        std::thread::sleep(std::time::Duration::from_millis(5));
    }

    fn turns_that_drop_copies(&self) {
        for (conversation, text) in [
            ("first", "one\n"),
            ("second", "two\n"),
            ("third", "three\n"),
        ] {
            self.turn(conversation, text);
        }
    }

    fn index(&self) -> Vec<u8> {
        fs::read(self.store.dir.join(CONTENT_FOLDER).join("index.txt")).unwrap()
    }
}

#[test]
fn a_newer_undo_index_is_kept_as_it_is() {
    let place = Place::new();
    place.put("content/index.txt", NEWER_INDEX);
    place.turns_that_drop_copies();
    assert!(
        place.index().starts_with(NEWER_INDEX),
        "{}",
        String::from_utf8_lossy(&place.index())
    );
}

#[test]
fn a_newer_undo_pack_is_kept_as_it_is() {
    let place = Place::new();
    place.put("content/index.txt", NEWER_INDEX);
    let pack = place.put("content/00000007.pack", NEWER_PACK);
    place.turns_that_drop_copies();
    assert_eq!(fs::read(&pack).ok().as_deref(), Some(NEWER_PACK));
    let content = ContentStore::open(place.store.dir.join(CONTENT_FOLDER));
    for text in ["start\n", "one\n", "two\n", "three\n"] {
        let copy = content.get(&content_hash(text.as_bytes())).unwrap();
        assert_eq!(copy, text.as_bytes(), "this build's own copies stay beside");
    }
}

/// The file is held by another program while the store opens and given again before the sweep.
#[test]
fn a_sweep_keeps_the_copies_of_an_index_that_could_not_be_read_at_open() {
    let place = Place::new();
    place.turns_that_drop_copies();
    let folder = place.store.dir.join(CONTENT_FOLDER);
    let kept = content_hash(b"three\n");
    let held = FaultRun::unreadable(&folder.join("index.txt"));
    let content = ContentStore::open(folder);
    drop(held);
    content.put(&content_hash(b"added\n"), b"added\n").unwrap();

    let dropped = content.sweep(&HashSet::from([kept.as_str()])).unwrap();

    assert!(dropped > 0, "the copy nothing names goes");
    assert_eq!(content.get(&kept).unwrap(), b"three\n");
}

#[test]
fn a_copy_is_read_though_its_index_could_not_be_read_at_open() {
    let place = Place::new();
    place.turns_that_drop_copies();
    let folder = place.store.dir.join(CONTENT_FOLDER);
    let kept = content_hash(b"three\n");
    let held = FaultRun::unreadable(&folder.join("index.txt"));
    let content = ContentStore::open(folder);
    assert!(
        matches!(content.get(&kept), Err(UndoError::Io(_))),
        "a held index says nothing of the copy"
    );
    drop(held);
    assert_eq!(content.get(&kept).unwrap(), b"three\n");
    assert!(matches!(
        content.get(&content_hash(b"never kept\n")),
        Err(UndoError::CopyDamaged)
    ));
}

#[test]
fn a_sweep_that_cannot_read_a_file_of_the_store_keeps_every_copy() {
    for unread in [
        "content/index.txt",
        "content/00000002.pack",
        "conversations",
    ] {
        let place = Place::new();
        place.turns_that_drop_copies();
        let turn = place.store.begin_turn("fourth", false).unwrap().turn_id;
        fs::write(place.vault.join("a.md"), "four\n").unwrap();
        let packs: Vec<_> = files_below(&place.store.dir)
            .into_iter()
            .filter(|(path, _)| path.extension().is_some_and(|kind| kind == "pack"))
            .collect();
        let unread = place.store.dir.join(unread);
        assert!(unread.exists());
        let held = FaultRun::unreadable(&unread);
        let _ = place
            .store
            .end_turn("fourth", &turn, false, AgentWindow::Unknown);
        drop(held);
        for (path, bytes) in packs {
            let now = fs::read(&path).unwrap_or_default();
            assert!(now.starts_with(&bytes), "{}", unread.display());
        }
    }
}

/// The copies a newer Atlas's record names are kept, and one that cannot be read names some too.
#[test]
fn a_prune_beside_a_record_that_cannot_be_read_removes_nothing() {
    let mut place = Place::new();
    let keeps_nothing = std::mem::replace(
        &mut place.store.retention,
        Retention {
            keep_for_ms: i64::MAX,
            keep_bytes: u64::MAX,
        },
    );
    place.turn("first", "one\n");
    place.turn("second", "two\n");
    place.store.retention = keeps_nothing;
    let records = ["first", "second"].map(|name| place.store.record_path(name));
    let turn = place.store.begin_turn("third", false).unwrap().turn_id;
    fs::write(place.vault.join("a.md"), "three\n").unwrap();
    let held = FaultRun::unreadable(&records[0]);
    let _ = place
        .store
        .end_turn("third", &turn, false, AgentWindow::Unknown);
    drop(held);

    let content = ContentStore::open(place.store.dir.join(CONTENT_FOLDER));
    assert!(
        content.keeps(&content_hash(b"start\n")),
        "only the first names it"
    );
    assert!(records.iter().all(|record| record.exists()));
}

#[test]
fn a_mark_that_cannot_be_read_is_not_written_over() {
    let place = Place::new();
    let mark = place.put("open-turn.json", NEWER_MARK);
    let held = FaultRun::unreadable(&mark);
    let begun = place.store.begin_turn("own", false).map(|_| ());
    drop(held);
    assert_eq!(fs::read(&mark).unwrap(), NEWER_MARK);
    assert!(begun.is_err(), "the turn asks before each write");
}

#[test]
fn a_mark_that_cannot_be_read_now_is_told_of_later() {
    let place = Place::new();
    place.store.begin_turn("own", false).unwrap();
    fs::write(place.vault.join("b.md"), "after the last write listed\n").unwrap();
    place.store.forget_this_launch();
    let held = FaultRun::unreadable(&place.store.dir.join("open-turn.json"));
    let _ = place.store.changes("own");
    drop(held);
    let told = place.store.changes("own").unwrap().cut_short.unwrap();
    assert!(told.changed.iter().eq(["b.md"]), "{told:?}");
}

#[test]
fn a_line_a_crash_cut_short_is_this_builds_and_the_index_is_swept() {
    let hash = content_hash(b"cut short\n");
    for left in [
        "",
        // Two lines a power cut ran together, as builds before the line repair left them.
        &format!("{hash} 0 1{hash} 0 12 9\n"),
        "no line of any build\n",
        "format 1\n",
        "3f",
        &hash,
        &format!("{hash} 0"),
        &format!("{hash} 0 12 "),
    ] {
        let place = Place::new();
        place.put("content/index.txt", left.as_bytes());
        place.turns_that_drop_copies();
        let content = ContentStore::open(place.store.dir.join(CONTENT_FOLDER));
        assert!(!content.keeps(&content_hash(b"start\n")), "after {left:?}");
        assert!(content.keeps(&content_hash(b"three\n")), "after {left:?}");
    }
}

#[test]
fn a_newer_open_turn_mark_is_kept_as_it_is() {
    let place = Place::new();
    let mark = place.put("open-turn.json", NEWER_MARK);
    let begun = place.store.begin_turn("own", false).map(|_| ());
    assert_eq!(begun.unwrap_err().to_string(), "undo-store-newer");
    place.store.changes("own").unwrap();
    assert_eq!(fs::read(&mark).unwrap(), NEWER_MARK);
}

#[test]
fn a_newer_mark_written_while_a_turn_is_open_is_kept_as_it_is() {
    let place = Place::new();
    let turn = place.store.begin_turn("own", false).unwrap().turn_id;
    let mark = place.put("open-turn.json", NEWER_MARK);
    place
        .store
        .end_turn("own", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert_eq!(fs::read(&mark).unwrap(), NEWER_MARK);
}

#[test]
fn a_newer_undo_vault_root_is_kept_as_it_is() {
    let place = Place::new();
    let root = place.put("vault-root", NEWER_ROOT);
    let begun = place.store.begin_turn("own", false).map(|_| ());
    assert_eq!(begun.unwrap_err().to_string(), "undo-store-newer");
    assert_eq!(fs::read(&root).unwrap(), NEWER_ROOT);
}

#[test]
fn a_folder_off_the_list_takes_the_store_a_newer_atlas_wrote() {
    let place = Place::new();
    place.put("content/index.txt", NEWER_INDEX);
    place.put("content/00000007.pack", NEWER_PACK);
    place.put("open-turn.json", NEWER_MARK);
    place.put("vault-root", NEWER_ROOT);
    UndoStore::forget(place.store.dir.parent().unwrap(), &place.vault).unwrap();
    assert!(!place.store.dir.exists());
}

#[test]
fn a_newer_undo_scan_is_kept_as_it_is() {
    let place = Place::new();
    let newer = place.put("vault-scan/2/vault-scan.json", NEWER_SCAN);
    place.turn("own", "one\n");
    assert_eq!(fs::read(&newer).unwrap(), NEWER_SCAN);
    assert!(place.store.dir.join("vault-scan.json").is_file());
}

#[test]
fn another_formats_scan_goes_once_no_build_opened_it_for_thirty_days() {
    let place = Place::new();
    let recent = place.put("vault-scan/2/vault-scan.json", NEWER_SCAN);
    let stale = place.put("vault-scan/3/vault-scan.json", NEWER_SCAN);
    date(&recent, 29);
    date(&stale, 31);
    place.turn("own", "one\n");
    assert!(recent.exists());
    assert!(!stale.parent().unwrap().exists());
}

#[test]
fn a_scan_saved_long_ago_still_tells_what_a_cut_short_turn_changed() {
    let place = Place::new();
    date(&place.vault.join("a.md"), 401);
    place.store.begin_turn("own", false).unwrap();
    fs::write(place.vault.join("b.md"), "after the last write listed\n").unwrap();
    let dir = &place.store.dir;
    date(&dir.join("vault-scan.json"), 400);
    place.put("open-turn.json", br#"{"conversationId":"own","turn":1}"#);
    place.store.forget_this_launch();

    let told = place.store.changes("own").unwrap().cut_short.unwrap();
    assert!(told.changed.iter().eq(["b.md"]), "{told:?}");
    place.store.forget_this_launch();
    let begun = place.store.begin_turn("own", false).unwrap();
    assert_eq!(begun.cost.read_files, 1, "a.md is known from the scan kept");
}

/// What a crash or a hand leaves in `vault-root` names no vault and is no newer Atlas's.
#[test]
fn a_damaged_undo_vault_root_is_set_aside_with_its_bytes_and_the_turn_begins() {
    for damaged in [
        "/somewhere/else",
        "{",
        "{}",
        "null",
        r#"{"format":1}"#,
        r#"{"format":"2"}"#,
    ] {
        let place = Place::new();
        let root = place.put("vault-root", damaged.as_bytes());
        place.store.begin_turn("own", false).unwrap();
        assert_eq!(
            fs::read_to_string(&root).unwrap(),
            place.vault.to_string_lossy()
        );
        let aside: Vec<_> = fs::read_dir(&place.store.dir)
            .unwrap()
            .flatten()
            .filter(|entry| {
                let name = entry.file_name().to_string_lossy().into_owned();
                name.starts_with("vault-root.")
                    && fs::read(entry.path()).unwrap() == damaged.as_bytes()
            })
            .collect();
        assert_eq!(aside.len(), 1, "{damaged}");
    }
}

#[cfg(unix)]
#[test]
fn a_vault_root_that_cannot_be_read_is_left_alone() {
    let place = Place::new();
    let root = place.store.dir.join("vault-root");
    fs::create_dir(&root).unwrap();
    assert!(place.store.begin_turn("own", false).is_err());
    assert!(root.is_dir());
    assert_eq!(
        fs::read_dir(&place.store.dir).unwrap().count(),
        2,
        "nothing set aside"
    );
}

fn files_below(folder: &Path) -> Vec<(PathBuf, Vec<u8>)> {
    fs::read_dir(folder)
        .unwrap()
        .flatten()
        .flat_map(|entry| match entry.path() {
            path if path.is_dir() => files_below(&path),
            path => vec![(path.clone(), fs::read(path).unwrap())],
        })
        .collect()
}

fn date(file: &Path, days_ago: u64) {
    let written =
        std::time::SystemTime::now() - std::time::Duration::from_secs(days_ago * 24 * 60 * 60);
    let file = fs::File::options().write(true).open(file).unwrap();
    file.set_modified(written).unwrap();
}
