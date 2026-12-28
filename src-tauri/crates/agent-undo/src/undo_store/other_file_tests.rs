use std::fs;
use std::path::PathBuf;
use std::time::Instant;

use super::*;
use crate::{HeldBack, VaultWriter, WhyCannotTell};

struct WritesNothing;

impl VaultWriter for WritesNothing {
    fn holds_unsaved_words(&self, _: &str) -> bool {
        false
    }

    fn write(&self, _: &str, _: &[u8], _: Option<u32>, _: Option<&[u8]>) -> Result<(), String> {
        Err("nothing is to be written".to_owned())
    }

    fn remove(&self, _: &str, _: &[u8]) -> Result<(), String> {
        Err("nothing is to be removed".to_owned())
    }
}

struct Place {
    _dirs: (tempfile::TempDir, tempfile::TempDir),
    vault: PathBuf,
    stores: PathBuf,
}

impl Place {
    fn new() -> Self {
        let dirs = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        Self {
            vault: fs::canonicalize(dirs.0.path()).unwrap(),
            stores: dirs.1.path().to_path_buf(),
            _dirs: dirs,
        }
    }

    fn store(&self) -> UndoStore {
        UndoStore::new(&self.stores, &self.vault)
    }

    fn put(&self, name: &str, bytes: &[u8]) {
        fs::write(self.vault.join(name), bytes).unwrap();
    }

    fn whole_store(&self) -> Vec<Vec<u8>> {
        let folder = self.store().dir;
        let mut found = Vec::new();
        let mut folders = vec![folder];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    folders.push(path);
                } else {
                    found.push(fs::read(path).unwrap());
                }
            }
        }
        found
    }
}

/// One turn that writes each of `writes` after its copy was asked for.
fn turn(place: &Place, store: &UndoStore, id: &str, writes: &[(&str, &[u8])]) {
    let turn = store.begin_turn(id, false).unwrap().turn_id;
    for (name, bytes) in writes {
        store
            .copy_before_a_write(id, &turn, &[(*name).to_owned()], |_| false)
            .unwrap();
        place.put(name, bytes);
        store
            .close_group(id, &turn, false, AgentWindow::Unknown)
            .unwrap();
    }
    store
        .end_turn(id, &turn, false, AgentWindow::Unknown)
        .unwrap();
}

/// The files that an undo reaches, and those it only names.
fn listed(store: &UndoStore, id: &str) -> (Vec<String>, Vec<String>) {
    let changes = store.changes(id).unwrap();
    let files = changes.groups.into_iter().flat_map(|group| group.files);
    let named = changes.cannot_tell.into_iter().map(|doubt| {
        assert_eq!(doubt.after, ShownText::NotKept);
        doubt.file.path
    });
    (files.map(|file| file.path).collect(), named.collect())
}

fn names(names: &[&str]) -> Vec<String> {
    names.iter().map(|name| (*name).to_owned()).collect()
}

#[test]
fn a_file_over_the_bound_of_one_is_named_and_not_copied() {
    let place = Place::new();
    place.put("fits.csv", &[b'a'; 100]);
    place.put("large.csv", &[b'b'; 101]);
    let store = place.store().with_bounds(100, 10_000);
    turn(
        &place,
        &store,
        "one",
        &[("fits.csv", b"x"), ("large.csv", b"y")],
    );
    assert_eq!(
        listed(&store, "one"),
        (names(&["fits.csv"]), names(&["large.csv"]))
    );
}

#[test]
fn a_file_that_a_write_made_too_large_is_named_and_not_copied() {
    let place = Place::new();
    place.put("grows.csv", b"small");
    let store = place.store().with_bounds(100, 10_000);
    turn(&place, &store, "one", &[("grows.csv", &[b'g'; 101])]);
    assert_eq!(listed(&store, "one"), (names(&[]), names(&["grows.csv"])));
    let whole = place.whole_store();
    assert!(
        !whole
            .iter()
            .any(|bytes| bytes.windows(101).any(|part| part == [b'g'; 101]))
    );
}

#[test]
fn a_turn_that_copied_all_it_may_only_names_the_rest_and_the_next_turn_copies_again() {
    let place = Place::new();
    for name in ["a.csv", "b.csv"] {
        place.put(name, &[b'a'; 80]);
    }
    let store = place.store().with_bounds(100, 150);
    let writes: [(&str, &[u8]); 2] = [("a.csv", &[b'c'; 80]), ("b.csv", b"x")];
    turn(&place, &store, "one", &writes);
    assert_eq!(
        listed(&store, "one"),
        (names(&["a.csv"]), names(&["b.csv"]))
    );
    turn(&place, &store, "two", &[("b.csv", b"y")]);
    assert_eq!(listed(&store, "two"), (names(&["b.csv"]), names(&[])));
}

#[test]
fn a_file_larger_than_what_a_turn_may_copy_still_is_named_alone() {
    let place = Place::new();
    place.put("a.csv", &[b'a'; 80]);
    place.put("b.csv", &[b'b'; 80]);
    let store = place.store().with_bounds(100, 150);
    turn(&place, &store, "one", &[("a.csv", b"x"), ("b.csv", b"y")]);
    assert_eq!(
        listed(&store, "one"),
        (names(&["a.csv"]), names(&["b.csv"]))
    );
    let whole = place.whole_store();
    assert!(
        !whole
            .iter()
            .any(|bytes| bytes.windows(80).any(|part| part == [b'b'; 80]))
    );
}

#[test]
fn what_the_writes_left_counts_as_copied_and_a_full_turn_copies_no_later_write() {
    let place = Place::new();
    place.put("a.csv", &[b'a'; 80]);
    place.put("b.csv", b"small");
    let store = place.store().with_bounds(100, 150);
    let writes: [(&str, &[u8]); 3] = [
        ("a.csv", &[b'c'; 80]),
        ("a.csv", &[b'd'; 81]),
        ("b.csv", b"x"),
    ];
    turn(&place, &store, "one", &writes);
    let (reached, mut named) = listed(&store, "one");
    named.sort();
    assert_eq!(reached, names(&["a.csv"]));
    assert_eq!(named, names(&["a.csv", "b.csv"]));
}

#[test]
fn a_deleted_file_that_was_not_copied_is_refused_to_an_undo() {
    let place = Place::new();
    place.put(".env", b"1");
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    store
        .copy_before_a_write("one", &turn, &names(&[".env"]), |_| false)
        .unwrap();
    fs::remove_file(place.vault.join(".env")).unwrap();
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    let doubt = store.changes("one").unwrap().cannot_tell.pop().unwrap();
    assert_eq!(doubt.file.change, FileChange::Deleted);
    let undone = store.undo("one", Some(&doubt.id), &WritesNothing).unwrap();
    assert!(undone.restored.is_empty());
    assert_eq!(undone.refused[0].files[0].reason, HeldBack::Edited);
}

#[test]
fn a_file_that_the_person_made_where_a_tool_was_about_to_is_not_the_agents() {
    let place = Place::new();
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    store
        .copy_before_a_write("one", &turn, &names(&["made.csv"]), |_| false)
        .unwrap();
    let saves = || fs::write(place.vault.join("made.csv"), "the person's");
    store.person_write("made.csv", saves).unwrap();
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert!(listed(&store, "one").0.is_empty());
}

#[cfg(unix)]
#[test]
fn a_link_is_followed_nowhere() {
    let place = Place::new();
    let outside = tempfile::tempdir().unwrap();
    fs::write(outside.path().join("far.csv"), "far away").unwrap();
    std::os::unix::fs::symlink(outside.path(), place.vault.join("linked")).unwrap();
    std::os::unix::fs::symlink(outside.path().join("far.csv"), place.vault.join("a.csv")).unwrap();
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    store
        .copy_before_a_write("one", &turn, &names(&["linked/far.csv", "a.csv"]), |_| {
            false
        })
        .unwrap();
    // A tool that writes beside and renames puts a file where the link was.
    fs::remove_file(place.vault.join("a.csv")).unwrap();
    place.put("a.csv", b"y");
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert_eq!(listed(&store, "one"), (names(&[]), names(&["a.csv"])));
    let whole = place.whole_store();
    assert!(
        !whole
            .iter()
            .any(|bytes| bytes.windows(8).any(|part| part == b"far away"))
    );
}

#[test]
fn the_copies_go_with_the_record_that_names_them() {
    let place = Place::new();
    place.put("data.csv", b"stood before");
    let store = place.store().with_retention(0, u64::MAX);
    turn(&place, &store, "one", &[("data.csv", b"written")]);
    let hash = content_hash(b"stood before");
    let keeps = || {
        let cell = store.state();
        let mut state = cell.lock();
        store.content(&mut state).keeps(&hash)
    };
    assert!(keeps());
    std::thread::sleep(std::time::Duration::from_millis(5));
    turn(&place, &store, "two", &[("note.md", b"n")]);
    std::thread::sleep(std::time::Duration::from_millis(5));
    turn(&place, &store, "three", &[("note.md", b"m")]);
    assert!(!keeps());
}

#[test]
fn a_crash_names_the_files_that_no_write_lists() {
    let place = Place::new();
    for name in ["listed.csv", "still.csv", "lost.csv", ".env"] {
        place.put(name, b"1");
    }
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    let all = names(&[
        "listed.csv",
        "still.csv",
        "lost.csv",
        ".env",
        "never-made.csv",
    ]);
    store
        .copy_before_a_write("one", &turn, &all, |_| false)
        .unwrap();
    place.put("listed.csv", b"22");
    store
        .close_group("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    place.put("lost.csv", b"22");
    place.put(".env", b"22");
    store.forget_this_launch();
    let told = store.changes("one").unwrap().cut_short.unwrap();
    assert!(told.changed.iter().eq([".env", "lost.csv"]), "{told:?}");
}

/// `cargo test --release -p agent-undo -- --ignored --nocapture the_wait`
#[test]
#[ignore = "it measures"]
fn the_wait_for_a_copy() {
    for size in [1_000_000, usize::try_from(MOST_OF_A_FILE).unwrap()] {
        let mut waits: Vec<_> = (0..15_u8)
            .map(|run| {
                let place = Place::new();
                let bytes: Vec<u8> = (0..size)
                    .map(|at| (at.wrapping_mul(2_654_435_761) >> 13).to_le_bytes()[0] ^ run)
                    .collect();
                place.put("data.bin", &bytes);
                let store = place.store();
                let turn = store.begin_turn("one", false).unwrap().turn_id;
                let began = Instant::now();
                store
                    .copy_before_a_write("one", &turn, &names(&["data.bin"]), |_| false)
                    .unwrap();
                began.elapsed()
            })
            .collect();
        waits.sort();
        println!("{size} bytes: median {:?}, most {:?}", waits[7], waits[14]);
    }
}

/// A turn that had `t.csv` copied and written, after which `spoils` is done to it and a note is written.
#[cfg(unix)]
fn a_note_written_after(place: &Place, spoils: impl FnOnce(&std::path::Path)) -> UndoStore {
    place.put("t.csv", b"1");
    place.put("note.md", b"before");
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    store
        .copy_before_a_write("one", &turn, &names(&["t.csv"]), |_| false)
        .unwrap();
    place.put("t.csv", b"22");
    spoils(&place.vault.join("t.csv"));
    place.put("note.md", b"after");
    store
        .close_group("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    store
}

#[cfg(unix)]
struct WritesThrough(PathBuf);

#[cfg(unix)]
impl VaultWriter for WritesThrough {
    fn holds_unsaved_words(&self, _: &str) -> bool {
        false
    }

    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        _: Option<u32>,
        _: Option<&[u8]>,
    ) -> Result<(), String> {
        fs::write(self.0.join(path), bytes).map_err(|error| error.to_string())
    }

    fn remove(&self, path: &str, _: &[u8]) -> Result<(), String> {
        fs::remove_file(self.0.join(path)).map_err(|error| error.to_string())
    }
}

#[cfg(unix)]
fn makes_unreadable(path: &std::path::Path) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o200)).unwrap();
}

#[cfg(unix)]
fn makes_a_pipe(path: &std::path::Path) {
    let made = std::process::Command::new("mkfifo").arg(path).status();
    assert!(made.unwrap().success());
}

#[cfg(unix)]
#[test]
fn a_copied_file_that_cannot_be_read_any_more_costs_a_note_nothing() {
    type Spoils = fn(&std::path::Path);
    let ways: [(&str, Spoils); 5] = [
        ("unreadable", makes_unreadable),
        ("a folder", |path| {
            fs::remove_file(path).unwrap();
            fs::create_dir(path).unwrap();
        }),
        ("a pipe", |path| {
            fs::remove_file(path).unwrap();
            makes_a_pipe(path);
        }),
        ("a link", |path| {
            fs::remove_file(path).unwrap();
            std::os::unix::fs::symlink("note.md", path).unwrap();
        }),
        ("too large", |path| {
            let file = fs::File::options().write(true).open(path).unwrap();
            file.set_len(64 * 1024 * 1024).unwrap();
        }),
    ];
    for (way, spoils) in ways {
        let place = Place::new();
        let store = a_note_written_after(&place, spoils);
        assert_eq!(
            listed(&store, "one"),
            (names(&["note.md"]), names(&["t.csv"])),
            "{way}"
        );
        let doubt = &store.changes("one").unwrap().cannot_tell[0];
        assert_eq!(doubt.file.change, FileChange::Modified, "{way}");
        let next = store.begin_turn("two", false).unwrap().turn_id;
        store
            .end_turn("two", &next, false, AgentWindow::Unknown)
            .unwrap();
        let undone = store.undo("one", None, &WritesThrough(place.vault.clone()));
        assert_eq!(undone.unwrap().restored.len(), 1, "{way}");
        let note = fs::read(place.vault.join("note.md")).unwrap();
        assert_eq!(note, b"before", "{way}");
    }
}

#[cfg(unix)]
#[test]
fn a_data_file_unreadable_after_the_turn_holds_back_its_own_undo_alone() {
    let place = Place::new();
    place.put("t.csv", b"1");
    place.put("note.md", b"before");
    let store = place.store();
    turn(
        &place,
        &store,
        "one",
        &[("note.md", b"after"), ("t.csv", b"22")],
    );
    makes_unreadable(&place.vault.join("t.csv"));
    assert_eq!(store.changes("one").unwrap().groups.len(), 2);
    let undone = store
        .undo("one", None, &WritesThrough(place.vault.clone()))
        .unwrap();
    assert_eq!(undone.restored.len(), 1);
    assert_eq!(undone.refused[0].files[0].reason, HeldBack::Edited);
    assert_eq!(fs::read(place.vault.join("note.md")).unwrap(), b"before");
}

#[cfg(unix)]
#[test]
fn an_undo_reads_nothing_through_a_folder_that_became_a_link() {
    for name in ["conf/config", "conf/config.md"] {
        let place = Place::new();
        fs::create_dir(place.vault.join("conf")).unwrap();
        place.put(name, b"1");
        let store = place.store();
        turn(&place, &store, "one", &[(name, b"22")]);
        let outside = tempfile::tempdir().unwrap();
        let far = outside.path().join(name.strip_prefix("conf/").unwrap());
        fs::write(&far, "far away").unwrap();
        fs::remove_dir_all(place.vault.join("conf")).unwrap();
        std::os::unix::fs::symlink(outside.path(), place.vault.join("conf")).unwrap();
        let undone = store
            .undo("one", None, &WritesThrough(place.vault.clone()))
            .unwrap();
        assert_eq!(undone.refused[0].files[0].reason, HeldBack::Edited);
        assert!(undone.changes.cannot_tell.is_empty(), "{name}");
        assert_eq!(fs::read(far).unwrap(), b"far away");
        let whole = place.whole_store();
        assert!(
            !whole
                .iter()
                .any(|bytes| bytes.windows(8).any(|part| part == b"far away")),
            "{name}"
        );
    }
}

#[cfg(unix)]
#[test]
fn a_file_with_a_second_name_is_named_and_not_copied() {
    let place = Place::new();
    place.put(".env", b"hidden words");
    fs::hard_link(place.vault.join(".env"), place.vault.join("table.csv")).unwrap();
    place.put("later.csv", b"1");
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    let both = names(&["table.csv", "later.csv"]);
    store
        .copy_before_a_write("one", &turn, &both, |_| false)
        .unwrap();
    place.put("table.csv", b"hidden words, more");
    fs::remove_file(place.vault.join("later.csv")).unwrap();
    fs::hard_link(place.vault.join(".env"), place.vault.join("later.csv")).unwrap();
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    let (reached, mut named) = listed(&store, "one");
    named.sort();
    assert_eq!(
        (reached, named),
        (names(&[]), names(&["later.csv", "table.csv"]))
    );
    let whole = place.whole_store();
    assert!(
        !whole
            .iter()
            .any(|bytes| bytes.windows(12).any(|part| part == b"hidden words"))
    );
}

#[cfg(unix)]
#[test]
fn a_look_in_the_middle_of_a_longer_write_keeps_the_earlier_copy() {
    let place = Place::new();
    place.put("t.csv", b"before");
    let store = place.store();
    let turn = store.begin_turn("one", false).unwrap().turn_id;
    store
        .copy_before_a_write("one", &turn, &names(&["t.csv"]), |_| false)
        .unwrap();
    let busy = place.vault.join("t.csv");
    place.put("t.csv", b"half");
    crate::vault_scan::KEEPS_CHANGING
        .lock()
        .unwrap()
        .insert(busy.clone());
    let looked = store.close_group("one", &turn, false, AgentWindow::Unknown);
    crate::vault_scan::KEEPS_CHANGING
        .lock()
        .unwrap()
        .remove(&busy);
    assert_eq!(looked.unwrap(), 0);
    place.put("t.csv", b"half and the rest");
    store
        .end_turn("one", &turn, false, AgentWindow::Unknown)
        .unwrap();
    assert_eq!(listed(&store, "one"), (names(&["t.csv"]), names(&[])));
    let undone = store.undo("one", None, &WritesThrough(place.vault));
    assert_eq!(undone.unwrap().restored.len(), 1);
    assert_eq!(fs::read(&busy).unwrap(), b"before");
}

#[test]
fn a_file_of_which_no_copy_was_made_says_so_as_its_reason() {
    let place = Place::new();
    place.put("large.csv", &[b'b'; 101]);
    let store = place.store().with_bounds(100, 10_000);
    turn(&place, &store, "one", &[("large.csv", b"y")]);
    let doubt = &store.changes("one").unwrap().cannot_tell[0];
    assert_eq!(doubt.why, Some(WhyCannotTell::NotCopied));
}
