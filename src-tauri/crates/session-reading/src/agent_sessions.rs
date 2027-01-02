//! Whether a Claude Code session waits for its person, works or has replied, from Claude Code's
//! own session list (`claude agents --json`), and with each list what its own session files say
//! (`session_files`). The list is read by one fixed call on macOS, which gives the program no
//! network; no argument or environment of any process is read, and nothing is written. Only the
//! last list and the facts read with it are held, in memory, until the person switches the read
//! off; a session's id never leaves Rust, and its name is held only while the person leaves names
//! on. The session files are read on their own 5 s pace from the last list's sessions, and their
//! steps only while the person leaves the steps read on (`a4745bcf`).

#![cfg_attr(
    not(target_os = "macos"),
    allow(
        dead_code,
        reason = "only macOS runs the call, so its parse and half the statuses are unused elsewhere"
    )
)]

mod begun;
#[cfg(target_os = "macos")]
mod call;
pub mod for_git;
pub mod for_tickets;
#[cfg(target_os = "macos")]
mod for_tower;
mod held_list;
#[cfg(unix)]
mod homes;
mod of_one;
mod pace;
pub(super) mod parse;
pub(super) mod session_facts;
#[cfg(target_os = "macos")]
mod session_files;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::sync::TryLockError;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;

use crate::last_words::LastWords;
#[cfg(target_os = "macos")]
use crate::step_trail;
use agents_at_work::agent_processes::AgentProcess;
#[cfg(target_os = "macos")]
use agents_at_work::lease::Lease;
use agents_at_work::plain_text::SessionName;
use agents_at_work::switch::Switch;
pub use begun::begun_among;
#[cfg(target_os = "macos")]
use confined_files::{KeptChoice, ReadChoice};
pub use for_git::AgentsHere;
#[cfg(target_os = "macos")]
pub use for_tower::{every_home, may_ask};
use git_calls::worktree_places::{resolve_as_far_as_it_exists as normalize, worktree_folders};
#[cfg(target_os = "macos")]
use held_list::HomeRead;
use held_list::{HeldList, ListRead};
#[cfg(unix)]
pub use homes::{
    config_homes, conversation_file, conversation_found_with, conversations_in, holds_conversation,
    keeps_conversation,
};
use machine_facts::AgentTool;
pub use of_one::{EndedSession, NotEnded, ended_session, runs_now, stands_in_now};
use pace::{Pace, RecordsPace, STEADY_GAP, SeenSession};
use parse::{ListedSession, SessionKey, SessionState};
use session_facts::SessionFacts;
#[cfg(target_os = "macos")]
pub use session_files::ran_with::ran_with;
#[cfg(target_os = "macos")]
use session_files::{Follower, Target, words::WordsFile};

/// No task has an account on this system.
#[cfg(not(unix))]
pub fn holds_conversation(_: &Path, _: &Path, _: &[uuid::Uuid]) -> bool {
    false
}

/// No panel goes on with a kept talk on this system.
#[cfg(not(unix))]
pub fn keeps_conversation(_: &[PathBuf], _: &Path, _: &Path) -> bool {
    false
}

/// As above: no home of Claude Code is looked in.
#[cfg(not(unix))]
pub fn config_homes() -> Vec<PathBuf> {
    Vec::new()
}

/// As above.
#[cfg(not(unix))]
pub fn conversation_file(_: &[PathBuf], _: &Path, _: uuid::Uuid) -> Option<PathBuf> {
    None
}

/// As above: no session is gone on with.
#[cfg(not(unix))]
pub fn conversation_found_with(_: &Path, _: &Path, _: uuid::Uuid) -> Option<PathBuf> {
    None
}

/// As above.
#[cfg(not(target_os = "macos"))]
pub fn ran_with(_: &Path) -> Option<RanWith> {
    None
}

/// As above: no kept talk is looked for.
#[cfg(not(unix))]
pub fn conversations_in(_: &Path, _: &Path) -> Vec<(uuid::Uuid, PathBuf)> {
    Vec::new()
}

/// What a session's requests were sent with, as Claude Code writes it into the session's file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RanWith {
    /// An account's sign-in at Anthropic.
    ASignIn,
    /// Which key, or whose server, no word tells.
    AKeyOrElsewhere,
}

/// A list's start is cut to the second its process start is told in, and a clock can step.
const START_SLACK_SECONDS: i64 = 2;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "AgentSessionRow")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionRow {
    /// The worktree the session's own folder lies in, or the task under `inTasks`.
    worktree_id: String,
    pid: u32,
    /// None: the list was not read lately, and what it last said of the session no longer stands.
    state: Option<SessionState>,
    /// One line of at most 60 characters; never written, logged or sent anywhere but the page.
    /// Absent while names are switched off, or when the list gives none.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    name: Option<SessionName>,
    #[serde(flatten)]
    files: SessionFacts,
    /// Its own folder is no longer there, so the worktree it lies in by its path may be another's.
    #[serde(skip)]
    is_folder_gone: bool,
}

impl SessionRow {
    /// The row as a stepless ask gets it: what is held stays for Running.
    fn without_steps(self) -> Self {
        Self {
            files: self.files.without_steps(),
            ..self
        }
    }
}

/// How the last read of the list went: what the status line says beside its switch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "AgentSessionsReadStatus")
)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ReadStatus {
    /// Sessions run and the first read has not come due.
    #[default]
    Pending,
    /// No Claude Code session runs, so nothing is read.
    NoSession,
    Read,
    /// No program in the folders Claude Code installs itself in.
    NotFound,
    TimedOut,
    Failed,
    /// The program printed something that is not the list.
    UnknownForm,
    /// The system did not tell which processes run, so no session can be placed. The rows held stand.
    Refused,
    /// This system cannot run the program with no network, so it is never run.
    Unsupported,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "AgentSessionsRead")
)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionsRead {
    status: ReadStatus,
    /// Rises whenever what an answer says changes: the status, a row, its state or name, or what
    /// its files say. Of a `refused` answer it says nothing, since that one gives no rows.
    read_serial: u64,
    /// Absent when the ask already held `readSerial`: nothing changed since. Absent from every
    /// `refused` answer.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    rows: Option<Vec<SessionRow>>,
    /// The sessions in the folder of a task Atlas started that is no worktree of the repository
    /// asked for, each with its task's id as `worktreeId`. Absent with `rows`, and when none is.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    in_tasks: Option<Vec<SessionRow>>,
}

#[derive(Clone, Copy, PartialEq, Eq, Default)]
enum StepsRead {
    /// No steps ask came, or `STEPS` ended it.
    #[default]
    NotAsked,
    Asked,
}

/// Of a session once listed, what a person needs to go on with it after it ended.
struct ListedBefore {
    pid: u32,
    key: SessionKey,
    folder: PathBuf,
    /// The config home it ran with, which is its account's.
    home: PathBuf,
}

/// The program of one row goes long before as many others were listed.
const LISTED_BEFORE_CAP: usize = 256;

/// What of a row last answered changes though no read brought a new list.
#[derive(Debug, PartialEq, Eq)]
struct AnsweredRow {
    pid: u32,
    worktree_id: String,
    has_word: bool,
    is_folder_gone: bool,
}

#[derive(Default)]
struct Reader {
    /// Only while this is on does an ask start the program, whoever sends it.
    list_switch: Switch,
    /// Only while this is on is the list read with its names.
    names_switch: Switch,
    /// Only while this is on does an ask that says `steps` read them.
    steps_switch: Switch,
    /// When a screen that shows names last asked or said they are on.
    names_asked: Option<Instant>,
    pace: Pace,
    /// The session files' own pace, kept for steps asks.
    records_pace: RecordsPace,
    steps: StepsRead,
    /// The repository of the last steps ask: no other's steps are held.
    steps_root: Option<PathBuf>,
    /// The files were forgotten since the last ask, so the next one reads them again at once.
    files_forgotten: bool,
    status: ReadStatus,
    /// Every config home gave its list at the last read.
    is_read_whole: bool,
    held: HeldList,
    /// The sessions listed since the read was switched on, those that ended too, the newest last.
    listed_before: Vec<ListedBefore>,
    #[cfg(target_os = "macos")]
    follower: Follower,
    /// Of the one session a page has open, while it asks.
    #[cfg(target_os = "macos")]
    words: Option<WordsFile>,
    serial: u64,
    answered: Vec<AnsweredRow>,
}

/// Held through one read: one list call per config home, one after another (each killed after
/// 5 s), and at most 1 MiB of files per joined session. An ask finding it held answers `None` at
/// once, so no page ask waits on it; only a switch waits out the read in flight.
static READER: Mutex<Option<Reader>> = Mutex::new(None);
/// The list's switch, set as soon as the person's choice arrives: once it is off, a read in flight
/// asks no further config home, and an ask on its way lists no process for it.
static LIST_IS_ON: AtomicBool = AtomicBool::new(false);
/// One read of every config home ends within this, however many homes it asks.
pub(crate) const READ_DEADLINE: Duration = Duration::from_secs(10);

/// Each Claude Code session standing in one of the repository's worktrees or in a task's folder, with
/// what it says of itself, and how the last read went. Reads the list when `Pace` allows, else answers from the
/// last one; `None` while another read runs or the read is not switched on. A config home that
/// cannot be read keeps its sessions, and each its word while that stands (`HeldList`). An ask
/// holding the current serial gets no rows.
/// Steps are read while an ask that says `steps` (Running's) came within `STEPS_LEASE` and the
/// person leaves the steps read on; only such an ask gets them, and the step trail answers from
/// what it read. Another ask in that time gets rows without steps and leaves what is held; once the
/// lease runs out, with an ask or without, every step held goes at once.
///
/// `processes` is `None` when the system refused them. A system on which the list is never run says
/// so then as well.
pub(super) fn sessions_read(
    folders: &Folders,
    processes: Option<&[AgentProcess]>,
    working_folder: &Path,
    held_serial: Option<u64>,
    steps_ask: bool,
) -> Option<SessionsRead> {
    let processes = match processes {
        Some(processes) => processes,
        None if cfg!(target_os = "macos") => return refused(held_serial),
        None => &[],
    };
    #[cfg(target_os = "macos")]
    if steps_ask {
        STEPS.renew(OF_STEPS);
    }
    let read = read_held(
        folders,
        processes,
        working_folder,
        held_serial,
        steps_ask,
        true,
    );
    // Counts from the end of a read that took longer than the lease.
    #[cfg(target_os = "macos")]
    if steps_ask {
        STEPS.renew(OF_STEPS);
    }
    read
}

/// Nothing is read, and what is held stays for the next answer.
fn refused(held_serial: Option<u64>) -> Option<SessionsRead> {
    let guard = READER.try_lock().ok()?;
    if !guard.as_ref()?.list_switch.is_on() {
        return None;
    }
    Some(SessionsRead {
        status: ReadStatus::Refused,
        read_serial: held_serial.unwrap_or_default(),
        rows: None,
        in_tasks: None,
    })
}

/// Where a session of an answer may stand.
#[derive(Default)]
pub(super) struct Folders {
    /// The repository asked for: every worktree of it. None where only tasks are asked for.
    pub(super) root: Option<PathBuf>,
    /// The folder of each task Atlas started whose terminal is open here, with the task's id. Rust
    /// takes them from its own list and never from the page.
    pub(super) tasks: Vec<(PathBuf, String)>,
    /// Each program in a terminal Atlas opened in a project's own folder, with that terminal's id.
    /// By its number and not by the folder, where another app's session may stand too.
    pub(super) in_project_terminals: Vec<(u32, String)>,
}

impl Folders {
    fn all(&self) -> AllFolders {
        let worktrees = self.root.as_deref().map(worktree_folders);
        AllFolders {
            in_terminals: self.in_project_terminals.clone(),
            ..AllFolders::of(worktrees.unwrap_or_default(), &self.tasks)
        }
    }
}

struct AllFolders {
    folders: Vec<(PathBuf, String)>,
    /// How many of `folders`, from the first, are worktrees of the repository.
    worktrees: usize,
    in_terminals: Vec<(u32, String)>,
}

impl AllFolders {
    /// The worktrees, then the task folders that are none of them.
    fn of(mut folders: Vec<(PathBuf, String)>, tasks: &[(PathBuf, String)]) -> Self {
        let worktrees = folders.len();
        for (folder, task) in tasks {
            let folder = normalize(&folder.to_string_lossy());
            if !folders.iter().any(|(listed, _)| *listed == folder) {
                folders.push((folder, task.clone()));
            }
        }
        Self {
            folders,
            worktrees,
            in_terminals: Vec::new(),
        }
    }

    /// `joined`, and what runs in a project's terminal that no folder here holds, under the terminal's
    /// id. O(listed × (sessions + folders + programs)).
    fn joined<'a>(
        &self,
        listed: impl IntoIterator<Item = &'a ListedSession>,
        sessions: &[SeenSession],
    ) -> Vec<(&'a ListedSession, String)> {
        let listed: Vec<&ListedSession> = listed.into_iter().collect();
        let mut all = joined(listed.iter().copied(), sessions, &self.folders);
        let running = listed.into_iter().filter(|one| still_runs(one, sessions));
        let in_terminals = running.filter_map(|entry| {
            let mut programs = self.in_terminals.iter();
            let (_, terminal) = programs.find(|(pid, _)| *pid == entry.pid)?;
            let is_in_no_folder = worktree_of(&entry.folder, &self.folders).is_none();
            is_in_no_folder.then(|| (entry, terminal.clone()))
        });
        all.extend(in_terminals);
        all
    }

    /// Of a task, or in a project's terminal, outside the repository asked for.
    fn is_outside(&self, id: &str) -> bool {
        let mut tasks = self.folders.iter().skip(self.worktrees);
        let mut in_terminals = self.in_terminals.iter();
        tasks.any(|(_, task)| task == id) || in_terminals.any(|(_, terminal)| terminal == id)
    }
}

/// `sessions_read` with the reader held. `shows_names` says that the screen asking shows them.
fn read_held(
    asked: &Folders,
    processes: &[AgentProcess],
    working_folder: &Path,
    held_serial: Option<u64>,
    steps_ask: bool,
    shows_names: bool,
) -> Option<SessionsRead> {
    let mut guard = READER.try_lock().ok()?;
    let reader = guard.get_or_insert_with(Reader::default);
    let sessions = claude_sessions(processes);
    let list_read = reader.list_for_ask(Instant::now(), &sessions, shows_names, |keep_names| {
        read_list(working_folder, keep_names)
    })?;
    // Without a repository the steps held are those of the tasks alone, under a path no folder has.
    let root = asked.root.as_deref().unwrap_or_else(|| Path::new(""));
    let all = asked.all();
    #[cfg(target_os = "macos")]
    let worktrees = &all.folders;
    // The files follow the last list's sessions with each list read and, for a steps ask, on
    // their own pace. Rows some home gave are followed even when another home's call failed.
    #[cfg(target_os = "macos")]
    let (with_steps, steps_changed) = reader.steps_for_ask(steps_ask.then_some(root));
    #[cfg(not(target_os = "macos"))]
    let _ = (steps_ask, list_read, root);
    #[cfg(target_os = "macos")]
    if !sessions.is_empty()
        && !reader.reads_steps_elsewhere(root)
        && files_due(
            list_read,
            steps_changed,
            with_steps,
            reader.records_pace.due(Instant::now()),
        )
        && (reader.status == ReadStatus::Read || !reader.held.sessions().is_empty())
    {
        reader.records_pace.read_at(Instant::now());
        let joined = all.joined(reader.held.sessions(), &sessions);
        let homes = config_homes();
        if reader
            .follower
            .read(&targets(&joined), &homes, worktrees, now_ms())
        {
            reader.serial += 1;
        }
    }
    if sessions.is_empty() {
        reader.take(ListRead::of_nobody(status_with_no_session()));
        // No session is a target, so what the follower holds ages out.
        #[cfg(target_os = "macos")]
        reader.follower.read(&[], &[], worktrees, now_ms());
    }
    // Whichever ask read the files: another page's stepless one may take every turn of their pace.
    #[cfg(target_os = "macos")]
    if with_steps && steps_ask {
        // The trail draws one repository.
        let mut joined = all.joined(reader.held.sessions(), &sessions);
        joined.retain(|(_, id)| !all.is_outside(id));
        step_trail::publish(root, known_hands(&joined, &reader.follower), now_ms());
    }
    Some(reader.answer(&sessions, &all, held_serial, steps_ask))
}

/// How long one steps ask keeps the files read with steps: two of its 5 s paces, so an ask that
/// comes every 2 s, or one late, never lets them go, and another page's stepless ask never does.
#[cfg(target_os = "macos")]
const STEPS_LEASE: Duration = Duration::from_secs(10);
/// Ends the steps, and the words of the opened session, each on a clock of its own: a page that asks
/// nothing more leaves none held, and the steps are asked for while no session is open.
#[cfg(target_os = "macos")]
static STEPS: Lease<2> = Lease::trying(STEPS_LEASE, [end_steps, end_words]);
#[cfg(target_os = "macos")]
const OF_STEPS: usize = 0;
#[cfg(target_os = "macos")]
const OF_WORDS: usize = 1;

/// `STEPS_LEASE` passed with no steps ask: every step held leaves memory. `false` while a read
/// holds the reader.
#[cfg(target_os = "macos")]
fn end_steps() -> bool {
    let mut guard = match READER.try_lock() {
        Ok(guard) => guard,
        Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(TryLockError::WouldBlock) => return false,
    };
    if let Some(reader) = guard.as_mut() {
        reader.end_steps();
    }
    true
}

/// `STEPS_LEASE` passed with no ask for them. `false` while a read holds the reader.
#[cfg(target_os = "macos")]
fn end_words() -> bool {
    let mut guard = match READER.try_lock() {
        Ok(guard) => guard,
        Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
        Err(TryLockError::WouldBlock) => return false,
    };
    if let Some(reader) = guard.as_mut() {
        reader.words = None;
    }
    true
}

/// What the person last asked of the session `pid` in a worktree of `root`, and what its agent answered.
/// Only this ask reads any of it, of one session at a time, and what it read goes `STEPS_LEASE` after the
/// last ask, or at once as `forget_last_words` says.
pub(crate) fn last_words(root: &Path, pid: u32) -> LastWords {
    #[cfg(target_os = "macos")]
    {
        // Outside the lock: it reads a few small files of each worktree.
        let worktrees = worktree_folders(root);
        let mut guard = match READER.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => return LastWords::NotRead,
        };
        let words = guard.as_mut().map_or(LastWords::NotRead, |reader| {
            reader.last_words(pid, &worktrees)
        });
        drop(guard);
        // Counts from the end of the read, and whatever it left held has a clock from here on.
        STEPS.renew(OF_WORDS);
        words
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (root, pid);
        LastWords::NotRead
    }
}

/// The page closed the session, or the person switched this read off.
pub(crate) fn forget_last_words() {
    #[cfg(target_os = "macos")]
    if let Some(reader) = READER
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .as_mut()
    {
        reader.words = None;
    }
}

#[expect(
    clippy::fn_params_excessive_bools,
    reason = "each flag is an independent fact the caller has already measured"
)]
/// Whether an ask reads the session files: with each list read, at once when the steps read
/// changed, and on the 5 s pace only for an ask that reads steps.
fn files_due(list_read: bool, steps_changed: bool, with_steps: bool, records_due: bool) -> bool {
    list_read || steps_changed || (with_steps && records_due)
}

impl Reader {
    /// Reads the list through `read`, told whether names are kept, when the pace all screens share
    /// allows it; whether it did. `None`, with nothing read, unless the person has the read on.
    /// Names are kept while a screen that shows them asked within one steady gap, so an ask from
    /// one that shows none neither reads them alone nor takes them from the others.
    fn list_for_ask(
        &mut self,
        now: Instant,
        sessions: &[SeenSession],
        shows_names: bool,
        read: impl FnOnce(bool) -> ListRead,
    ) -> Option<bool> {
        if !self.list_switch.is_on() {
            return None;
        }
        if shows_names {
            self.names_asked = Some(now);
        }
        let is_due = self.pace.take_turn(now, sessions);
        if is_due {
            self.read_the_list(now, read);
        }
        Some(is_due)
    }

    /// Whether the list, read anew where it is a second old, tells of every session that runs.
    fn list_for_press(
        &mut self,
        now: Instant,
        sessions: &[SeenSession],
        read: impl FnOnce(bool) -> ListRead,
    ) -> bool {
        if !self.list_switch.is_on() {
            return false;
        }
        if self.pace.take_press_turn(now, sessions) {
            self.read_the_list(now, read);
        }
        sessions.is_empty() || self.is_read_whole
    }

    fn read_the_list(&mut self, now: Instant, read: impl FnOnce(bool) -> ListRead) {
        let names_wanted = self
            .names_asked
            .is_some_and(|asked| now.saturating_duration_since(asked) < STEADY_GAP);
        let list = read(names_wanted && self.names_switch.is_on());
        // A long read counts from its end, so the next one never follows it at once.
        self.pace.read_ended(Instant::now());
        self.take(list);
    }

    /// Whether the files are read with steps at this ask: a steps ask, which names its repository,
    /// starts it while the switch is on, and any ask keeps it until `end_steps`. Whether they are
    /// read with steps, and whether the files must be read again at once, because that changed or
    /// they were forgotten: all that was held of another repository is.
    #[cfg(target_os = "macos")]
    fn steps_for_ask(&mut self, steps_ask: Option<&Path>) -> (bool, bool) {
        if let Some(root) = steps_ask
            && self.steps_switch.is_on()
        {
            self.steps = StepsRead::Asked;
            if self.reads_steps_elsewhere(root) {
                self.end_reading_steps();
            }
            self.steps_root = Some(root.to_path_buf());
        }
        let with_steps = self.steps == StepsRead::Asked;
        self.read_steps(with_steps);
        (with_steps, std::mem::take(&mut self.files_forgotten))
    }

    /// Whether steps are read of a repository other than `root`, whose files then wait: they would
    /// be read with steps nobody asked for.
    #[cfg(target_os = "macos")]
    fn reads_steps_elsewhere(&self, root: &Path) -> bool {
        self.steps == StepsRead::Asked
            && self.steps_root.as_deref().is_some_and(|read| read != root)
    }

    /// A change forgets every session followed, so no step outlives it, and raises the serial.
    #[cfg(target_os = "macos")]
    fn read_steps(&mut self, on: bool) {
        if self.follower.set_steps(on) {
            self.serial += 1;
            self.records_pace.forget();
            self.files_forgotten = true;
        }
    }

    /// Drops every step held at once, here and in the step trail.
    #[cfg(target_os = "macos")]
    fn end_steps(&mut self) {
        if self.steps == StepsRead::Asked {
            self.steps = StepsRead::NotAsked;
        }
        self.steps_root = None;
        self.end_reading_steps();
    }

    #[cfg(target_os = "macos")]
    fn end_reading_steps(&mut self) {
        self.read_steps(false);
        step_trail::clear();
    }

    #[cfg(target_os = "macos")]
    fn last_words(&mut self, pid: u32, worktrees: &[(PathBuf, String)]) -> LastWords {
        let opened = self.list_switch.is_on().then(|| {
            let sessions = self.held.sessions();
            let mut of_repository = sessions
                .into_iter()
                .filter(|entry| worktree_of(&entry.folder, worktrees).is_some());
            let entry = of_repository.find(|entry| entry.pid == pid)?;
            self.follower.transcript(entry.key.as_ref()?)
        });
        let ended = || self.transcript_of_ended(pid, worktrees);
        let Some(transcript) = opened.flatten().map(Path::to_path_buf).or_else(ended) else {
            self.words = None;
            return LastWords::NotRead;
        };
        let held = self.words.take().filter(|words| words.is_of(&transcript));
        self.words
            .insert(held.unwrap_or_else(|| WordsFile::of(&transcript)))
            .read()
    }

    /// The file of a session listed before whose program has gone: what was said last is what a person
    /// decides by whether to go on with it.
    #[cfg(target_os = "macos")]
    fn transcript_of_ended(&self, pid: u32, worktrees: &[(PathBuf, String)]) -> Option<PathBuf> {
        let mut before = self.listed_before.iter();
        let before = before.find(|before| before.pid == pid)?;
        let runs = |listed: &ListedSession| listed.pid == pid;
        if self.held.sessions().into_iter().any(runs) {
            return None;
        }
        worktree_of(&before.folder, worktrees)?;
        let session = before.key.file_stem().parse().ok()?;
        conversation_found_with(&before.home, &before.folder, session)
    }

    /// The person's steps switch: off drops every step held at once.
    fn switch_steps(&mut self, on: bool) {
        self.steps_switch = Switch::of(on);
        #[cfg(target_os = "macos")]
        if !on {
            self.end_steps();
        }
    }

    /// Holds a read's status and lists, raising the serial when either changed.
    fn take(&mut self, read: ListRead) {
        self.is_read_whole = read.is_whole();
        let ListRead { status, homes, .. } = read;
        let has_changed = self.held.take(homes, now_ms());
        self.remember_listed();
        if has_changed || status != self.status {
            self.status = status;
            self.serial += 1;
        }
    }

    /// O(listed × [`LISTED_BEFORE_CAP`]).
    fn remember_listed(&mut self) {
        let listed = self.held.sessions_by_home().into_iter();
        let listed = listed.filter_map(|(home, session)| {
            Some(ListedBefore {
                pid: session.pid,
                key: session.key.clone()?,
                folder: session.folder.clone(),
                home: home.to_path_buf(),
            })
        });
        let listed: Vec<ListedBefore> = listed.collect();
        // One program may have begun another conversation since.
        self.listed_before
            .retain(|before| !listed.iter().any(|now| now.pid == before.pid));
        self.listed_before.extend(listed);
        let over = self.listed_before.len().saturating_sub(LISTED_BEFORE_CAP);
        self.listed_before.drain(..over);
    }

    /// The answer to an ask holding `held_serial`, with rows only when they changed since; a
    /// session that joins, leaves or whose word no longer stands raises the serial.
    /// O(listed × (sessions + worktrees + listed)).
    fn answer(
        &mut self,
        sessions: &[SeenSession],
        all: &AllFolders,
        held_serial: Option<u64>,
        steps_ask: bool,
    ) -> SessionsRead {
        let now_ms = now_ms();
        let joined = all.joined(self.held.sessions(), sessions);
        let answered: Vec<AnsweredRow> = joined
            .iter()
            .map(|(entry, worktree_id)| AnsweredRow {
                pid: entry.pid,
                worktree_id: worktree_id.clone(),
                has_word: self.word_of(entry, now_ms).is_some(),
                is_folder_gone: is_folder_gone(entry),
            })
            .collect();
        if answered != self.answered {
            self.answered = answered;
            self.serial += 1;
        }
        let rows = (held_serial != Some(self.serial)).then(|| {
            let rows = self.rows(&joined, now_ms);
            let rows = if steps_ask && self.steps_switch.is_on() {
                rows
            } else {
                rows.into_iter().map(SessionRow::without_steps).collect()
            };
            rows.into_iter()
                .partition::<Vec<_>, _>(|row| !all.is_outside(&row.worktree_id))
        });
        let (rows, in_tasks) = rows.unzip();
        SessionsRead {
            status: self.status,
            read_serial: self.serial,
            rows,
            in_tasks: in_tasks.filter(|rows| !rows.is_empty()),
        }
    }

    #[cfg(target_os = "macos")]
    fn rows(&self, joined: &[(&ListedSession, String)], now_ms: i64) -> Vec<SessionRow> {
        rows(joined, &self.follower, |entry| self.word_of(entry, now_ms))
    }

    #[cfg(target_os = "macos")]
    fn word_of(&self, entry: &ListedSession, now_ms: i64) -> Option<SessionState> {
        let facts = entry.key.as_ref().and_then(|key| self.follower.facts(key));
        let last_tool_use = facts.and_then(|facts| facts.tool_uses.last());
        self.held
            .word_of(entry, last_tool_use.map(|step| step.at_ms), now_ms)
    }

    #[cfg(not(target_os = "macos"))]
    fn word_of(&self, entry: &ListedSession, now_ms: i64) -> Option<SessionState> {
        self.held.word_of(entry, None, now_ms)
    }

    /// Elsewhere the list is never read, so no session joins.
    #[cfg(not(target_os = "macos"))]
    #[expect(
        clippy::unused_self,
        reason = "the macOS twin reads its follower; callers hold one signature"
    )]
    fn rows(&self, _: &[(&ListedSession, String)], _: i64) -> Vec<SessionRow> {
        Vec::new()
    }
}

pub(super) fn now_ms() -> i64 {
    ::confined_files::epoch_milliseconds(SystemTime::now()).max(0)
}

/// Who else has to know when the person switches the read of the list.
static ON_SWITCH: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

/// Has `tell` called after each switch of the read. The first to ask is the only one.
#[cfg(target_os = "macos")]
pub fn when_switched(tell: Box<dyn Fn() + Send + Sync>) {
    ON_SWITCH.set(tell).ok();
}

/// Whether the person has the read of the list on, so an ask may look for its sessions.
pub(super) fn list_is_on() -> bool {
    LIST_IS_ON.load(Ordering::SeqCst)
}

/// Whether it is known yet how the person has it: from the last run, or from the page.
static LIST_IS_TOLD: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "macos")]
fn switch_is_told() -> bool {
    LIST_IS_TOLD.load(Ordering::SeqCst)
}

/// Whether the person has the session list read, known with no page open.
#[cfg(target_os = "macos")]
#[derive(Debug)]
pub struct ListChoice(KeptChoice);

#[cfg(target_os = "macos")]
impl ListChoice {
    /// Keeps how the read stands.
    pub fn follow(&self) {
        self.0.follow(list_is_on);
    }
}

/// Takes the choice from the last run, so that the menu bar need not wait for a page to say it. The
/// answer keeps it in `app_data` from now on.
#[cfg(target_os = "macos")]
pub fn list_choice_in(app_data: &Path) -> ListChoice {
    let choice = KeptChoice::inside(app_data, ReadChoice::SessionList);
    if let Some(on) = choice.kept() {
        set_reading(on);
    }
    ListChoice(choice)
}

/// Whether the person leaves the read on. Off drops the last list, waiting out a read in flight,
/// and holds here, so an ask already on its way starts nothing. The pace is kept: switching back
/// on reads one second after the last read at the soonest. The same choice again changes nothing.
pub fn set_reading(on: bool) {
    let was_on = LIST_IS_ON.swap(on, Ordering::SeqCst);
    let was_told = LIST_IS_TOLD.swap(true, Ordering::SeqCst);
    // Before a read in flight is waited for: whoever is told holds a list of its own.
    if (was_on != on || !was_told)
        && let Some(tell) = ON_SWITCH.get()
    {
        tell();
    }
    let Ok(mut guard) = READER.lock() else {
        return;
    };
    let reader = guard.get_or_insert_with(Reader::default);
    let choice = Switch::of(on);
    if reader.list_switch == choice {
        return;
    }
    reader.list_switch = choice;
    reader.held = HeldList::default();
    reader.listed_before.clear();
    #[cfg(target_os = "macos")]
    {
        reader.follower.clear();
        reader.words = None;
        step_trail::clear();
    }
    reader.status = ReadStatus::default();
    reader.serial += 1;
    reader.pace.expect_change();
}

/// Whether the person leaves the steps read on. Off forgets every step held at
/// once, waiting out a read in flight, and the files are then read without tool names, inputs or
/// results; on reads them again at the next steps ask. The same choice again changes nothing.
pub fn set_steps_read(on: bool) {
    let Ok(mut guard) = READER.lock() else {
        return;
    };
    guard.get_or_insert_with(Reader::default).switch_steps(on);
}

/// Whether the person leaves session names on. Off drops every name held at once, waiting out a
/// read in flight; on asks for the next read as after a change, so names return within one read.
pub fn set_names(on: bool) {
    let Ok(mut guard) = READER.lock() else {
        return;
    };
    let reader = guard.get_or_insert_with(Reader::default);
    reader.names_switch = Switch::of(on);
    if on {
        // Said as the screen opens, before its first ask, which another screen's may overtake.
        reader.names_asked = Some(Instant::now());
        reader.pace.expect_change();
    } else {
        reader.held.forget_names();
        reader.serial += 1;
    }
}

pub(crate) fn status_with_no_session() -> ReadStatus {
    if cfg!(target_os = "macos") {
        ReadStatus::NoSession
    } else {
        ReadStatus::Unsupported
    }
}

#[cfg(test)]
impl Reader {
    fn switched_on() -> Self {
        Self {
            list_switch: Switch::On,
            names_switch: Switch::On,
            steps_switch: Switch::On,
            ..Self::default()
        }
    }
}

/// Keeps every later ask of this test process from starting the program.
#[cfg(any(test, feature = "test-hooks"))]
pub fn start_no_program() {
    let mut guard = READER.lock().expect("no test failed holding the reader");
    let pace = &mut guard.get_or_insert_with(Reader::default).pace;
    let now = Instant::now();
    pace.take_turn(now, &[(1, None)]);
    pace.read_ended(now + Duration::from_secs(3600));
}

/// The Claude Code programs the process read credits with work, one per pid, in pid order.
pub(crate) fn claude_sessions(processes: &[AgentProcess]) -> Vec<SeenSession> {
    let mut sessions: Vec<SeenSession> = processes
        .iter()
        .filter(|process| process.tool == AgentTool::ClaudeCode)
        .map(|process| (process.pid, process.started_at))
        .collect();
    sessions.sort();
    sessions.dedup();
    sessions
}

/// At most this many config homes holding a session are asked, one after another, within
/// `READ_DEADLINE`.
#[cfg(target_os = "macos")]
pub(crate) const HOMES_CAP: usize = 8;
/// Entries of one `sessions/` folder looked at for a session file.
#[cfg(target_os = "macos")]
const SESSIONS_LISTING_CAP: usize = 4096;

/// The sessions of every config home: `~/.claude` asked as before, each other home named to the
/// program by `CLAUDE_CONFIG_DIR`; with them the read's status, as `listed_across` tells it.
#[cfg(target_os = "macos")]
fn read_list(working_folder: &Path, keep_names: bool) -> ListRead {
    let Some(home) = machine_calls::home::home_folder() else {
        return ListRead::of_nobody(ReadStatus::NotFound);
    };
    let homes = config_homes();
    let Some(program) = call::installed_program(&home) else {
        let unread = |home| HomeRead {
            home,
            sessions: Err(ReadStatus::NotFound),
        };
        return ListRead::across(homes.into_iter().map(unread).collect());
    };
    let deadline = Instant::now() + READ_DEADLINE;
    let switched_off = || !list_is_on();
    read_homes(
        &program,
        &home,
        &homes,
        working_folder,
        keep_names,
        deadline,
        &switched_off,
    )
}

/// `read_list` with its program, home folder, config homes, deadline and switch given.
#[cfg(target_os = "macos")]
pub(crate) fn read_homes(
    program: &Path,
    home: &Path,
    homes: &[PathBuf],
    working_folder: &Path,
    keep_names: bool,
    deadline: Instant,
    switched_off: &dyn Fn() -> bool,
) -> ListRead {
    let default_home = home.join(".claude");
    let bounds = ReadBounds {
        deadline,
        switched_off,
    };
    listed_across(homes, keep_names, &bounds, |config_home, time_limit| {
        let config_dir = (config_home != default_home).then_some(config_home);
        let command = call::list_command(program, home, config_dir, working_folder);
        call::run_capped(command, time_limit, call::OUTPUT_CAP_BYTES)
    })
}

/// When a read of several homes stops asking: at its deadline, or once the read is switched off.
#[cfg(target_os = "macos")]
pub(crate) struct ReadBounds<'a> {
    pub(crate) deadline: Instant,
    pub(crate) switched_off: &'a dyn Fn() -> bool,
}

/// Each config home's list, asked one home after another through `call` with the time it may
/// take. A home whose `sessions/` folder holds no session file runs nothing: it is no part of the
/// read and does not count toward `HOMES_CAP`. A home the deadline came before timed out. A read
/// switched off asks no further home. O(homes × listing cap).
#[cfg(target_os = "macos")]
pub(crate) fn listed_across(
    homes: &[PathBuf],
    keep_names: bool,
    bounds: &ReadBounds<'_>,
    mut call: impl FnMut(&Path, Duration) -> Result<Vec<u8>, call::CallFailure>,
) -> ListRead {
    let asked = homes
        .iter()
        .map(|config_home| (config_home, holds_session_files(config_home)))
        .filter(|(_, holds)| *holds != Ok(false))
        .take(HOMES_CAP)
        .take_while(|_| !(bounds.switched_off)())
        .map(|(config_home, holds)| {
            let sessions = holds.and_then(|_| {
                let left = bounds.deadline.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    return Err(ReadStatus::TimedOut);
                }
                listed_from(call(config_home, left.min(call::TIME_LIMIT)), keep_names)
            });
            HomeRead {
                home: config_home.clone(),
                sessions,
            }
        });
    let homes: Vec<_> = asked.collect();
    ListRead {
        may_leave_one_out: homes.len() == HOMES_CAP,
        ..ListRead::across(homes)
    }
}

/// Whether the home's `sessions/` folder holds a session file (`<pid>.json`). A folder that is
/// there and cannot be opened is a failure, never an empty one.
#[cfg(target_os = "macos")]
fn holds_session_files(config_home: &Path) -> Result<bool, ReadStatus> {
    match std::fs::read_dir(config_home.join("sessions")) {
        Ok(entries) => Ok(entries
            .take(SESSIONS_LISTING_CAP)
            .filter_map(Result::ok)
            .any(|entry| entry.path().extension().is_some_and(|ext| ext == "json"))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(_) => Err(ReadStatus::Failed),
    }
}

/// The list in what a call printed, or the reason there is none.
#[cfg(target_os = "macos")]
pub(crate) fn listed_from(
    printed: Result<Vec<u8>, call::CallFailure>,
    keep_names: bool,
) -> Result<Vec<ListedSession>, ReadStatus> {
    let output = printed.map_err(|failure| match failure {
        call::CallFailure::TimedOut => ReadStatus::TimedOut,
        call::CallFailure::Failed => ReadStatus::Failed,
    })?;
    std::str::from_utf8(&output)
        .ok()
        .and_then(|text| parse::parse_sessions(text, keep_names))
        .ok_or(ReadStatus::UnknownForm)
}

/// Only macOS can run the program with no network, so only macOS runs it.
#[cfg(not(target_os = "macos"))]
fn read_list(_working_folder: &Path, _keep_names: bool) -> ListRead {
    ListRead::of_nobody(ReadStatus::Unsupported)
}

/// A listed session counts when the process read shows the same pid as Claude Code, started no
/// later than the session did (a later start is another program that took the pid), and its
/// folder lies in a worktree: the deepest one. A session under Atlas's own agent is never in
/// `sessions`, so it never counts. O(listed × (sessions + worktrees)).
pub(crate) fn joined<'a>(
    listed: impl IntoIterator<Item = &'a ListedSession>,
    sessions: &[SeenSession],
    worktrees: &[(PathBuf, String)],
) -> Vec<(&'a ListedSession, String)> {
    listed
        .into_iter()
        .filter(|entry| still_runs(entry, sessions))
        .filter_map(|entry| Some((entry, worktree_of(&entry.folder, worktrees)?)))
        .collect()
}

fn is_folder_gone(entry: &ListedSession) -> bool {
    matches!(entry.folder.try_exists(), Ok(false))
}

fn still_runs(entry: &ListedSession, sessions: &[SeenSession]) -> bool {
    let mut sessions = sessions.iter();
    let start = sessions.find_map(|(pid, start)| (*pid == entry.pid).then_some(*start)?);
    start.is_some_and(|start| start <= entry.started_at_ms / 1000 + START_SLACK_SECONDS)
}

/// The deepest listed worktree `folder` lies in. O(worktrees).
pub(crate) fn worktree_of(folder: &Path, worktrees: &[(PathBuf, String)]) -> Option<String> {
    let folder = normalize(&folder.to_string_lossy());
    worktrees
        .iter()
        .filter(|(path, _)| folder.starts_with(path))
        .max_by_key(|(path, _)| path.components().count())
        .map(|(_, id)| id.clone())
}

/// Whose files to read: each joined session with an id.
#[cfg(target_os = "macos")]
pub(crate) fn targets<'a>(joined: &'a [(&'a ListedSession, String)]) -> Vec<Target<'a>> {
    joined
        .iter()
        .filter_map(|(entry, worktree_id)| {
            Some(Target {
                key: entry.key.as_ref()?,
                cwd: &entry.folder,
                worktree_id,
            })
        })
        .collect()
}

/// The steps of every joined session and its running subagents, for the step trail.
#[cfg(target_os = "macos")]
fn known_hands(
    joined: &[(&ListedSession, String)],
    follower: &Follower,
) -> Vec<step_trail::KnownHand> {
    joined
        .iter()
        .filter_map(|(entry, _)| Some(follower.known_hands(entry.key.as_ref()?, entry.pid)))
        .flatten()
        .collect()
}

/// The rows of the joined sessions, each with its word now and what its files said at the last read.
#[cfg(target_os = "macos")]
pub(crate) fn rows(
    joined: &[(&ListedSession, String)],
    follower: &Follower,
    word_of: impl Fn(&ListedSession) -> Option<SessionState>,
) -> Vec<SessionRow> {
    joined
        .iter()
        .map(|(entry, worktree_id)| SessionRow {
            worktree_id: worktree_id.clone(),
            pid: entry.pid,
            state: word_of(entry),
            name: entry.name.clone(),
            is_folder_gone: is_folder_gone(entry),
            files: facts_of(entry, joined, follower),
        })
        .collect()
}

/// What a session's files said, with the messages of the sessions on this list alone: any other
/// sender's number stays in Rust, as does one a session that began later took over.
#[cfg(target_os = "macos")]
fn facts_of(
    entry: &ListedSession,
    joined: &[(&ListedSession, String)],
    follower: &Follower,
) -> SessionFacts {
    let facts = entry.key.as_ref().and_then(|key| follower.facts(key));
    let mut facts = facts.cloned().unwrap_or_default();
    facts.heard_from.retain(|heard| {
        heard.from_pid != entry.pid
            && joined.iter().any(|(sender, _)| {
                sender.pid == heard.from_pid && sender.started_at_ms <= heard.at_ms
            })
    });
    facts
}
