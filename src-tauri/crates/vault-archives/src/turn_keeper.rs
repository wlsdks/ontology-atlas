//! Keeps what the turns of one conversation change in a vault, as an agent program tells of them: a copy
//! before the first write, and a group of files after each span in which something wrote.

use std::collections::BTreeMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub use agent_undo::CallWrites;
use agent_undo::{AgentWindow, CallSpan, UndoStore, Until};
use granted_vault::begin_turn;

/// A folder that takes longer to read is not read before each write as well.
const SLOW_SCAN: Duration = Duration::from_secs(1);

/// Another conversation keeps the changes of the folder now.
pub const OPEN_ELSEWHERE: &str = "turn-open-elsewhere";

pub struct TurnKeeper {
    root_path: String,
    conversation: String,
    open: Option<OpenTurn>,
}

/// Its calls are told apart: what is undone is what one that ended can have written. Of one that is refused
/// nothing may ever be told, so no end proves nothing, and what stood changed then stays with the person.
struct OpenTurn {
    store: UndoStore,
    id: String,
    not_ended: BTreeMap<String, Began>,
    /// Those that ended since the last scan.
    ended: Vec<CallSpan>,
    /// The last scan failed, so what it missed may belong to its group.
    is_behind: bool,
    /// When the last group was closed. A call that began before wrote partly into it.
    closed_ms: Option<i64>,
    last_scan: Duration,
}

struct Began {
    at_ms: i64,
    writes: CallWrites,
}

fn milliseconds(at: SystemTime) -> i64 {
    let since = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
}

fn now_ms() -> i64 {
    milliseconds(SystemTime::now())
}

impl TurnKeeper {
    pub const fn new(root_path: String, conversation: String) -> Self {
        Self {
            root_path,
            conversation,
            open: None,
        }
    }

    /// The name of the turn, or the code of why nothing of it is kept.
    pub fn begin(&mut self) -> Result<String, String> {
        self.end();
        let (store, begun) = begin_turn(&self.root_path, &self.conversation, false)?;
        let told = store.follow_calls(&self.conversation, &begun.turn_id);
        self.open = Some(OpenTurn {
            store,
            id: begun.turn_id.clone(),
            not_ended: BTreeMap::new(),
            ended: Vec::new(),
            is_behind: false,
            closed_ms: None,
            last_scan: Duration::from_millis(begun.elapsed_ms),
        });
        if let Err(error) = told {
            self.end();
            return Err(error.to_string());
        }
        Ok(begun.turn_id)
    }

    /// `call` still waits, so what stands changed is not its own.
    pub fn before_a_write(&mut self, call: &str, writes: CallWrites) {
        let Some(open) = &mut self.open else {
            return;
        };
        if open.last_scan <= SLOW_SCAN {
            open.close_group(&self.conversation);
        }
        let began = Began {
            at_ms: now_ms(),
            writes,
        };
        open.not_ended.insert(call.to_owned(), began);
    }

    pub fn writes_since(&mut self, call: &str, writes: CallWrites, since: SystemTime) {
        if let Some(open) = &mut self.open {
            let at_ms = milliseconds(since);
            let began = Began { at_ms, writes };
            open.not_ended.insert(call.to_owned(), began);
        }
    }

    /// What waited for the person goes on now.
    pub fn before_it_is_let_go(&mut self, call: &str) {
        let waited = self
            .open
            .as_mut()
            .and_then(|open| open.not_ended.remove(call));
        if let Some(waited) = waited {
            self.before_a_write(call, waited.writes);
        }
    }

    pub fn never_ran(&mut self, call: &str) {
        if let Some(open) = &mut self.open {
            open.not_ended.remove(call);
        }
    }

    pub fn ended(&mut self, call: &str) {
        let Some(open) = &mut self.open else {
            return;
        };
        let Some(Began { at_ms, writes }) = open.not_ended.remove(call) else {
            return;
        };
        let is_read_at_once = open.not_ended.is_empty() || open.last_scan <= SLOW_SCAN;
        open.ended.push(CallSpan {
            from_ms: at_ms,
            until: if is_read_at_once {
                Until::ThisScan
            } else {
                Until::EndedAt(now_ms())
            },
            writes,
        });
        if is_read_at_once {
            open.close_group(&self.conversation);
        }
    }

    pub fn end(&mut self) {
        let Some(mut open) = self.open.take() else {
            return;
        };
        let joins = open.joins_the_last();
        let window = open.take_window();
        let ended = open
            .store
            .end_turn(&self.conversation, &open.id, joins, window);
        if let Err(error) = ended {
            log::warn!("an agent's turn was not recorded whole for its undo: {error}");
        }
    }
}

impl Drop for TurnKeeper {
    fn drop(&mut self) {
        self.end();
    }
}

impl OpenTurn {
    fn take_window(&mut self) -> AgentWindow {
        let open = self.not_ended.values().map(|began| CallSpan {
            from_ms: began.at_ms,
            until: Until::NotEnded,
            writes: began.writes.clone(),
        });
        let mut calls = std::mem::take(&mut self.ended);
        calls.extend(open);
        AgentWindow::Calls(calls)
    }

    /// Calls at once are one group.
    fn joins_the_last(&self) -> bool {
        let is_earlier = |call: &CallSpan| Some(call.from_ms) <= self.closed_ms;
        self.is_behind || self.ended.iter().any(is_earlier)
    }

    fn close_group(&mut self, conversation: &str) {
        let joins = self.joins_the_last();
        // What a scan misses is on the disk still, and the store keeps the window for the next one.
        let window = self.take_window();
        let began = Instant::now();
        let closed = self
            .store
            .close_group(conversation, &self.id, joins, window);
        self.is_behind = closed.is_err();
        if closed.is_ok_and(|files| files > 0) {
            self.closed_ms = Some(now_ms());
        }
        self.last_scan = began.elapsed();
    }
}

#[cfg(test)]
mod tests {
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
            fs::write(self.root.join(name), text).unwrap();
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

        fn undoes_all(&self, conversation: &str) {
            let root = self.root.to_str().unwrap().to_owned();
            let undo =
                crate::undo_commands::agent_undo_undo(root, conversation.into(), None, vec![]);
            let undone = tauri::async_runtime::block_on(undo).unwrap();
            assert!(undone.refused.is_empty());
        }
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
        keeper.begin().unwrap();
        folder.write("theirs.md", "saved elsewhere");
        // What is gone says no time by which it could be told apart.
        fs::remove_file(folder.root.join("gone.md")).unwrap();
        a_moment();
        keeper.before_a_write("a", CallWrites::AnyFile);
        folder.write("agent.md", "written");
        keeper.ended("a");
        keeper.end();
        assert_eq!(folder.groups("one"), [["agent.md"]]);
    }

    #[test]
    fn what_was_saved_while_a_call_waited_for_the_person_is_theirs() {
        let folder = Folder::new();
        let mut keeper = folder.keeper("one");
        keeper.begin().unwrap();
        keeper.before_a_write("a", CallWrites::AnyFile);
        folder.write("theirs.md", "saved elsewhere");
        a_moment();
        keeper.before_it_is_let_go("a");
        folder.write("agent.md", "written");
        keeper.ended("a");
        keeper.end();
        assert_eq!(folder.groups("one"), [["agent.md"]]);
    }

    #[test]
    fn calls_at_once_are_one_group_and_one_after_another_two() {
        let folder = Folder::new();
        let mut keeper = folder.keeper("one");
        keeper.begin().unwrap();
        keeper.before_a_write("a", CallWrites::AnyFile);
        keeper.before_a_write("b", CallWrites::AnyFile);
        folder.write("a.md", "a");
        keeper.ended("a");
        folder.write("b.md", "b");
        keeper.ended("b");
        a_moment();
        keeper.before_a_write("c", CallWrites::AnyFile);
        folder.write("c.md", "c");
        keeper.ended("c");
        keeper.end();
        let mut groups = folder.groups("one");
        groups.sort_by_key(Vec::len);
        assert_eq!(
            groups,
            [vec!["c.md".to_owned()], vec!["a.md".into(), "b.md".into()]]
        );
    }

    #[test]
    fn a_change_beside_a_call_that_never_ended_is_nobody_s_of_this_turn() {
        let folder = Folder::new();
        folder.write("shared.md", "as it was");
        folder.write("gone.md", "taken away elsewhere");
        let mut keeper = folder.keeper("one");
        keeper.begin().unwrap();
        keeper.before_a_write("never told of again", CallWrites::AnyFile);
        folder.write("shared.md", "the person's");
        fs::remove_file(folder.root.join("gone.md")).unwrap();
        a_moment();
        keeper.before_a_write("a", CallWrites::AnyFile);
        folder.write("shared.md", "the agent's");
        keeper.ended("a");
        a_moment();
        folder.write("theirs.md", "saved elsewhere");
        keeper.end();
        assert_eq!(folder.groups("one"), [["shared.md"]]);
        assert_eq!(
            folder.left_alone("one"),
            ["gone.md", "shared.md", "theirs.md"]
        );
        folder.undoes_all("one");
        assert_eq!(folder.read("shared.md"), "the person's");
    }

    #[test]
    fn what_a_long_call_wrote_before_another_began_is_its_own_once_it_ends() {
        let folder = Folder::new();
        folder.write("shared.md", "as it was");
        let mut keeper = folder.keeper("one");
        keeper.begin().unwrap();
        keeper.before_a_write("long", CallWrites::AnyFile);
        folder.write("shared.md", "by the long one");
        a_moment();
        keeper.before_a_write("short", CallWrites::AnyFile);
        folder.write("shared.md", "by the short one");
        keeper.ended("short");
        keeper.ended("long");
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
        keeper.begin().unwrap();
        keeper.before_a_write("refused", CallWrites::AnyFile);
        keeper.never_ran("refused");
        for call in ["a.md", "b.md"] {
            keeper.before_a_write(call, CallWrites::AnyFile);
            folder.write(call, "written");
            keeper.ended(call);
            a_moment();
        }
        keeper.end();
        assert_eq!(folder.groups("one"), [["a.md"], ["b.md"]]);
    }

    #[test]
    fn a_folder_that_is_left_with_a_call_open_makes_nothing_the_agent_s() {
        let folder = Folder::new();
        let mut keeper = folder.keeper("one");
        keeper.begin().unwrap();
        keeper.before_a_write("never told of again", CallWrites::AnyFile);
        folder.write("theirs.md", "saved elsewhere");
        crate::undo_commands::end_open_turns();
        assert!(folder.groups("one").is_empty());
        assert_eq!(folder.left_alone("one"), ["theirs.md"]);
    }

    #[test]
    fn a_folder_is_kept_for_one_conversation_at_a_time() {
        let folder = Folder::new();
        let (mut one, mut two) = (folder.keeper("one"), folder.keeper("two"));
        one.begin().unwrap();
        assert_eq!(two.begin().unwrap_err(), OPEN_ELSEWHERE);
        drop(one);
        two.begin().unwrap();
    }
}
