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
        self.store.end_turn(conversation, &turn, false).unwrap();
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

#[test]
fn a_line_a_crash_cut_short_is_this_builds_and_the_index_is_swept() {
    let hash = content_hash(b"cut short\n");
    for left in [
        "",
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
    place.store.end_turn("own", &turn, false).unwrap();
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
    let shared = place.put("vault-scan.json", NEWER_SCAN);
    place.turn("own", "one\n");
    assert_eq!(fs::read(&newer).unwrap(), NEWER_SCAN);
    assert_eq!(fs::read(&shared).unwrap(), NEWER_SCAN);
    assert!(
        place
            .store
            .dir
            .join("vault-scan/1/vault-scan.json")
            .is_file()
    );
}

#[test]
fn a_store_a_build_before_formats_left_reads_as_before() {
    let place = Place::new();
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    fs::File::options()
        .write(true)
        .open(place.vault.join("a.md"))
        .unwrap()
        .set_modified(long_ago)
        .unwrap();
    place.store.begin_turn("own", false).unwrap();
    fs::write(place.vault.join("b.md"), "after the last write listed\n").unwrap();
    let dir = &place.store.dir;
    fs::rename(
        dir.join("vault-scan/1/vault-scan.json"),
        dir.join("vault-scan.json"),
    )
    .unwrap();
    place.put("open-turn.json", br#"{"conversationId":"own","turn":1}"#);
    place.store.forget_this_launch();

    let told = place.store.changes("own").unwrap().cut_short.unwrap();
    assert!(told.changed.iter().eq(["b.md"]), "{told:?}");
    place.store.forget_this_launch();
    let begun = place.store.begin_turn("own", false).unwrap();
    assert_eq!(begun.cost.read_files, 1, "a.md is known from the scan kept");
}
