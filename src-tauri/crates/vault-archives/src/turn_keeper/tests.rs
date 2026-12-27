use std::fs;
use std::path::PathBuf;
use std::sync::{PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};
use std::time::SystemTime;

use agent_undo::WhyCannotTell;
use granted_vault::{EnforcedScope, initialize_undo_store, store_of};

use super::*;

/// The first test names it for all of them, so it stands in the folder of none.
pub(super) fn stores() -> PathBuf {
    std::env::temp_dir().join(format!("atlas-turn-keeper-undo-{}", std::process::id()))
}

/// A quit and a page that loads again end turns of every folder that this process knows.
static TURNS_OF_ALL: RwLock<()> = RwLock::new(());

enum Turns {
    OfThisFolder {
        _others_may: RwLockReadGuard<'static, ()>,
    },
    OfAll {
        _nobody_else: RwLockWriteGuard<'static, ()>,
    },
}

pub(super) struct Folder {
    _turns: Turns,
    _outside: tempfile::TempDir,
    root: PathBuf,
    _scope: EnforcedScope,
}

impl Folder {
    pub(super) fn new() -> Self {
        let held = TURNS_OF_ALL.read().unwrap_or_else(PoisonError::into_inner);
        Self::holding(Turns::OfThisFolder { _others_may: held })
    }

    fn whose_test_ends_the_turns_of_all() -> Self {
        let held = TURNS_OF_ALL.write().unwrap_or_else(PoisonError::into_inner);
        Self::holding(Turns::OfAll { _nobody_else: held })
    }

    fn holding(turns: Turns) -> Self {
        let outside = tempfile::tempdir().expect("a temporary folder");
        let base = confined_files::verbatim::canonicalize(outside.path()).unwrap();
        let root = base.join("vault");
        fs::create_dir(&root).unwrap();
        initialize_undo_store(stores());
        let scope = EnforcedScope::granting(std::slice::from_ref(&root));
        Self {
            _turns: turns,
            _outside: outside,
            root,
            _scope: scope,
        }
    }

    pub(super) fn keeper(&self, conversation: &str) -> TurnKeeper {
        let root = self.root.to_str().unwrap().to_owned();
        TurnKeeper::new(root, conversation.to_owned(), |path| {
            path.ends_with("auth.json")
        })
    }

    pub(super) fn write(&self, name: &str, text: &str) {
        fs::write(self.root.join(name), text).unwrap();
    }

    pub(super) fn remove(&self, name: &str) {
        fs::remove_file(self.root.join(name)).unwrap();
    }

    /// The files of each group of the conversation, in their order.
    fn groups(&self, conversation: &str) -> Vec<Vec<String>> {
        let (store, _) = store_of(self.root.to_str().unwrap()).unwrap();
        let changes = store.changes(conversation).unwrap();
        changes
            .groups
            .into_iter()
            .map(|group| group.files.into_iter().map(|file| file.path).collect())
            .collect()
    }
}

impl Folder {
    pub(super) fn root(&self) -> &std::path::Path {
        &self.root
    }

    pub(super) fn exists(&self, name: &str) -> bool {
        self.root.join(name).exists()
    }

    pub(super) fn read(&self, name: &str) -> String {
        fs::read_to_string(self.root.join(name)).unwrap()
    }

    fn left_alone(&self, conversation: &str) -> Vec<String> {
        let (store, _) = store_of(self.root.to_str().unwrap()).unwrap();
        let changes = store.changes(conversation).unwrap();
        let others = changes.changed_by_others.into_iter();
        others.flat_map(|one| one.files).collect()
    }

    pub(super) fn changes(&self, conversation: &str) -> agent_undo::ConversationChanges {
        let (store, _) = store_of(self.root.to_str().unwrap()).unwrap();
        store.changes(conversation).unwrap()
    }

    /// The files of which nobody can tell who changed them, by name.
    fn doubts(&self, conversation: &str) -> Vec<String> {
        let doubts = self.changes(conversation).cannot_tell.into_iter();
        let mut files: Vec<String> = doubts.map(|doubt| doubt.file.path).collect();
        files.sort();
        files
    }

    pub(super) fn undoes(&self, conversation: &str, id: Option<String>) -> agent_undo::UndoOutcome {
        let root = self.root.to_str().unwrap().to_owned();
        let undo = crate::undo_commands::agent_undo_undo(root, conversation.into(), id, vec![]);
        tauri::async_runtime::block_on(undo).unwrap()
    }

    fn undoes_all(&self, conversation: &str) {
        let undone = self.undoes(conversation, None);
        assert!(undone.refused.is_empty());
    }
}

pub(super) fn begins(keeper: &mut TurnKeeper) -> String {
    keeper.begin(&[], LeftRunning::Nothing).unwrap()
}

fn of_a_finished_call(written: impl IntoIterator<Item = Receipt>) -> Receipts {
    Receipts {
        written: written.into_iter().collect(),
        finished_calls: 1,
    }
}

pub(super) fn receipt(path: &str, before: Option<&str>, after: Option<&str>) -> Receipt {
    let hash = |text: &str| confined_files::sha256_hex(text.as_bytes());
    Receipt {
        path: path.into(),
        before: before.map(hash),
        after: after.map(hash),
    }
}

pub(super) fn given(path: &str) -> CallMay {
    CallMay::ChangeFiles {
        paths: vec![path.into()],
    }
}

/// A command, or whatever else says nothing of the files it changes.
pub(super) fn runs(keeper: &mut TurnKeeper, call: &str, changes: impl FnOnce()) {
    keeper.before_a_write(call, CallMay::RunACommand);
    changes();
    keeper.ended(call, None, Receipts::default());
}

/// A file tool that says which text it wrote over.
pub(super) fn writes(folder: &Folder, keeper: &mut TurnKeeper, path: &str, after: &str) {
    let may = CallMay::ChangeFiles {
        paths: vec![path.into()],
    };
    keeper.before_a_write(path, may);
    let before = fs::read_to_string(folder.root.join(path)).ok();
    folder.write(path, after);
    said_to_have_written(keeper, path, before.as_deref(), after);
}

pub(super) fn said_to_have_written(
    keeper: &mut TurnKeeper,
    path: &str,
    before: Option<&str>,
    after: &str,
) {
    let rewrote = Rewrote {
        path,
        before: before.map(str::as_bytes),
        before_is: BeforeIs::AsItStood,
        after: Some(after.as_bytes()),
    };
    keeper.ended(path, Some(&rewrote), Receipts::default());
}

impl Folder {
    fn whys(&self, conversation: &str) -> Vec<(String, WhyCannotTell)> {
        let doubts = self.changes(conversation).cannot_tell.into_iter();
        let mut whys: Vec<_> = doubts
            .map(|doubt| (doubt.file.path, doubt.why.unwrap()))
            .collect();
        whys.sort_by(|one, another| one.0.cmp(&another.0));
        whys
    }
}

#[test]
fn the_one_press_takes_back_what_a_tool_says_it_wrote_and_nothing_else() {
    let folder = Folder::new();
    for name in ["note.md", "gone.md", "thrown-away.md"] {
        folder.write(name, "as it was");
    }
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    folder.write("before.md", "saved elsewhere");
    folder.remove("thrown-away.md");
    writes(&folder, &mut keeper, "note.md", "the agent's");
    writes(&folder, &mut keeper, "new.md", "the agent's");
    writes(&folder, &mut keeper, "note.md", "the agent's again");
    runs(&mut keeper, "command", || {
        folder.write("by-command.md", "by the command or by the person");
        folder.remove("gone.md");
    });
    folder.write("after.md", "saved elsewhere, or by what the command left");
    keeper.end();
    assert_eq!(folder.groups("one"), [["note.md"], ["new.md"], ["note.md"]]);
    assert_eq!(folder.left_alone("one"), ["before.md", "thrown-away.md"]);
    let why = WhyCannotTell::SinceACommand;
    let doubts = ["after.md", "by-command.md", "gone.md"].map(|name| (name.to_owned(), why));
    assert_eq!(folder.whys("one"), doubts);
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "as it was");
    assert!(!folder.root.join("new.md").exists());
    for name in ["before.md", "by-command.md", "after.md"] {
        assert!(folder.root.join(name).exists(), "{name}");
    }
}

#[test]
fn what_the_person_saved_under_a_write_is_what_the_press_goes_back_to() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write(
        "a",
        CallMay::ChangeFiles {
            paths: vec!["note.md".into()],
        },
    );
    // The judge of another hook thinks for a while, and nobody tells of it.
    folder.write("note.md", "the person's");
    folder.write("note.md", "the agent's");
    let rewrote = Rewrote {
        path: "note.md",
        before: Some(b"the person's"),
        before_is: BeforeIs::AsItStood,
        after: Some(b"the agent's"),
    };
    keeper.ended("a", Some(&rewrote), Receipts::default());
    keeper.end();
    assert_eq!(folder.left_alone("one"), ["note.md"]);
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "the person's");
}

#[test]
fn a_write_proves_nothing_of_a_later_change_to_the_same_text() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "note.md", "the agent's");
    folder.write("note.md", "as it was");
    writes(&folder, &mut keeper, "another.md", "the agent's");
    folder.write("note.md", "the agent's");
    keeper.end();
    assert_eq!(folder.groups("one"), [["note.md"], ["another.md"]]);
}

#[test]
fn a_file_is_asked_about_where_no_tool_says_what_stands_there() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    let of = |path: &str| CallMay::ChangeFiles {
        paths: vec![path.into()],
    };
    keeper.before_a_write("formatted", of("formatted.md"));
    folder.write("formatted.md", "the agent's, formatted");
    let rewrote = Rewrote {
        path: "formatted.md",
        before: None,
        before_is: BeforeIs::AsItStood,
        after: Some(b"the agent's"),
    };
    keeper.ended("formatted", Some(&rewrote), Receipts::default());
    keeper.before_a_write("silent", of("silent.md"));
    folder.write("silent.md", "written");
    keeper.ended("silent", None, Receipts::default());
    keeper.before_a_write("other", CallMay::ChangeUntold);
    folder.write("other.md", "written");
    keeper.ended("other", None, Receipts::default());
    keeper.end();
    assert!(folder.groups("one").is_empty() && folder.left_alone("one").is_empty());
    let whys = [
        ("formatted.md", WhyCannotTell::OverTheAgents),
        ("other.md", WhyCannotTell::ToolWithoutProof),
        ("silent.md", WhyCannotTell::ToolWithoutProof),
    ];
    let whys = whys.map(|(name, why)| (name.to_owned(), why));
    assert_eq!(folder.whys("one"), whys);
}

#[test]
fn a_receipt_proves_what_its_tool_wrote_and_nothing_that_was_saved_beside_it() {
    let folder = Folder::new();
    folder.write("old.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("map", CallMay::ChangeWithReceipts);
    folder.write("old.md", "by the map");
    folder.write("theirs.md", "saved elsewhere");
    let hash = |text: &str| Some(confined_files::sha256_hex(text.as_bytes()));
    // The look of another call came between the write and its receipt.
    runs(&mut keeper, "another", || {});
    assert_eq!(folder.doubts("one"), ["old.md", "theirs.md"]);
    assert!(folder.groups("one").is_empty());
    let receipt = Receipt {
        path: "old.md".into(),
        before: hash("as it was"),
        after: hash("by the map"),
    };
    keeper.ended("map", None, of_a_finished_call([receipt]));
    keeper.end();
    assert_eq!(folder.groups("one"), [["old.md"]]);
    assert_eq!(folder.doubts("one"), ["theirs.md"]);
    folder.undoes_all("one");
    assert_eq!(folder.read("old.md"), "as it was");
}

#[test]
fn a_receipt_over_a_text_that_no_look_found_gives_nothing_back_by_itself() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("map", CallMay::ChangeWithReceipts);
    folder.write("note.md", "by the map, over the person's");
    let hash = |text: &str| Some(confined_files::sha256_hex(text.as_bytes()));
    let receipt = Receipt {
        path: "note.md".into(),
        before: hash("the person's, seen by nobody"),
        after: hash("by the map, over the person's"),
    };
    keeper.ended("map", None, of_a_finished_call([receipt]));
    keeper.end();
    assert!(folder.groups("one").is_empty());
    assert_eq!(folder.doubts("one"), ["note.md"]);
}

/// Each of these lost words where the time of the disk decided whose a change was.
#[test]
fn no_time_of_a_disk_makes_a_change_the_agent_s() {
    let folder = Folder::new();
    folder.write("coarse.md", "as it was");
    let elsewhere = folder.root.with_file_name("moved in");
    fs::create_dir(&elsewhere).unwrap();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    let set = |name: &str, time: SystemTime| {
        let file = fs::File::options().write(true).open(folder.root.join(name));
        file.unwrap().set_modified(time).unwrap();
    };
    keeper.before_a_write("command", CallMay::RunACommand);
    let during = SystemTime::now();
    // A folder that somebody moves in after the end, with files of a time within the call.
    fs::write(elsewhere.join("a.md"), "the person's").unwrap();
    folder.write("coarse.md", "the person's");
    set("coarse.md", during);
    fs::rename(&elsewhere, folder.root.join("moved")).unwrap();
    keeper.ended("command", None, Receipts::default());
    // A disk that keeps whole seconds says the second in which the call ran.
    folder.write("later.md", "the person's");
    set("later.md", during);
    keeper.end();
    assert!(folder.groups("one").is_empty());
    assert_eq!(
        folder.doubts("one"),
        ["coarse.md", "later.md", "moved/a.md"]
    );
}

#[test]
fn a_turn_says_so_where_a_part_of_it_was_not_heard() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.ended_unheard();
    folder.write("either.md", "written or saved");
    keeper.end();
    let either = ("either.md".to_owned(), WhyCannotTell::NotHeard);
    assert_eq!(folder.whys("one"), [either]);
}

#[test]
fn a_call_that_was_refused_leaves_no_doubt_about_anything() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("refused", CallMay::RunACommand);
    folder.write("theirs.md", "saved elsewhere");
    keeper.never_ran("refused");
    keeper.end();
    assert_eq!(folder.left_alone("one"), ["theirs.md"]);
    assert!(folder.doubts("one").is_empty());
}

#[test]
fn a_call_that_goes_on_into_the_next_turn_is_known_there() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("a helper's", CallMay::RunACommand);
    folder.write("before.md", "written");
    keeper
        .begin(&["a helper's".to_owned()], LeftRunning::Nothing)
        .unwrap();
    assert_eq!(folder.doubts("one"), ["before.md"]);
    folder.write("after.md", "written");
    keeper.ended("a helper's", None, Receipts::default());
    keeper.begin(&[], LeftRunning::Perhaps).unwrap();
    folder.write("left-running.md", "written");
    begins(&mut keeper);
    folder.write("theirs.md", "saved elsewhere");
    keeper.end();
    let doubts = ["after.md", "before.md", "left-running.md"];
    assert_eq!(folder.doubts("one"), doubts);
    assert_eq!(folder.left_alone("one"), ["theirs.md"]);
}

#[test]
fn a_folder_that_is_left_with_a_call_open_leaves_a_doubt() {
    let folder = Folder::whose_test_ends_the_turns_of_all();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    let of = CallMay::ChangeFiles {
        paths: vec!["a.md".into()],
    };
    keeper.before_a_write("never told of again", of);
    folder.write("either.md", "saved elsewhere, or by a call nobody told of");
    crate::undo_commands::end_open_turns(agent_undo::EndsTurns::Every);
    assert!(folder.groups("one").is_empty());
    assert_eq!(folder.doubts("one"), ["either.md"]);
}

#[test]
fn a_folder_is_kept_for_one_conversation_at_a_time() {
    let folder = Folder::new();
    let (mut one, mut two) = (folder.keeper("one"), folder.keeper("two"));
    begins(&mut one);
    let refused = two.begin(&[], LeftRunning::Nothing).unwrap_err();
    assert_eq!(refused, OPEN_ELSEWHERE);
    drop(one);
    begins(&mut two);
}

#[test]
fn a_doubt_is_given_back_by_its_own_press_and_by_no_other() {
    let folder = Folder::new();
    folder.write("either.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    runs(&mut keeper, "command", || {
        folder.write("either.md", "by the agent or by the person");
    });
    keeper.end();
    folder.undoes_all("one");
    assert_eq!(folder.read("either.md"), "by the agent or by the person");
    let doubt = folder.changes("one").cannot_tell.remove(0);
    let text = |text: &str| agent_undo::ShownText::Text { text: text.into() };
    assert_eq!(doubt.before, text("as it was"));
    assert_eq!(doubt.after, text("by the agent or by the person"));
    // The person saw another text than the one that stands now.
    folder.write("either.md", "changed since");
    let refused = folder.undoes("one", Some(doubt.id.clone()));
    assert_eq!(refused.refused.len(), 1);
    assert_eq!(folder.read("either.md"), "changed since");
    let [now] = &refused.changes.cannot_tell[..] else {
        panic!("one change is told as one");
    };
    assert_ne!(now.id, doubt.id);
    assert_eq!(now.after, text("changed since"));
    let given_back = folder.undoes("one", Some(now.id.clone()));
    assert_eq!(given_back.restored, std::slice::from_ref(&now.id));
    assert_eq!(folder.read("either.md"), "as it was");
}

#[test]
fn a_formatter_that_writes_over_the_agent_s_file_is_asked_about_and_undo_goes_on_behind_it() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "note.md", "the agent's");
    folder.write("note.md", "the agent's, formatted");
    keeper.end();
    assert!(folder.left_alone("one").is_empty());
    assert_eq!(folder.undoes("one", None).refused.len(), 1);
    let doubts = folder.changes("one").cannot_tell;
    assert_eq!(doubts.len(), 1, "it is told once");
    folder.undoes("one", Some(doubts[0].id.clone()));
    assert_eq!(folder.read("note.md"), "the agent's");
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "as it was");
}

#[test]
fn a_file_that_was_edited_after_the_turn_is_asked_about_once_it_stands_in_the_way() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "note.md", "the agent's");
    keeper.end();
    folder.write("note.md", "edited since");
    let refused = folder.undoes("one", None);
    assert_eq!(refused.refused.len(), 1);
    assert_eq!(folder.read("note.md"), "edited since");
    let doubt = &refused.changes.cannot_tell[0];
    folder.undoes("one", Some(doubt.id.clone()));
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "as it was");
}

#[test]
fn a_turn_that_ends_as_its_thread_faults_is_recorded_and_locks_nobody_out() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("a", CallMay::RunACommand);
    folder.write("half.md", "written");
    let faults = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        let _ends_with_this = keeper;
        panic!("planted");
    }));
    assert!(faults.is_err());
    assert_eq!(folder.doubts("one"), ["half.md"]);
}

#[test]
fn what_the_person_saves_in_atlas_while_a_tool_writes_is_never_given_back() {
    let folder = Folder::new();
    folder.write("shared.md", "before");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write(
        "a",
        CallMay::ChangeFiles {
            paths: vec!["shared.md".into()],
        },
    );
    let (store, _) = store_of(folder.root.to_str().unwrap()).unwrap();
    let saves = |name: &str| {
        let saved = store.person_write(name, || fs::write(folder.root.join(name), "the person's"));
        saved.unwrap();
    };
    saves("theirs.md");
    saves("shared.md");
    folder.write("shared.md", "the person's, and the agent's");
    let rewrote = Rewrote {
        path: "shared.md",
        before: Some(b"the person's"),
        before_is: BeforeIs::AsItStood,
        after: Some(b"the person's, and the agent's"),
    };
    keeper.ended("a", Some(&rewrote), Receipts::default());
    keeper.end();
    assert_eq!(folder.groups("one"), [["shared.md"]]);
    folder.undoes_all("one");
    assert_eq!(folder.read("theirs.md"), "the person's");
    assert_eq!(folder.read("shared.md"), "the person's");
}

#[test]
fn a_text_that_the_agent_writes_back_is_still_the_person_s() {
    let folder = Folder::new();
    folder.write("note.md", "as it was");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    runs(&mut keeper, "command", || {});
    folder.write("note.md", "the person's");
    writes(&folder, &mut keeper, "note.md", "the agent's");
    writes(&folder, &mut keeper, "note.md", "the person's");
    keeper.end();
    assert_eq!(folder.doubts("one"), ["note.md"]);
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "the person's");
}

#[test]
fn two_calls_at_once_on_one_file_are_given_back_whole_whichever_ends_first() {
    for first in ["h1", "h2"] {
        let folder = Folder::new();
        folder.write("note.md", "1");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        for call in ["h1", "h2"] {
            keeper.before_a_write(call, given("note.md"));
        }
        folder.write("note.md", "2");
        folder.write("note.md", "3");
        let mut ends = [("h1", "1", "2"), ("h2", "2", "3")];
        ends.sort_by_key(|(call, ..)| *call != first);
        for (call, before, after) in ends {
            let rewrote = Rewrote {
                path: "note.md",
                before: Some(before.as_bytes()),
                before_is: BeforeIs::AsItStood,
                after: Some(after.as_bytes()),
            };
            keeper.ended(call, Some(&rewrote), Receipts::default());
        }
        keeper.end();
        assert!(folder.doubts("one").is_empty() && folder.left_alone("one").is_empty());
        folder.undoes_all("one");
        assert_eq!(folder.read("note.md"), "1", "{first} ends first");
    }
}

#[test]
fn a_call_of_the_map_that_its_server_did_not_finish_stays_in_doubt() {
    for (finished_calls, doubts, others) in [
        (0, &["note.md", "theirs.md"][..], &[][..]),
        (1, &[], &["note.md", "theirs.md"]),
    ] {
        let folder = Folder::new();
        folder.write("note.md", "1");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        keeper.before_a_write("map", CallMay::ChangeWithReceipts);
        folder.write("note.md", "2");
        let receipts = Receipts {
            finished_calls,
            ..Receipts::default()
        };
        keeper.ended("map", None, receipts);
        folder.write("theirs.md", "saved elsewhere");
        keeper.end();
        assert_eq!(folder.doubts("one"), doubts);
        assert_eq!(folder.left_alone("one"), others);
    }
}

#[test]
fn a_receipt_that_comes_as_the_turn_ends_proves_as_much() {
    let folder = Folder::new();
    folder.write("note.md", "1");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("map", CallMay::ChangeWithReceipts);
    folder.write("note.md", "2");
    keeper.has_receipts(of_a_finished_call([receipt(
        "note.md",
        Some("1"),
        Some("2"),
    )]));
    keeper.end();
    assert_eq!(folder.groups("one"), [["note.md"]]);
}

#[test]
fn a_page_that_loads_again_ends_no_turn_of_an_agent_that_runs_on() {
    let folder = Folder::whose_test_ends_the_turns_of_all();
    folder.write("note.md", "1");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    crate::undo_commands::end_the_turns_of_the_page();
    writes(&folder, &mut keeper, "note.md", "2");
    keeper.end();
    assert_eq!(folder.groups("one"), [["note.md"]]);
}

#[test]
fn a_person_s_text_is_listed_where_a_tool_wrote_the_text_of_before_over_it() {
    let folder = Folder::new();
    folder.write("note.md", "1");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("a", given("note.md"));
    folder.write("note.md", "the person's");
    folder.write("note.md", "1");
    let rewrote = Rewrote {
        path: "note.md",
        before: Some(b"the person's"),
        before_is: BeforeIs::AsItStood,
        after: Some(b"1"),
    };
    keeper.ended("a", Some(&rewrote), Receipts::default());
    keeper.end();
    assert_eq!(folder.left_alone("one"), ["note.md"]);
    folder.undoes_all("one");
    assert_eq!(folder.read("note.md"), "the person's");
}

#[test]
fn what_a_helper_wrote_before_the_turn_is_nobody_s_change_in_it() {
    let folder = Folder::new();
    folder.write("note.md", "1");
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    keeper.before_a_write("helper", given("note.md"));
    folder.write("note.md", "2");
    let goes_on = ["helper".to_owned()];
    keeper.begin(&goes_on, LeftRunning::Nothing).unwrap();
    let rewrote = Rewrote {
        path: "note.md",
        before: Some(b"1"),
        before_is: BeforeIs::AsItStood,
        after: Some(b"2"),
    };
    keeper.ended("helper", Some(&rewrote), Receipts::default());
    keeper.end();
    assert!(folder.groups("one").is_empty() && folder.left_alone("one").is_empty());
    assert_eq!(folder.doubts("one"), ["note.md"]);
}

#[test]
fn words_that_a_command_took_away_again_are_listed_whatever_the_doubt_about_them_was() {
    for (may, why) in [
        (CallMay::RunACommand, WhyCannotTell::SinceACommand),
        (CallMay::ChangeUntold, WhyCannotTell::ToolWithoutProof),
    ] {
        let folder = Folder::new();
        folder.write("note.md", "1");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        keeper.before_a_write("first", may.clone());
        keeper.ended("first", None, Receipts::default());
        folder.write("note.md", "the person's");
        keeper.before_a_write("second", may);
        folder.write("scratch.md", "of the command");
        assert_eq!(folder.whys("one"), [("note.md".to_owned(), why)]);
        folder.write("note.md", "1");
        keeper.ended("second", None, Receipts::default());
        runs(&mut keeper, "third", || folder.remove("scratch.md"));
        keeper.end();
        assert_eq!(folder.doubts("one"), ["note.md"], "{why:?}");
    }
}

#[test]
fn words_that_a_look_found_under_an_open_call_are_listed_once_they_are_gone() {
    for agent_writes_after_it in [false, true] {
        let folder = Folder::new();
        folder.write("note.md", "1");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        keeper.before_a_write("open", given("note.md"));
        folder.write("note.md", "the person's");
        runs(&mut keeper, "command", || folder.write("note.md", "1"));
        if agent_writes_after_it {
            writes(&folder, &mut keeper, "note.md", "2");
        }
        keeper.ended("open", None, Receipts::default());
        keeper.end();
        assert_eq!(folder.left_alone("one"), ["note.md"]);
        assert!(folder.doubts("one").is_empty());
        assert_eq!(!folder.groups("one").is_empty(), agent_writes_after_it);
    }
}

#[test]
fn a_person_s_text_between_two_calls_that_left_the_same_is_listed_whichever_ends_first() {
    for first in ["h1", "h2"] {
        let folder = Folder::new();
        folder.write("note.md", "1");
        let mut keeper = folder.keeper("one");
        begins(&mut keeper);
        for call in ["h1", "h2"] {
            keeper.before_a_write(call, given("note.md"));
        }
        for text in ["2", "the person's", "2"] {
            folder.write("note.md", text);
        }
        let mut ends = [("h1", "1"), ("h2", "the person's")];
        ends.sort_by_key(|(call, _)| *call != first);
        for (call, before) in ends {
            let rewrote = Rewrote {
                path: "note.md",
                before: Some(before.as_bytes()),
                before_is: BeforeIs::AsItStood,
                after: Some(b"2"),
            };
            keeper.ended(call, Some(&rewrote), Receipts::default());
        }
        keeper.end();
        let is_named = !folder.left_alone("one").is_empty() || !folder.doubts("one").is_empty();
        assert!(is_named, "{first} ends first");
    }
}

#[test]
fn no_copy_is_made_of_a_file_that_no_undo_reaches() {
    let folder = Folder::new();
    fs::create_dir(folder.root.join(".claude")).unwrap();
    let mut keeper = folder.keeper("one");
    begins(&mut keeper);
    writes(&folder, &mut keeper, "note.md", "the agent's");
    for name in [".env", ".mcp.json", ".claude/settings.local.json"] {
        folder.write(name, "planted-before");
        writes(&folder, &mut keeper, name, "planted-after");
    }
    keeper.end();
    assert_eq!(folder.groups("one"), [["note.md"]]);
    let kept = files_below(&stores());
    assert!(kept.iter().any(|text| holds(text, "the agent's")));
    assert!(!kept.iter().any(|text| holds(text, "planted")));
}

/// Those of the other tests come and go meanwhile.
pub(super) fn files_below(folder: &std::path::Path) -> Vec<Vec<u8>> {
    let entries = fs::read_dir(folder).into_iter().flatten().flatten();
    let below = |entry: fs::DirEntry| match entry.path() {
        path if path.is_dir() => files_below(&path),
        path => fs::read(path).into_iter().collect(),
    };
    entries.flat_map(below).collect()
}

pub(super) fn holds(text: &[u8], words: &str) -> bool {
    text.windows(words.len())
        .any(|part| part == words.as_bytes())
}
