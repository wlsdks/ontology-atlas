//! Keeps what the turns of one conversation change in a vault, as an agent program tells of them: a copy
//! before the first write, and a group of files after each span in which something wrote.

use std::collections::BTreeMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_undo::{AgentWindow, UndoStore};
use granted_vault::begin_turn;

/// A disk's clock may stand a few milliseconds behind the system's.
const CLOCK_STEP_MS: i64 = 20;
/// A folder that takes longer to read is not read before each write as well.
const SLOW_SCAN: Duration = Duration::from_secs(1);

/// Another conversation keeps the changes of the folder now.
pub const OPEN_ELSEWHERE: &str = "turn-open-elsewhere";

pub struct TurnKeeper {
    root_path: String,
    conversation: String,
    open: Option<OpenTurn>,
}

struct OpenTurn {
    store: UndoStore,
    id: String,
    /// The calls that may write now, each since when.
    writing: BTreeMap<String, i64>,
    /// When the first began of those that ended since the last scan.
    unscanned: Option<i64>,
    /// Something began to write while the last scan ran, so its files may be in two groups.
    joins_next: bool,
    last_scan: Scan,
}

#[derive(Clone, Copy)]
struct Scan {
    ended_ms: i64,
    took: Duration,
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
        self.open = Some(OpenTurn {
            store,
            id: begun.turn_id.clone(),
            writing: BTreeMap::new(),
            unscanned: None,
            joins_next: false,
            last_scan: Scan {
                ended_ms: now_ms(),
                took: Duration::from_millis(begun.elapsed_ms),
            },
        });
        Ok(begun.turn_id)
    }

    /// `call` still waits. Where nothing else writes, what stands changed is of somebody else, and is set apart.
    pub fn before_a_write(&mut self, call: &str) {
        let Some(open) = &mut self.open else {
            return;
        };
        let is_alone = open.writing.is_empty() && open.unscanned.is_none();
        if is_alone && open.last_scan.took <= SLOW_SCAN {
            open.close_group(&self.conversation);
        }
        open.writing
            .insert(call.to_owned(), now_ms() - CLOCK_STEP_MS);
    }

    pub fn writes_since(&mut self, call: &str, since: SystemTime) {
        if let Some(open) = &mut self.open {
            let since = milliseconds(since) - CLOCK_STEP_MS;
            open.joins_next |= since <= open.last_scan.ended_ms;
            open.writing.insert(call.to_owned(), since);
        }
    }

    /// What waited for the person goes on now. With a second call at work nobody can tell whose a change is.
    pub fn before_it_is_let_go(&mut self) {
        let waited = self.open.as_mut().and_then(|open| {
            let is_alone = open.writing.len() == 1 && open.unscanned.is_none();
            is_alone.then(|| open.writing.pop_first()).flatten()
        });
        if let Some((call, _)) = waited {
            self.before_a_write(&call);
        }
    }

    pub fn ended(&mut self, call: &str) {
        let Some(open) = &mut self.open else {
            return;
        };
        let Some(since) = open.writing.remove(call) else {
            return;
        };
        open.unscanned = Some(open.unscanned.map_or(since, |first| first.min(since)));
        if open.writing.is_empty() {
            open.close_group(&self.conversation);
        }
    }

    pub fn end(&mut self) {
        let Some(mut open) = self.open.take() else {
            return;
        };
        let window = open.take_window();
        let ended = open
            .store
            .end_turn(&self.conversation, &open.id, open.joins_next, window);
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
        let writing = self.writing.values().copied();
        let since = writing.chain(self.unscanned.take()).min();
        since.map_or_else(
            || AgentWindow::QuietUntil(now_ms() - CLOCK_STEP_MS),
            AgentWindow::Since,
        )
    }

    fn close_group(&mut self, conversation: &str) {
        let window = self.take_window();
        let began = Instant::now();
        let closed = self
            .store
            .close_group(conversation, &self.id, self.joins_next, window);
        self.joins_next = closed.is_err();
        if let (Err(_), AgentWindow::Since(since)) = (closed, window) {
            // It is on the disk still, so the next scan finds it.
            self.unscanned = Some(since);
        }
        self.last_scan = Scan {
            ended_ms: now_ms(),
            took: began.elapsed(),
        };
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
        keeper.before_a_write("a");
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
        keeper.before_a_write("a");
        folder.write("theirs.md", "saved elsewhere");
        a_moment();
        keeper.before_it_is_let_go();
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
        keeper.before_a_write("a");
        keeper.before_a_write("b");
        folder.write("a.md", "a");
        keeper.ended("a");
        folder.write("b.md", "b");
        keeper.ended("b");
        a_moment();
        keeper.before_a_write("c");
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
    fn a_folder_is_kept_for_one_conversation_at_a_time() {
        let folder = Folder::new();
        let (mut one, mut two) = (folder.keeper("one"), folder.keeper("two"));
        one.begin().unwrap();
        assert_eq!(two.begin().unwrap_err(), OPEN_ELSEWHERE);
        drop(one);
        two.begin().unwrap();
    }
}
