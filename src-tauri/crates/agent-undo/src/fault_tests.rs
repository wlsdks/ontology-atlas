//! What a person's folder holds after an undo, a snapshot or a group's close was cut short at any one
//! of its file operations: every case stops, fails or races operation 0, 1, 2 and on until none is
//! left (`confined_files::fault_points`), then goes on as a person would.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Fault, FaultRun, Operation, perform};
use confined_files::{is_atlas_temporary, write_file_durably_with};

use super::*;

const CONVERSATION: &str = "faults";

/// What the person wrote in the note the turn renames.
const RENAMED_WORDS: &str = "the person's words";

/// The folder before the turn. `left alone.md` is never the agent's.
const BEFORE: [(&str, &str); 7] = [
    (
        ".ontology-atlas/project-sources.json",
        "{\"root\":\"one\"}\n",
    ),
    (
        "capabilities/old.md",
        "---\ntitle: Old\n---\nthe person's words\n",
    ),
    ("capabilities/user.md", "uses [[capabilities/old]]\n"),
    ("changed.md", "the person's first words\n"),
    ("deleted.md", "kept by the person for years\n"),
    ("left alone.md", "the person's own\n"),
    ("twice.md", "one\n"),
];

type Folder = BTreeMap<String, String>;

struct Place {
    _setup: FaultRun,
    _dir: tempfile::TempDir,
    root: PathBuf,
    vault: PathBuf,
    stores: PathBuf,
}

/// Writes as the app does, whole or not at all, with every operation counted.
struct CountedWriter(PathBuf);

impl VaultWriter for CountedWriter {
    fn holds_unsaved_words(&self, _: &str) -> bool {
        false
    }

    fn write(
        &self,
        path: &str,
        bytes: &[u8],
        _mode: Option<u32>,
        replaces: Option<&[u8]>,
    ) -> Result<(), String> {
        let target = self.0.join(path);
        let folder = target.parent().unwrap();
        perform(Operation::MakeFolder, folder, || fs::create_dir_all(folder))
            .and_then(|()| {
                write_file_durably_with(
                    &target,
                    |file| confined_files::fault_points::write_whole(file, bytes, &target),
                    || {
                        let held = fs::read(&target).ok();
                        if held.as_deref() == replaces {
                            Ok(())
                        } else {
                            Err(std::io::Error::other("the file changed"))
                        }
                    },
                )
            })
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    fn remove(&self, path: &str, replaces: &[u8]) -> Result<(), String> {
        let target = self.0.join(path);
        if !target.exists() {
            return Ok(());
        }
        perform(Operation::Remove, &target, || {
            if fs::read(&target)? != replaces {
                return Err(std::io::Error::other("the file changed"));
            }
            fs::remove_file(&target)
        })
        .map_err(|error| error.to_string())
    }
}

impl Place {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let place = Self {
            vault: root.join("vault"),
            stores: root.join("stores"),
            _setup: FaultRun::unharmed(&root),
            root,
            _dir: dir,
        };
        for (path, text) in BEFORE {
            place.put(path, text);
        }
        place
    }

    fn put(&self, path: &str, text: &str) {
        let target = self.vault.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, text).unwrap();
    }

    fn take(&self, path: &str) {
        fs::remove_file(self.vault.join(path)).unwrap();
    }

    fn store(&self) -> UndoStore {
        UndoStore::new(&self.stores, &self.vault)
    }

    /// The store as the next launch finds it: nothing in memory.
    fn relaunched(&self) -> UndoStore {
        let store = self.store();
        store.forget_this_launch();
        store
    }

    fn undo(&self, store: &UndoStore) -> Result<UndoOutcome, UndoError> {
        store.undo(CONVERSATION, None, &CountedWriter(self.vault.clone()))
    }

    /// Every file of the folder, less what a write in progress keeps beside its file.
    fn folder(&self) -> Folder {
        let mut found = Folder::new();
        collect(&self.vault, &self.vault, &mut found);
        found
    }

    /// The first write of the turn: files changed, created and deleted, and the binding file.
    fn first_write(&self) {
        self.put(
            ".ontology-atlas/project-sources.json",
            "{\"root\":\"two\"}\n",
        );
        self.put("changed.md", "the agent's words\n");
        self.put("created/new note.md", "made by the agent\n");
        self.put("twice.md", "two\n");
        self.take("deleted.md");
    }

    /// The second write: a rename with its referrer, and a file the first write changed too.
    fn second_write(&self) {
        self.put(
            "capabilities/new.md",
            "---\ntitle: New\n---\nthe person's words\n",
        );
        self.put("capabilities/user.md", "uses [[capabilities/new]]\n");
        self.put("twice.md", "three\n");
        self.take("capabilities/old.md");
    }

    /// A turn of two writes, ended.
    fn turn_of_two_writes(&self) -> UndoStore {
        let store = self.store();
        let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
        self.first_write();
        store
            .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        self.second_write();
        store
            .end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        store
    }
}

fn collect(root: &Path, folder: &Path, found: &mut Folder) {
    for entry in fs::read_dir(folder).unwrap().flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if path.is_dir() {
            collect(root, &path, found);
        } else if !is_atlas_temporary(&name) {
            let relative = path.strip_prefix(root).unwrap().to_string_lossy();
            found.insert(
                relative.replace('\\', "/"),
                fs::read_to_string(&path).unwrap(),
            );
        }
    }
}

fn before() -> Folder {
    BEFORE
        .iter()
        .map(|(path, text)| ((*path).to_string(), (*text).to_string()))
        .collect()
}

/// The folder between the two writes, and after both.
fn after_writes() -> (Folder, Folder) {
    let place = Place::new();
    place.first_write();
    let between = place.folder();
    place.second_write();
    (between, place.folder())
}

/// Each file of `folder` is whole: it holds what one of `states` holds there, or is absent where one
/// of them has no such file.
fn torn_files(folder: &Folder, states: &[&Folder]) -> Vec<String> {
    let names: std::collections::BTreeSet<&String> = folder
        .keys()
        .chain(states.iter().flat_map(|state| state.keys()))
        .collect();
    names
        .into_iter()
        .filter(|name| {
            !states
                .iter()
                .any(|state| state.get(*name) == folder.get(*name))
        })
        .cloned()
        .collect()
}

fn differences(folder: &Folder, wanted: &Folder) -> Vec<String> {
    torn_files(folder, &[wanted])
}

type Planted = (&'static str, fn() -> Fault);

const FAULTS: [Planted; 3] = [
    ("dies", || Fault::Dies),
    ("fails", || Fault::Fails),
    ("disk full", || Fault::DiskFull),
];

/// Runs `case` for every fault at every operation until a run reaches none, and lists what each case
/// found wrong.
fn every_operation(
    case: impl Fn(&str, fn() -> Fault, usize) -> (Option<(Operation, PathBuf)>, Vec<String>),
) {
    let mut wrong = Vec::new();
    let mut cases = 0;
    for (name, fault) in FAULTS {
        for at in 0.. {
            let (reached, found) = case(name, fault, at);
            let Some((operation, _)) = reached else {
                break;
            };
            cases += 1;
            wrong.extend(
                found
                    .into_iter()
                    .map(|found| format!("{name} at {at} ({operation:?}): {found}")),
            );
        }
    }
    assert!(cases > 30, "only {cases} cases ran");
    assert!(
        wrong.is_empty(),
        "{} findings in {cases} cases:\n{}",
        wrong.len(),
        wrong.join("\n")
    );
}

/// The undo of a two-write turn is cut short, then pressed again.
#[test]
fn an_undo_cut_short_anywhere_is_finished_by_the_next_press() {
    let (between, after) = after_writes();
    let before = before();
    every_operation(|name, fault, at| {
        let place = Place::new();
        let store = place.turn_of_two_writes();
        let mut wrong = Vec::new();
        let run = FaultRun::under(&place.root, at, fault());
        let pressed = place.undo(&store);
        let reached = run.reached();
        drop(run);
        let folder = place.folder();
        for torn in torn_files(&folder, &[&before, &between, &after]) {
            wrong.push(format!("{torn} is torn"));
        }
        if !folder.values().any(|text| text.contains(RENAMED_WORDS)) {
            wrong.push("the renamed note's words are under no name".to_string());
        }
        let store = if name == "dies" {
            let store = place.relaunched();
            let changes = store.changes(CONVERSATION).unwrap();
            for (index, group) in changes.groups.iter().enumerate() {
                // A file a later standing write changed too is that write's, not this one's.
                let later: Vec<&String> = changes
                    .groups
                    .iter()
                    .skip(index + 1)
                    .filter(|group| !group.undone)
                    .flat_map(|group| group.files.iter().map(|file| &file.path))
                    .collect();
                for file in &group.files {
                    let told = later.contains(&&file.path).then_some(HeldBack::LaterWrite);
                    if file.held_back.is_some_and(|reason| Some(reason) != told) {
                        wrong.push(format!("listed as {:?}: {}", file.held_back, file.path));
                    }
                }
            }
            let whole = [&before, &between, &after].contains(&&folder);
            if !whole && !changes.groups.iter().any(|group| group.undo_unfinished) {
                wrong.push("half undone and not said so".to_string());
            }
            store
        } else {
            // The screen's sentence for these codes says the files are as they were.
            if let Err(error) = &pressed
                && !error.to_string().starts_with("undo-partway")
                && folder != after
            {
                wrong.push(format!("told `{error}` while files had moved"));
            }
            store
        };
        match place.undo(&store) {
            Err(error) => wrong.push(format!("the next press failed: {error}")),
            Ok(outcome) => {
                for refused in outcome.refused {
                    wrong.push(format!("told these were edited: {:?}", refused.files));
                }
                if !outcome.changes.groups.iter().all(|group| group.undone) {
                    wrong.push("a write still stands".to_string());
                }
            }
        }
        let left = differences(&place.folder(), &before);
        if !left.is_empty() {
            wrong.push(format!("never put back: {left:?}"));
        }
        (reached, wrong)
    });
}

/// The snapshot a turn starts with is cut short. It touches no note, and the next turn undoes whole.
#[test]
fn a_snapshot_cut_short_anywhere_leaves_the_next_turn_its_undo() {
    let before = before();
    every_operation(|name, fault, at| {
        let place = Place::new();
        let store = place.store();
        let mut wrong = Vec::new();
        let run = FaultRun::under(&place.root, at, fault());
        let begun = store.begin_turn(CONVERSATION, false);
        let reached = run.reached();
        drop(run);
        if place.folder() != before {
            wrong.push("the snapshot changed a note".to_string());
        }
        let store = if name == "dies" {
            place.relaunched()
        } else {
            store
        };
        drop(begun);
        let turn = match store.begin_turn(CONVERSATION, false) {
            Ok(begun) => begun.turn_id,
            Err(error) => return (reached, vec![format!("the next turn has no undo: {error}")]),
        };
        place.first_write();
        store
            .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        place.second_write();
        store
            .end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        // A copy kept in this launch must still be there for the next one.
        let store = place.relaunched();
        match place.undo(&store) {
            Err(error) => wrong.push(format!("its undo failed: {error}")),
            Ok(outcome) if !outcome.refused.is_empty() => {
                wrong.push(format!("its undo was refused: {:?}", outcome.refused));
            }
            Ok(_) => {}
        }
        let left = differences(&place.folder(), &before);
        if !left.is_empty() {
            wrong.push(format!("never put back: {left:?}"));
        }
        (reached, wrong)
    });
}

/// Another program saves a file at any one moment of an undo. Its words are never written over, the
/// write that holds the file is refused whole and the file named. The one gap a file system leaves
/// is the operation that moves the file itself, between its check and its rename.
#[test]
fn a_save_by_another_program_during_an_undo_is_kept() {
    const THEIRS: &str = "saved by another program\n";
    let (between, after) = after_writes();
    let before = before();
    let mut cases = 0;
    let mut last_instant = 0;
    for saved in [
        "capabilities/old.md",
        "capabilities/user.md",
        "changed.md",
        "created/new note.md",
        "twice.md",
    ] {
        for at in 0.. {
            let place = Place::new();
            let store = place.turn_of_two_writes();
            let target = place.vault.join(saved);
            let other_program = {
                let target = target.clone();
                Box::new(move || {
                    fs::create_dir_all(target.parent().unwrap()).unwrap();
                    fs::write(target, THEIRS).unwrap();
                })
            };
            let run = FaultRun::under(&place.root, at, Fault::Meanwhile(other_program));
            let outcome = place.undo(&store);
            let Some((operation, path)) = run.reached() else {
                break;
            };
            drop(run);
            cases += 1;
            let case = format!("{saved} saved at {at} ({operation:?} {})", path.display());
            let mut folder = place.folder();
            let held = folder.remove(saved);
            let in_the_gap =
                path.file_name() == target.file_name() && matches!(operation, Operation::Rename);
            if in_the_gap {
                last_instant += 1;
            } else {
                assert_eq!(held.as_deref(), Some(THEIRS), "{case}");
            }
            let states: Vec<Folder> = [&before, &between, &after]
                .into_iter()
                .map(|state| {
                    let mut state = state.clone();
                    state.remove(saved);
                    state
                })
                .collect();
            // A write that holds the file went back whole or stayed whole, and so did the other.
            assert!(
                states.contains(&folder) || folder == mixed(&states),
                "{case}: {folder:?}"
            );
            let outcome = outcome.unwrap_or_else(|error| panic!("{case}: {error}"));
            for refused in outcome.refused.iter().take(1) {
                assert!(
                    refused.files.iter().any(|file| file.path == saved),
                    "{case}: {refused:?}"
                );
            }
        }
    }
    assert!(cases > 100, "only {cases} cases ran");
    assert!(
        last_instant < cases / 10,
        "{last_instant} of {cases} in the gap"
    );
}

/// The first write back and the second still standing: what is left when only the second refuses.
fn mixed(states: &[Folder]) -> Folder {
    let [before, between, after] = states else {
        panic!("three states");
    };
    let mut folder = before.clone();
    for (path, text) in after {
        if between.get(path) != Some(text) {
            folder.insert(path.clone(), text.clone());
        }
    }
    for path in between.keys().filter(|path| !after.contains_key(*path)) {
        folder.remove(path);
    }
    folder
}

/// Quitting the app ends the open turn, so what the agent wrote since its last group closed is
/// still listed and undone after the next launch.
#[test]
fn a_quit_during_a_turn_keeps_the_undo_of_its_last_write() {
    let place = Place::new();
    let store = place.store();
    let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    place.first_write();
    store
        .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
        .unwrap();
    place.second_write();
    UndoStore::end_open_turns(&place.stores, EndsTurns::OfAPage).unwrap();

    let store = place.relaunched();
    assert_eq!(store.changes(CONVERSATION).unwrap().groups.len(), 2);
    let outcome = place.undo(&store).unwrap();
    assert!(outcome.refused.is_empty(), "{:?}", outcome.refused);
    assert_eq!(place.folder(), before());
}

/// The app ends without a quit during a turn. What was written after the last listed write is in no
/// group and is never called the agent's; the conversation is told, also when its next turn starts
/// before anyone looks, and a turn that ended, or left nothing unlisted, is not mentioned.
#[test]
fn a_crash_during_a_turn_names_the_files_no_write_lists() {
    let place = Place::new();
    let store = place.store();
    let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    place.first_write();
    store
        .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
        .unwrap();
    let told = |store: &UndoStore| store.changes(CONVERSATION).unwrap().cut_short;

    let store = place.relaunched();
    assert_eq!(told(&store), None, "every write was listed");

    let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    place.second_write();
    store
        .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
        .unwrap();
    place.put("twice.md", "four\n");
    place.put("changed.md", "written while the app was closed\n");

    let store = place.relaunched();
    let next = store.begin_turn("another", false).unwrap().turn_id;
    store
        .end_turn("another", &next, false, AgentWindow::Unknown)
        .unwrap();
    let cut_short = told(&store).unwrap();
    assert!(cut_short.changed.iter().eq(["changed.md", "twice.md"]));
    assert_eq!(store.changes("another").unwrap().cut_short, None);
    assert_eq!(told(&place.relaunched()), Some(cut_short));

    let store = place.relaunched();
    let ended = store.begin_turn("ended", false).unwrap().turn_id;
    store
        .end_turn("ended", &ended, false, AgentWindow::Unknown)
        .unwrap();
    place.put("left alone.md", "edited while the app was closed\n");
    assert_eq!(place.relaunched().changes("ended").unwrap().cut_short, None);
}

/// Telling of a turn a crash cut short is itself cut short: the next start still tells it, with the
/// same files. A turn begun after a telling that failed is never itself called cut short.
#[test]
fn telling_of_a_crash_cut_short_anywhere_is_told_in_the_end() {
    every_operation(|name, fault, at| {
        let place = Place::new();
        let store = place.store();
        store.begin_turn(CONVERSATION, false).unwrap();
        place.put("changed.md", "two\n");
        let store = place.relaunched();
        let run = FaultRun::under(&place.root, at, fault());
        let _ = store.changes(CONVERSATION);
        let reached = run.reached();
        drop(run);
        let store = if name == "dies" {
            place.relaunched()
        } else {
            store
        };
        let told = |store: &UndoStore| store.changes(CONVERSATION).unwrap().cut_short;
        let mut wrong = Vec::new();
        let named = told(&store).map(|turn| turn.changed);
        if named != Some(BTreeSet::from(["changed.md".to_string()])) {
            wrong.push(format!("told {named:?}"));
        }
        if told(&place.relaunched()).is_none() {
            wrong.push("forgotten by the next start".to_string());
        }
        (reached, wrong)
    });
    every_operation(|_, fault, at| {
        let place = Place::new();
        let store = place.store();
        store.begin_turn(CONVERSATION, false).unwrap();
        place.put("changed.md", "two\n");
        let store = place.relaunched();
        let run = FaultRun::under(&place.root, at, fault());
        let begun = store.begin_turn("live", false);
        let reached = run.reached();
        drop(run);
        let mut wrong = Vec::new();
        if begun.is_ok() {
            place.put("twice.md", "the live turn\n");
            if store.changes("live").unwrap().cut_short.is_some() {
                wrong.push("the live turn is called cut short".to_string());
            }
        }
        (reached, wrong)
    });
}

/// A deletion cut short anywhere leaves a store the next launch still knows and ends, or no copy.
#[test]
fn a_removed_store_whose_deletion_was_cut_short_is_ended_by_the_next_launch() {
    let mut cases = 0;
    for (name, fault) in FAULTS {
        for at in 0.. {
            let place = Place::new();
            let store = place.store();
            let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
            place.first_write();
            store
                .end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown)
                .unwrap();
            assert!(UndoStore::mark_taken_off(&place.stores, &place.vault).unwrap());
            let run = FaultRun::under(&place.root, at, fault());
            let _ = UndoStore::forget(&place.stores, &place.vault);
            let is_reached = run.reached().is_some();
            drop(run);
            if !is_reached {
                break;
            }
            cases += 1;
            place.relaunched();
            UndoStore::settle_marked(&place.stores, |_, _| MarkedStore::Delete).unwrap();
            let mut left = Folder::new();
            collect(&place.stores, &place.stores, &mut left);
            assert!(left.is_empty(), "{name} at {at}: left {:?}", left.keys());
        }
    }
    assert!(cases >= 9, "only {cases} cases ran");
}

/// The mark goes with the folder itself, after every copy.
#[test]
fn a_store_that_cannot_be_deleted_whole_still_says_whose_it_is() {
    for at in 0..2 {
        let place = Place::new();
        let store = place.store();
        let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
        place.first_write();
        store
            .end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        assert!(UndoStore::mark_taken_off(&place.stores, &place.vault).unwrap());
        let run = FaultRun::under(&place.root, at, Fault::Fails);
        UndoStore::forget(&place.stores, &place.vault).unwrap_err();
        let (operation, path) = run.reached().unwrap();
        assert_eq!(operation, Operation::Remove);
        let holds = path.parent().and_then(Path::parent).unwrap();
        assert!(
            confined_files::is_within(&place.stores, holds)
                && confined_files::is_within(holds, &place.stores),
            "the copies go before the folder that says whose they are: {path:?}"
        );
    }
}

/// The folder as the turn began is needed to say what changed. Without it no file is named.
#[test]
fn a_crash_whose_saved_scan_cannot_be_read_names_no_file() {
    let place = Place::new();
    let store = place.store();
    store.begin_turn(CONVERSATION, false).unwrap();
    place.put("changed.md", "two\n");
    let folder = fs::read_dir(&place.stores).unwrap().flatten().next();
    fs::write(folder.unwrap().path().join("vault-scan.json"), "{").unwrap();
    let cut_short = place.relaunched().changes(CONVERSATION).unwrap().cut_short;
    assert_eq!(cut_short, Some(CutShortTurn::default()));
}

/// A folder that cannot be read at the first look is told without names, and the notice goes once a
/// later look finds every write listed.
#[test]
fn a_crash_told_before_the_folder_could_be_read_is_settled_by_a_later_look() {
    let place = Place::new();
    let store = place.store();
    let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    place.put("changed.md", "two\n");
    store
        .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
        .unwrap();
    let store = place.relaunched();
    let told = || store.changes(CONVERSATION).unwrap().cut_short;

    let hidden = place.root.join("hidden");
    fs::rename(&place.vault, &hidden).unwrap();
    let unread = told();
    fs::rename(&hidden, &place.vault).unwrap();
    assert_eq!(unread, Some(CutShortTurn::default()));
    assert_eq!(told(), None);
    assert_eq!(store.changes(CONVERSATION).unwrap().groups.len(), 1);
}

/// Recording what a turn wrote is cut short, at the close of its first write and on through its end. No
/// note moves. While the app lives every write is still undone; after a death only whole writes are
/// listed, what is listed goes back whole, and exactly the files it does not list are named.
#[test]
fn recording_a_turn_cut_short_anywhere_lists_whole_writes_only() {
    let before = before();
    let (between, after) = after_writes();
    let never_listed = std::cell::Cell::new(0);
    every_operation(|name, fault, at| {
        let place = Place::new();
        let store = place.store();
        let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
        let mut wrong = Vec::new();
        let run = FaultRun::under(&place.root, at, fault());
        place.first_write();
        let _ = store.close_group(CONVERSATION, &turn, false, AgentWindow::Unknown);
        place.second_write();
        let _ = store.end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown);
        let reached = run.reached();
        drop(run);
        if place.folder() != after {
            wrong.push("recording changed a note".to_string());
        }
        let store = if name == "dies" {
            place.relaunched()
        } else {
            store
        };
        let changes = store.changes(CONVERSATION).unwrap();
        let last_listed = [&before, &between, &after];
        let unlisted = match last_listed.get(changes.groups.len()) {
            Some(state) if name == "dies" => differences(&after, state),
            _ => Vec::new(),
        };
        let named: Vec<String> = changes
            .cut_short
            .iter()
            .flat_map(|turn| turn.changed.iter().cloned())
            .collect();
        if named != unlisted || changes.cut_short.is_some() == unlisted.is_empty() {
            wrong.push(format!("named {named:?} for {unlisted:?}"));
        }
        if changes.groups.is_empty() && !changes.unrecorded {
            never_listed.set(never_listed.get() + 1);
            if name != "dies" {
                wrong.push("nothing listed and not said so".to_string());
            }
            return (reached, wrong);
        }
        // The next turn's snapshot, then an undo of everything the list holds.
        match place.undo(&store) {
            Err(error) => wrong.push(format!("undo failed: {error}")),
            Ok(outcome) => {
                let folder = place.folder();
                let whole = outcome.refused.is_empty() && folder == before;
                // A death between the two records: the second write is in no list, and the first is
                // held back because a file of it changed again.
                let held_back = outcome.restored.is_empty() && folder == after;
                if !(whole || (name == "dies" && held_back)) {
                    wrong.push(format!("left {:?}", differences(&folder, &before)));
                }
            }
        }
        (reached, wrong)
    });
    assert!(never_listed.get() > 0, "a death before the first record");
}

/// Sweeping copies no record names is cut short: every copy a record still names is found, in this
/// launch and the next.
#[test]
fn a_sweep_cut_short_anywhere_keeps_every_copy_a_record_names() {
    let before = before();
    every_operation(|name, fault, at| {
        let place = Place::new();
        // A conversation past its days, whose copies the sweep drops.
        let old = place.store();
        let turn = old.begin_turn("forgotten", false).unwrap().turn_id;
        place.put("left alone.md", "passing words\n");
        old.end_turn("forgotten", &turn, false, AgentWindow::Unknown)
            .unwrap();
        place.put("left alone.md", "the person's own\n");
        let store = place.store().with_retention(-1, u64::MAX);
        let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
        place.first_write();
        store
            .close_group(CONVERSATION, &turn, false, AgentWindow::Unknown)
            .unwrap();
        place.second_write();
        let mut wrong = Vec::new();
        let run = FaultRun::under(&place.root, at, fault());
        let ended = store.end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown);
        let reached = run.reached();
        drop(run);
        let store = if name == "dies" {
            place.relaunched()
        } else {
            store
        };
        let listed = store.changes(CONVERSATION).unwrap();
        let recorded = listed.groups.len() == 2 || listed.unrecorded;
        match place.undo(&store) {
            Err(error) => wrong.push(format!("undo failed after {ended:?}: {error}")),
            Ok(outcome) if recorded => {
                if !outcome.refused.is_empty() || place.folder() != before {
                    wrong.push(format!("left {:?}", differences(&place.folder(), &before)));
                }
            }
            Ok(_) => {}
        }
        (reached, wrong)
    });
}

/// The store lost a copy whose file has not changed since: the snapshot of the next turn keeps it
/// again, or that turn would have no undo for the file although it was told it has.
#[test]
fn a_copy_the_store_lost_is_kept_again_by_the_next_snapshot() {
    let place = Place::new();
    let store = place.store();
    // Read once after its time has settled, so the next scan trusts the stamp and reads nothing.
    let long_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
    for (path, _) in BEFORE {
        let file = fs::File::options()
            .write(true)
            .open(place.vault.join(path))
            .unwrap();
        file.set_modified(long_ago).unwrap();
    }
    let first = store.begin_turn("first", false).unwrap();
    store
        .end_turn("first", &first.turn_id, false, AgentWindow::Unknown)
        .unwrap();
    let index = place
        .stores
        .join(vault_index::vault_key(&place.vault))
        .join("content/index.txt");
    let text = fs::read_to_string(&index).unwrap();
    let lost = crate::content_store::content_hash(b"the person's first words\n");
    let kept: String = text
        .split_inclusive('\n')
        .filter(|line| !line.starts_with(&lost))
        .collect();
    assert_ne!(kept, text);
    fs::write(&index, kept).unwrap();

    let store = place.relaunched();
    let turn = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    place.first_write();
    store
        .end_turn(CONVERSATION, &turn, false, AgentWindow::Unknown)
        .unwrap();
    place.undo(&store).unwrap();
    assert_eq!(place.folder(), before());
}

/// A sweep that could not delete every older pack still finds the copies it moved.
#[test]
fn a_sweep_that_leaves_an_older_pack_finds_what_it_moved() {
    use crate::content_store::{ContentStore, content_hash};
    let dir = tempfile::tempdir().unwrap();
    let root = fs::canonicalize(dir.path()).unwrap();
    let copies: Vec<(String, &[u8])> = [&b"one\n"[..], b"two\n", b"dropped\n"]
        .into_iter()
        .map(|bytes| (content_hash(bytes), bytes))
        .collect();
    for (pack, (hash, bytes)) in copies.iter().enumerate() {
        fs::write(root.join(format!("{pack:08}.pack")), b"").unwrap();
        ContentStore::open(root.clone()).put(hash, bytes).unwrap();
    }
    let keep: std::collections::HashSet<&str> = copies
        .iter()
        .take(2)
        .map(|(hash, _)| hash.as_str())
        .collect();
    for at in 0.. {
        let place = tempfile::tempdir().unwrap();
        let place = fs::canonicalize(place.path()).unwrap();
        for entry in fs::read_dir(&root).unwrap().flatten() {
            fs::copy(entry.path(), place.join(entry.file_name())).unwrap();
        }
        let store = ContentStore::open(place.clone());
        let run = FaultRun::under(&place, at, Fault::Fails);
        let swept = store.sweep(&keep);
        let reached = run.reached();
        drop(run);
        for (hash, bytes) in copies.iter().take(2) {
            let held = store.get(hash);
            assert_eq!(
                held.ok().as_deref(),
                Some(*bytes),
                "failed at {at} ({reached:?}), {swept:?}"
            );
        }
        if reached.is_none() {
            break;
        }
    }
}

/// Two presses at once put each write back once, and neither is told a file was edited.
#[test]
fn undo_pressed_twice_puts_each_write_back_once() {
    let place = Place::new();
    let store = place.turn_of_two_writes();
    let outcomes: Vec<UndoOutcome> = std::thread::scope(|scope| {
        let presses: Vec<_> = (0..2)
            .map(|_| scope.spawn(|| place.undo(&store).unwrap()))
            .collect();
        presses
            .into_iter()
            .map(|press| press.join().unwrap())
            .collect()
    });
    assert_eq!(place.folder(), before());
    let restored: usize = outcomes.iter().map(|outcome| outcome.restored.len()).sum();
    assert_eq!(restored, 2);
    assert!(outcomes.iter().all(|outcome| outcome.refused.is_empty()));
}

/// While the next turn is open an undo moves nothing; once it has ended, both turns go back.
#[test]
fn undo_waits_for_the_next_turn_to_end() {
    let place = Place::new();
    let store = place.turn_of_two_writes();
    let (_, after) = after_writes();
    let next = store.begin_turn(CONVERSATION, false).unwrap().turn_id;
    assert!(matches!(place.undo(&store), Err(UndoError::TurnRunning)));
    assert_eq!(place.folder(), after);
    place.put("twice.md", "four\n");
    assert!(matches!(place.undo(&store), Err(UndoError::TurnRunning)));
    store
        .end_turn(CONVERSATION, &next, false, AgentWindow::Unknown)
        .unwrap();
    let outcome = place.undo(&store).unwrap();
    assert!(outcome.refused.is_empty(), "{:?}", outcome.refused);
    assert_eq!(place.folder(), before());
}
