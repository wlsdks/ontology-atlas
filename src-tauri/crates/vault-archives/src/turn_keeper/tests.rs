use std::fs;
use std::path::PathBuf;

use granted_vault::{EnforcedScope, initialize_undo_store, store_of};

use super::*;

struct Folder {
    _outside: tempfile::TempDir,
    root: PathBuf,
    _scope: EnforcedScope,
}

impl Folder {
    fn new() -> Self {
        let outside = tempfile::tempdir().expect("a temporary folder");
        let base = confined_files::verbatim::canonicalize(outside.path()).unwrap();
        let root = base.join("vault");
        fs::create_dir(&root).unwrap();
        initialize_undo_store(base.join("stores"));
        let scope = EnforcedScope::granting(std::slice::from_ref(&root));
        Self {
            _outside: outside,
            root,
            _scope: scope,
        }
    }

    fn keeper(&self, conversation: &str) -> TurnKeeper {
        let root = self.root.to_str().unwrap().to_owned();
        TurnKeeper::new(root, conversation.to_owned())
    }

    fn write(&self, name: &str, text: &str) {
        apart();
        fs::write(self.root.join(name), text).unwrap();
        apart();
    }

    fn remove(&self, name: &str) {
        apart();
        fs::remove_file(self.root.join(name)).unwrap();
        apart();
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
    fn read(&self, name: &str) -> String {
        fs::read_to_string(self.root.join(name)).unwrap()
    }

    fn left_alone(&self, conversation: &str) -> Vec<String> {
        let (store, _) = store_of(self.root.to_str().unwrap()).unwrap();
        let changes = store.changes(conversation).unwrap();
        let others = changes.changed_by_others.into_iter();
        others.flat_map(|one| one.files).collect()
    }

    fn changes(&self, conversation: &str) -> agent_undo::ConversationChanges {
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

    fn undoes(&self, conversation: &str, id: Option<String>) -> agent_undo::UndoOutcome {
        let root = self.root.to_str().unwrap().to_owned();
        let undo = crate::undo_commands::agent_undo_undo(root, conversation.into(), id, vec![]);
        tauri::async_runtime::block_on(undo).unwrap()
    }

    fn undoes_all(&self, conversation: &str) {
        let undone = self.undoes(conversation, None);
        assert!(undone.refused.is_empty());
    }
}

/// What comes before this and what comes after it stand in different milliseconds, however busy the Mac is.
fn apart() {
    let from = now_ms();
    while now_ms() <= from {
        std::thread::sleep(Duration::from_micros(200));
    }
}

fn ends(keeper: &mut TurnKeeper, call: &str) {
    apart();
    keeper.ended(call, SystemTime::now());
}

/// The clock of the disk goes on past the step that is allowed for.
fn a_moment() {
    std::thread::sleep(Duration::from_millis(60));
}

#[test]
fn a_write_of_somebody_else_before_a_call_is_not_the_agent_s() {
    let folder = Folder::new();
    folder.write("gone.md", "taken away elsewhere");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    folder.write("theirs.md", "saved elsewhere");
    // What is gone says no time by which it could be told apart.
    folder.remove("gone.md");
    a_moment();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("agent.md", "written");
    ends(&mut keeper, "a");
    keeper.end();
    assert_eq!(folder.groups("one"), [["agent.md"]]);
}

#[test]
fn what_was_saved_while_a_call_waited_for_the_person_is_theirs() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.is_asked("of a", AskedOf::OneOf(vec!["a".into()]));
    folder.write("theirs.md", "saved elsewhere");
    a_moment();
    keeper.before_it_is_let_go("of a");
    folder.write("agent.md", "written");
    ends(&mut keeper, "a");
    keeper.end();
    assert_eq!(folder.groups("one"), [["agent.md"]]);
}

#[test]
fn calls_at_once_are_one_group_and_one_after_another_two() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.before_a_write("b", CallWrites::AnyFile);
    folder.write("a.md", "a");
    ends(&mut keeper, "a");
    folder.write("b.md", "b");
    ends(&mut keeper, "b");
    a_moment();
    keeper.before_a_write("c", CallWrites::AnyFile);
    folder.write("c.md", "c");
    ends(&mut keeper, "c");
    keeper.end();
    let mut groups = folder.groups("one");
    groups.sort_by_key(Vec::len);
    assert_eq!(
        groups,
        [vec!["c.md".to_owned()], vec!["a.md".into(), "b.md".into()]]
    );
}

#[test]
fn a_change_beside_a_call_that_never_ended_is_asked_about_and_never_undone_by_itself() {
    let folder = Folder::new();
    folder.write("shared.md", "as it was");
    folder.write("gone.md", "taken away elsewhere");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("never told of again", CallWrites::AnyFile);
    folder.write("shared.md", "the person's");
    folder.remove("gone.md");
    a_moment();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("shared.md", "the agent's");
    ends(&mut keeper, "a");
    a_moment();
    folder.write("theirs.md", "saved elsewhere");
    keeper.end();
    assert_eq!(folder.groups("one"), [["shared.md"]]);
    let doubts = folder.doubts("one");
    assert_eq!(doubts, ["gone.md", "shared.md", "theirs.md"]);
    assert!(folder.left_alone("one").is_empty());
    folder.undoes_all("one");
    assert_eq!(folder.read("shared.md"), "the person's");
}

#[test]
fn what_a_long_call_wrote_before_another_began_is_its_own_once_it_ends() {
    let folder = Folder::new();
    folder.write("shared.md", "as it was");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("long", CallWrites::AnyFile);
    folder.write("shared.md", "by the long one");
    a_moment();
    keeper.before_a_write("short", CallWrites::AnyFile);
    folder.write("shared.md", "by the short one");
    ends(&mut keeper, "short");
    ends(&mut keeper, "long");
    keeper.end();
    assert_eq!(folder.groups("one"), [["shared.md"], ["shared.md"]]);
    assert!(folder.left_alone("one").is_empty());
    folder.undoes_all("one");
    assert_eq!(folder.read("shared.md"), "as it was");
}

#[test]
fn a_call_that_was_refused_leaves_the_next_ones_groups_of_their_own() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("refused", CallWrites::AnyFile);
    keeper.never_ran("refused");
    for call in ["a.md", "b.md"] {
        keeper.before_a_write(call, CallWrites::AnyFile);
        folder.write(call, "written");
        ends(&mut keeper, call);
        a_moment();
    }
    keeper.end();
    assert_eq!(folder.groups("one"), [["a.md"], ["b.md"]]);
}

#[test]
fn a_folder_that_is_left_with_a_call_open_leaves_a_doubt() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("never told of again", CallWrites::AnyFile);
    folder.write("theirs.md", "saved elsewhere");
    crate::undo_commands::end_open_turns();
    assert!(folder.groups("one").is_empty());
    assert_eq!(folder.doubts("one"), ["theirs.md"]);
}

#[test]
fn a_folder_is_kept_for_one_conversation_at_a_time() {
    let folder = Folder::new();
    let (mut one, mut two) = (folder.keeper("one"), folder.keeper("two"));
    one.begin(&[]).unwrap();
    assert_eq!(two.begin(&[]).unwrap_err(), OPEN_ELSEWHERE);
    drop(one);
    two.begin(&[]).unwrap();
}

fn one_of(calls: &[&str]) -> AskedOf {
    AskedOf::OneOf(calls.iter().map(|call| (*call).to_owned()).collect())
}

#[test]
fn what_was_saved_while_one_of_several_calls_waited_is_asked_about() {
    for of in [one_of(&["a", "b"]), AskedOf::NotKnown] {
        let folder = Folder::new();
        let mut keeper = folder.keeper("one");
        keeper.begin(&[]).unwrap();
        keeper.before_a_write("a", CallWrites::AnyFile);
        keeper.before_a_write("b", CallWrites::AnyFile);
        keeper.is_asked("question", of);
        folder.write("saved.md", "by the person, or by the one that runs");
        a_moment();
        keeper.before_it_is_let_go("question");
        folder.write("agent.md", "written");
        ends(&mut keeper, "a");
        ends(&mut keeper, "b");
        keeper.end();
        assert_eq!(folder.groups("one"), [["agent.md"]]);
        assert_eq!(folder.doubts("one"), ["saved.md"]);
        assert!(folder.left_alone("one").is_empty());
    }
}

#[test]
fn an_end_proves_that_a_call_ran_whatever_was_said_of_it() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    // Two that are given the same: one runs, and the person refuses the other.
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.before_a_write("b", CallWrites::AnyFile);
    keeper.is_asked("question", one_of(&["a", "b"]));
    folder.write("first.md", "written");
    keeper.is_refused("question");
    ends(&mut keeper, "a");
    a_moment();
    folder.write("theirs.md", "saved elsewhere");
    a_moment();
    keeper.before_a_write("c", CallWrites::AnyFile);
    keeper.never_ran("c");
    folder.write("third.md", "written");
    ends(&mut keeper, "c");
    keeper.end();
    assert_eq!(folder.groups("one"), [["first.md"], ["third.md"]]);
    assert_eq!(folder.left_alone("one"), ["theirs.md"]);
    assert!(folder.doubts("one").is_empty());
}

#[test]
fn two_equal_calls_are_each_let_go_once() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.before_a_write("b", CallWrites::AnyFile);
    keeper.is_asked("of one", one_of(&["a", "b"]));
    keeper.is_asked("of the other", one_of(&["a", "b"]));
    keeper.before_it_is_let_go("of one");
    folder.write("first.md", "written");
    a_moment();
    keeper.before_it_is_let_go("of the other");
    folder.write("second.md", "written");
    ends(&mut keeper, "a");
    ends(&mut keeper, "b");
    keeper.end();
    let mut files = folder.groups("one").concat();
    files.sort();
    assert_eq!(files, ["first.md", "second.md"]);
    assert!(folder.doubts("one").is_empty());
}

#[test]
fn the_first_of_two_equal_calls_gives_the_second_no_time_it_did_not_run() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.before_a_write("b", CallWrites::AnyFile);
    keeper.is_asked("of one", one_of(&["a", "b"]));
    keeper.is_asked("of the other", one_of(&["a", "b"]));
    keeper.before_it_is_let_go("of one");
    folder.write("first.md", "written");
    ends(&mut keeper, "a");
    a_moment();
    folder.write("theirs.md", "saved while the second waited");
    a_moment();
    keeper.before_it_is_let_go("of the other");
    folder.write("second.md", "written");
    ends(&mut keeper, "b");
    keeper.end();
    let mut files = folder.groups("one").concat();
    files.sort();
    assert_eq!(files, ["first.md", "second.md"]);
    assert_eq!(folder.doubts("one"), ["theirs.md"]);
}

#[test]
fn a_call_that_goes_on_into_the_next_turn_is_known_there() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a helper's", CallWrites::AnyFile);
    folder.write("before.md", "written");
    a_moment();
    keeper.begin(&["a helper's".to_owned()]).unwrap();
    assert_eq!(folder.doubts("one"), ["before.md"]);
    folder.write("after.md", "written");
    ends(&mut keeper, "a helper's");
    keeper.end();
    assert_eq!(folder.groups("one"), [["after.md"]]);
    assert!(folder.left_alone("one").is_empty());
}

#[test]
fn a_call_that_waits_to_the_end_of_the_turn_made_nothing() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.is_asked("question", one_of(&["a"]));
    folder.write("theirs.md", "saved elsewhere");
    keeper.end();
    assert_eq!(folder.left_alone("one"), ["theirs.md"]);
    assert!(folder.doubts("one").is_empty());
}

#[test]
fn a_call_whose_answer_nobody_heard_leaves_a_doubt_once_it_ended() {
    let folder = Folder::new();
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    keeper.is_asked("question", one_of(&["a"]));
    folder.write("either.md", "saved or written");
    ends(&mut keeper, "a");
    keeper.end();
    assert!(folder.groups("one").is_empty());
    assert_eq!(folder.doubts("one"), ["either.md"]);
}

#[test]
fn a_doubt_is_given_back_by_its_own_press_and_by_no_other() {
    let folder = Folder::new();
    folder.write("either.md", "as it was");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("stopped", CallWrites::AnyFile);
    folder.write("either.md", "by the agent or by the person");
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
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("note.md", "the agent's");
    ends(&mut keeper, "a");
    a_moment();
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
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("note.md", "the agent's");
    ends(&mut keeper, "a");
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
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("half.md", "written");
    let faults = std::panic::catch_unwind(std::panic::AssertUnwindSafe(move || {
        let _ends_with_this = keeper;
        panic!("planted");
    }));
    assert!(faults.is_err());
    assert_eq!(folder.doubts("one"), ["half.md"]);
}

#[test]
fn what_the_person_saves_in_atlas_while_a_command_runs_is_never_given_back() {
    let folder = Folder::new();
    folder.write("shared.md", "before");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    let (store, _) = store_of(folder.root.to_str().unwrap()).unwrap();
    let saves = |name: &str| {
        let saved = store.person_write(name, || fs::write(folder.root.join(name), "the person's"));
        saved.unwrap();
    };
    saves("theirs.md");
    saves("shared.md");
    folder.write("shared.md", "the person's, and the agent's");
    folder.write("agent.md", "written");
    ends(&mut keeper, "a");
    keeper.end();
    assert_eq!(folder.groups("one"), [["agent.md", "shared.md"]]);
    folder.undoes_all("one");
    assert_eq!(folder.read("theirs.md"), "the person's");
    assert_eq!(folder.read("shared.md"), "the person's");
}

#[test]
fn a_question_nobody_could_read_never_tells_that_a_call_did_not_run() {
    for answer in [None, Some("refused")] {
        let folder = Folder::new();
        let mut keeper = folder.keeper("one");
        keeper.begin(&[]).unwrap();
        keeper.before_a_write("a", CallWrites::AnyFile);
        keeper.is_asked("unread", AskedOf::NotKnown);
        if answer.is_some() {
            keeper.is_refused("unread");
        }
        folder.write("a.md", "written");
        keeper.end();
        assert!(folder.groups("one").is_empty());
        assert_eq!(folder.doubts("one"), ["a.md"], "{answer:?}");
    }
}

#[test]
fn what_is_saved_between_an_end_and_its_hearing_is_never_the_call_s() {
    let folder = Folder::new();
    folder.write("gone.md", "taken away elsewhere");
    fs::create_dir(folder.root.join("notes")).unwrap();
    folder.write("notes/taken.md", "taken away by the agent");
    let mut keeper = folder.keeper("one");
    keeper.begin(&[]).unwrap();
    keeper.before_a_write("a", CallWrites::AnyFile);
    folder.write("agent.md", "written");
    folder.remove("notes/taken.md");
    let ended = SystemTime::now();
    folder.write("theirs.md", "saved elsewhere");
    folder.remove("gone.md");
    keeper.ended("a", ended);
    keeper.end();
    assert_eq!(folder.groups("one"), [["agent.md", "notes/taken.md"]]);
    assert_eq!(folder.left_alone("one"), ["theirs.md"]);
    assert_eq!(folder.doubts("one"), ["gone.md"]);
}
