use std::path::PathBuf;

use agent_accounts::Refusal as AccountRefusal;
use agent_talk::program::{PlainAgent, TellsItself};
use confined_files::epoch_milliseconds;
use serde::Serialize;
use terminal_host::{BlockedBy, ProgramState};
use uuid::Uuid;

use crate::destination::Makes;
use crate::tasks::{SettingName, SettingsFile};

/// Where the new branch begins: the branch Monitor compares with, as this computer last fetched it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartingPoint {
    /// As Git shows it: `origin/main`, `main`, or a short commit id where no branch is checked out.
    pub name: String,
    pub is_remote: bool,
    pub commit: String,
    /// Milliseconds since 1970, as every time here.
    pub committed_at: i64,
    /// `None` where no fetch of it is recorded.
    pub fetched_at: Option<i64>,
}

/// The branch the person chose to start from is not in the repository, so the task starts from `base`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BaseGone {
    pub branch: String,
    pub base: String,
}

/// A folder the person picked for new tasks, held until Atlas is closed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedPlace {
    pub id: Uuid,
    pub folder: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Preview {
    Would {
        branch: String,
        folder: PathBuf,
        /// Where a new branch begins, or the newest commit of one that is there.
        from: Box<StartingPoint>,
        makes: Makes,
        /// Changed or new files in the worktree the task would go on in. `None` where one is made, or Git
        /// took too long.
        uncommitted: Option<usize>,
        base_gone: Option<BaseGone>,
        /// Whether what the person kept for new tasks could be read. Without it this is Atlas's own way.
        settings_file: SettingsFile,
        /// The settings of this project that are damaged alone, and count as not kept.
        unreadable: Vec<SettingName>,
        left_out: LeftOut,
        /// The sentence Start puts behind the message, where the person leaves it there. None where the
        /// message is empty or a command of the agent, which takes what follows for its own.
        report_request: Option<&'static str>,
        /// The person's shell found no such program when it was asked last. A press asks anew.
        agent_missing: bool,
        /// What stands in the way with this text and this name.
        problem: Option<Refusal>,
    },
    Refused {
        why: Refusal,
    },
}

/// The files Git ignores, which a new folder does not get.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LeftOut {
    IgnoredFiles,
    Nothing,
    /// Git took too long to say.
    Unknown,
}

/// Why nothing was made or changed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Refusal {
    NotSupportedHere,
    NotGranted,
    /// The folder is in no repository, or Git did not answer about it.
    NoRepository,
    /// Its `.git` names a repository that does not know this folder as a checkout of its own.
    NotItsCheckout,
    /// The new folder would lie in the checkout of `repository`, which does not ignore it: there
    /// `git add -A` takes it in and `git clean -ffd` removes it.
    InsideAnother {
        repository: PathBuf,
    },
    /// No new folder can be made in the one the person chose, which is gone, on a disk that is not there,
    /// a link now, or not to be written in; or it lies in the repository `inside`, which does not
    /// ignore it.
    PlaceUnusable {
        folder: PathBuf,
        inside: Option<PathBuf>,
    },
    /// No folder was picked under this id for this project since Atlas was opened.
    PlaceNotPicked,
    NoCommit,
    NameTaken {
        /// A free name like it.
        free: String,
    },
    NameInvalid,
    /// The branch to go on with is not in the repository.
    BranchGone,
    /// It is checked out in `folder`, the project's main checkout or the one the person asked in.
    BranchOpenHere {
        folder: PathBuf,
    },
    /// `task` on the list works in the worktree of this branch.
    BranchHasTask {
        task: Uuid,
    },
    /// Characters, as a person counts them.
    TooLong {
        most: usize,
        count: usize,
    },
    /// Another box is starting the same words in the same repository.
    AlreadyStarting,
    TooManyTerminals {
        most: usize,
    },
    /// No task has this id any more.
    Unknown,
    /// Its folder or its agent is being started.
    Busy,
    /// Claude Code still runs in one of its terminals, paused or not.
    AgentRuns,
    /// Its conversation is open in another app, and two agents would write into one.
    RunsElsewhere,
    TerminalsRun,
    /// The folder is not on the disk.
    FolderGone,
    /// Git lists the work's branch in a worktree at `to`. Claude Code keeps a conversation by its
    /// folder, so it would not find it there.
    FolderMoved {
        to: PathBuf,
    },
    /// Something else stands where the folder was.
    FolderReplaced,
    /// Git never finished the folder, as Atlas or the computer ended meanwhile.
    FolderUnfinished,
    /// See [`Place::Unknown`].
    FolderUnknown,
    /// The version of the rules it is to read cannot be used, so nothing was started. Version 0 is none: the
    /// usual one could not be looked up, or the task reads its folder's rules and a copy still lies there.
    Rules {
        version: u32,
        why: RulesUnusable,
    },
    /// Its account of Claude Code cannot be opened.
    Account {
        why: AccountRefusal,
    },
    /// The person's shell finds no program of the agent they picked.
    NoSuchAgent,
    /// The kept line of the work could not be removed, so the work stays listed.
    LineStays {
        reason: String,
    },
    /// Its folder was cleared away with changes that no commit has, which only its line finds again.
    HoldsFiles,
    /// The disk did not take the change, so nothing changed.
    NotSaved,
    NoTerminal {
        reason: String,
    },
    /// The file that stands for the agent is none Atlas can start it from.
    UnknownProgramFile {
        file: PathBuf,
    },
    /// The person ended the task before its agent opened.
    Ended,
    Quitting,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RulesUnusable {
    /// It was deleted.
    Gone,
    Damaged,
    WrittenByNewerAtlas,
    Unreadable,
    /// A link stands where the copy would lie, or on the way there.
    ThroughLink,
    /// Files lie there that Atlas did not put there.
    PlaceTaken,
    /// Another agent still reads a copy there.
    PlaceInUse,
    /// Somebody wrote in the copy of an earlier run, so it stays with what they wrote.
    CopyChanged,
    /// Settings of the person or the project could not be read, so it is not known which files the agent is
    /// kept from reading.
    SettingsUnread,
    NoRoom,
    NotWritten,
    /// What the person's shell opens for `claude` may not take them: an alias, a function, another program, an
    /// older version, or one on another account's folder.
    OtherProgram,
}

/// What the task is started with at every start.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRules {
    pub version: u32,
    /// Why the last start with them started nothing.
    pub refused: Option<RulesUnusable>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum StartAnswer {
    Started {
        task: StartedTask,
    },
    /// The folder and the branch are ready, and Continue starts the agent in them.
    WithoutAgent {
        task: StartedTask,
        why: UnopenedAgent,
    },
    /// This box was started before, as `task`, which may still be in the making.
    AlreadyStarted {
        task: StartedTask,
    },
    Refused {
        why: Refusal,
    },
    /// Git made no worktree. The phase of `task` says why, and its row stays.
    Failed {
        task: StartedTask,
    },
}

/// What a press on End did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum EndAnswer {
    /// How many programs run on, `None` when the system did not say.
    Over { still_run: Option<usize> },
    /// Its start is being broken off and its agent will not open.
    Stopping,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum UnopenedAgent {
    TooManyTerminals {
        most: usize,
    },
    NoTerminal {
        reason: String,
    },
    /// The file that stands for the agent is none Atlas can start it from.
    UnknownProgramFile {
        file: PathBuf,
    },
    /// The task's account was asked about, and nothing was started.
    Account {
        why: AccountRefusal,
    },
    Ended,
    /// The folder is not the one that was made for the task, as `Continue` would refuse it.
    #[serde(untagged)]
    Folder(Refusal),
}

/// What a failed start made and could not take away without force.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Left {
    pub folder: Option<PathBuf>,
    pub branch: Option<String>,
}

impl Left {
    pub fn is_nothing(&self) -> bool {
        self.folder.is_none() && self.branch.is_none()
    }
}

/// The repository's own set-up did not end well; the folder is good.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetUp {
    pub ended: SetUpEnd,
    /// The last lines it printed, without colours.
    pub said: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SetUpEnd {
    Failed,
    TimedOut,
    /// By the person's End, or by the end of Atlas.
    Stopped,
    /// Another change of this repository did not end in time, so nothing was begun.
    Busy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says one thing of its own, and any of them may hold together"
)]
pub struct StartedTask {
    /// The id its box was opened with.
    pub id: Uuid,
    /// The word that starts its agent in a terminal, for good. Of an [`OtherAgent`] too.
    pub program: &'static str,
    /// The id of its Claude Code session: of the second one where Continue had to go over to it.
    pub session: Uuid,
    /// The top of the repository it was started in.
    pub repository: PathBuf,
    /// The first sentence of what was typed as Atlas keeps it, or the branch.
    pub title: String,
    /// The name the person gave the work.
    pub name: Option<String>,
    pub branch: String,
    pub folder: PathBuf,
    /// The account of Claude Code it runs on for good. `None` for the terminal's own.
    pub account: Option<TaskAccount>,
    /// `None` for Claude Code, which alone has an account, a model, rules and a conversation Atlas hears.
    pub other_agent: Option<OtherAgent>,
    /// The model it is started with. `None` leaves that to the person's own settings.
    pub model: Option<String>,
    /// `None` for the folder's own.
    pub rules: Option<TaskRules>,
    /// The commit the branch began at; after a restart as Git's history of the branch still has it.
    pub commit: Option<String>,
    /// `None` after a restart too.
    pub base_gone: Option<BaseGone>,
    pub started_at: i64,
    pub phase: Phase,
    /// `None` for a work this run of Atlas started.
    pub from_earlier_run: Option<EarlierRun>,
    /// Its agent was open as an earlier Atlas ended. Gone once one is opened again, or the person lets it be.
    pub cut_off: Option<CutOff>,
    /// Where its folder stands. `None` until Git made one; the list has always looked.
    pub place: Option<Place>,
    /// `None` while the folder stands and has everything.
    pub tidied: Option<FolderTidied>,
    /// Whether the work is listed again after a restart of Atlas.
    pub is_kept: bool,
    /// What earlier failed tries of the same box made and could not take away.
    pub left_before: Vec<Left>,
    pub set_up: Option<SetUp>,
    /// In the order they were opened. A plain shell that ended is none any more; an agent's stays,
    /// with what it last showed.
    pub terminals: Vec<TaskTerminal>,
    /// The work's conversation that `session` is not, where it has two.
    pub other_conversation: Option<OtherConversation>,
    /// The person asked for a terminal alone, and no agent was opened since.
    pub is_without_agent: bool,
    /// Whether [`continue_with`](crate::StartedWork::continue_with) would start an agent now.
    pub can_continue: bool,
    /// Whether Continue would send the first message: only while it is known that it never was.
    pub holds_message: bool,
    /// Continue opened Claude Code without the first message, since that may have been sent, and
    /// Claude Code did not go on with the task's first conversation.
    pub conversation_not_found: bool,
    /// The whole first message where Atlas sends it no more by itself: of a failed start, and until a
    /// conversation is known to have begun, where none was found or no agent runs any more.
    pub unsent: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherAgent {
    pub id: String,
    pub name: String,
    /// Whether it says by itself as it ends and asks. Else the person looks.
    pub tells_by_itself: bool,
    /// How its newest terminal was opened in this run of Atlas.
    pub opened: Option<OtherAgentOpened>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherAgentOpened {
    pub at: i64,
    /// Else the person writes what to do in the terminal.
    pub has_words: bool,
}

impl From<&PlainAgent> for OtherAgent {
    fn from(agent: &PlainAgent) -> Self {
        Self {
            id: agent.id.into(),
            name: agent.name.into(),
            tells_by_itself: agent.tells == TellsItself::Whole,
            opened: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskAccount {
    pub id: Uuid,
    /// As the list of accounts has it, or had it last.
    pub name: String,
    pub folder: String,
    /// Without its folder the task cannot go on: its conversation is there.
    pub folder_is_there: bool,
    pub conversation: InTheAccount,
    /// The question before a start whose account opens: while it is asked, and why the last one started
    /// nothing. `None` once an agent was opened.
    pub check: Option<AccountCheck>,
}

/// Whether the account's folder holds the task's conversation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum InTheAccount {
    There,
    /// None is known to have begun, and nothing is refused for it.
    NotSeen,
    /// It began, and the folder that held it has it no more: Claude Code removes those that were not used
    /// for a while. Continue begins a new one.
    Removed,
    /// It began, and this folder was made later. The task cannot go on in it.
    OtherFolder,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum AccountCheck {
    /// End stops it, and with it the start.
    Running,
    Refused {
        why: AccountRefusal,
    },
}

/// How far the start of a work came before the Atlas that began it was closed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EarlierRun {
    /// Claude Code may have begun its conversation.
    AgentOpened,
    /// It never had the message, and the set-up may be unfinished.
    NoAgentOpened,
}

/// What the agent of a task did as an earlier Atlas ended, with no agent opened since.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CutOff {
    /// A turn of it was under way.
    AtWork,
    /// It waited for the person's next message.
    AtRest,
}

/// Each is what Git and the disk say now, whatever was kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Place {
    There,
    Gone {
        /// The branch with its commits is still in the repository.
        branch_is_there: bool,
    },
    /// Git lists the work's branch in a worktree at `to`.
    Moved {
        to: PathBuf,
    },
    /// Something else stands at the folder's path.
    NotItsCheckout,
    /// Git was cut off while it wrote the files.
    Unfinished,
    /// Nothing is known for certain: Git's list could not be read whole, or holds a worktree without the
    /// branch that may be this one.
    Unknown,
    /// The repository is not where it was, or cannot be read: moved, removed, or on a disk that is
    /// not there.
    RepositoryNotFound,
    /// The person took the repository off Atlas's folders, so nothing is asked about it.
    NotGranted,
}

/// The person had the folder cleared away, and one press makes it again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderTidied {
    pub at: i64,
    /// Changed and new files that Git holds until then.
    pub files: usize,
    /// What Git holds them under, for a person or their agent to get them by where a press cannot.
    pub name: String,
}

/// A conversation of the work that Continue does not go on with now. `claude --resume <session>` in
/// the work's folder opens it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OtherConversation {
    pub session: Uuid,
    /// An answer was seen in it, in this run of Atlas. Without that it may be empty or never begun.
    pub has_begun: bool,
}

/// A kept line that cannot be shown. The work's folder and branch are as they were.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LostLine {
    /// What [`take_off`](crate::StartedWork::take_off) takes to remove a damaged one. `None` where no
    /// line could be looked for.
    pub id: Option<Uuid>,
    pub why: WhyLost,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WhyLost {
    Damaged,
    /// It is kept for that Atlas and removed by no other.
    WrittenByNewerAtlas,
    /// The system did not hand it over.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Phase {
    Making,
    Ready,
    /// Git made no worktree; `said` is the end of what it printed.
    Failed {
        ended: SetUpEnd,
        said: Vec<String>,
        left: Left,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskTerminal {
    pub id: String,
    pub kind: TerminalKind,
    pub is_running: bool,
    /// What the terminal's own agent does; `None` in a plain shell.
    pub agent: Option<Agent>,
    /// What an [`OtherAgent`] says of itself; `None` of any other.
    pub told: Option<ToldByAgent>,
    /// Claude Code knew no conversation to go on with and was begun anew.
    #[serde(skip)]
    pub(crate) began_anew: bool,
    /// It went over to the task's spare conversation.
    #[serde(skip)]
    pub(crate) is_spare: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TerminalKind {
    Shell,
    Agent,
}

/// Read from what the agent draws, so a program it runs can forge it. It words a row, and ends the offer to
/// send the first message again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToldByAgent {
    /// `None` where it says nothing, which is neither at work nor done.
    pub state: Option<ToldState>,
    pub since: Option<i64>,
    /// When its terminal last drew anything.
    pub drew_at: Option<i64>,
    /// It waited for a sign-in once, whatever it said after.
    #[serde(skip)]
    pub(crate) asked_to_sign_in: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ToldState {
    Idle,
    Working,
    Done,
    WaitsForLeave,
    WaitsForAnswer,
    WaitsForSignIn,
    /// It does not say for what.
    Waits,
    Failed,
}

impl From<terminal_host::ToldByAgent> for ToldByAgent {
    fn from(told: terminal_host::ToldByAgent) -> Self {
        let state = told.state.map(|state| match state {
            ProgramState::Idle => ToldState::Idle,
            ProgramState::Working => ToldState::Working,
            ProgramState::Done => ToldState::Done,
            ProgramState::Error => ToldState::Failed,
            ProgramState::Blocked(None) => ToldState::Waits,
            ProgramState::Blocked(Some(BlockedBy::Permission)) => ToldState::WaitsForLeave,
            ProgramState::Blocked(Some(BlockedBy::Question)) => ToldState::WaitsForAnswer,
            ProgramState::Blocked(Some(BlockedBy::SignIn)) => ToldState::WaitsForSignIn,
        });
        Self {
            state,
            since: told.since.map(epoch_milliseconds),
            drew_at: told.drew_at.map(epoch_milliseconds),
            asked_to_sign_in: told.asked_to_sign_in,
        }
    }
}

/// Read from marks a program can forge. It words a row, and decides whether the person's next
/// Continue passes the first message; nothing starts or is sent by it alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Agent {
    /// The person's shell is still reading its own files.
    Starting,
    /// Also while it asks whether to trust the folder.
    Running,
    /// Put aside with Ctrl+Z; it goes on when its shell is left.
    Paused,
    /// The person's shell knows no `claude`.
    NotFound,
    /// It knows one that may not take the rules the task is to read, and none was started.
    TakesNoOtherRules,
    Ended {
        status: u8,
    },
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn a_task() -> StartedTask {
        StartedTask {
            id: Uuid::nil(),
            program: "claude",
            session: Uuid::max(),
            repository: "/shop".into(),
            title: "fix".into(),
            name: Some("Login".into()),
            branch: "fix".into(),
            folder: "/shop-worktrees/fix".into(),
            account: Some(TaskAccount {
                id: Uuid::nil(),
                name: "Work".into(),
                folder: "/of/work".into(),
                folder_is_there: false,
                conversation: InTheAccount::NotSeen,
                check: Some(AccountCheck::Refused {
                    why: AccountRefusal::NotKnown,
                }),
            }),
            other_agent: None,
            model: Some("opus".into()),
            rules: Some(TaskRules {
                version: 2,
                refused: Some(RulesUnusable::NoRoom),
            }),
            commit: None,
            base_gone: Some(BaseGone {
                branch: "develop".into(),
                base: "main".into(),
            }),
            started_at: 1,
            place: Some(Place::Gone {
                branch_is_there: true,
            }),
            from_earlier_run: Some(EarlierRun::NoAgentOpened),
            cut_off: Some(CutOff::AtWork),
            tidied: None,
            is_kept: true,
            other_conversation: Some(OtherConversation {
                session: Uuid::nil(),
                has_begun: false,
            }),
            phase: Phase::Failed {
                ended: SetUpEnd::Stopped,
                said: vec!["fatal".into()],
                left: Left {
                    folder: None,
                    branch: Some("fix".into()),
                },
            },
            left_before: vec![Left::default()],
            set_up: Some(SetUp {
                ended: SetUpEnd::TimedOut,
                said: vec!["last".into()],
            }),
            terminals: vec![TaskTerminal {
                id: "t".into(),
                kind: TerminalKind::Agent,
                is_running: true,
                agent: Some(Agent::Ended { status: 1 }),
                told: None,
                began_anew: true,
                is_spare: false,
            }],
            is_without_agent: true,
            can_continue: false,
            holds_message: true,
            conversation_not_found: false,
            unsent: Some("fix it".into()),
        }
    }

    fn a_task_as_told() -> serde_json::Value {
        json!({
            "id": "00000000-0000-0000-0000-000000000000",
            "program": "claude",
            "session": "ffffffff-ffff-ffff-ffff-ffffffffffff",
            "repository": "/shop",
            "title": "fix",
            "tidied": null,
            "name": "Login",
            "branch": "fix",
            "folder": "/shop-worktrees/fix",
            "account": {
                "id": "00000000-0000-0000-0000-000000000000",
                "name": "Work",
                "folder": "/of/work",
                "folderIsThere": false,
                "conversation": "notSeen",
                "check": { "is": "refused", "why": { "is": "notKnown" } },
            },
            "otherAgent": null,
            "model": "opus",
            "rules": { "version": 2, "refused": "noRoom" },
            "commit": null,
            "baseGone": { "branch": "develop", "base": "main" },
            "startedAt": 1,
            "place": { "is": "gone", "branchIsThere": true },
            "fromEarlierRun": "noAgentOpened",
            "cutOff": "atWork",
            "isKept": true,
            "otherConversation": {
                "session": "00000000-0000-0000-0000-000000000000",
                "hasBegun": false,
            },
            "phase": {
                "is": "failed",
                "ended": "stopped",
                "said": ["fatal"],
                "left": { "folder": null, "branch": "fix" },
            },
            "leftBefore": [{ "folder": null, "branch": null }],
            "setUp": { "ended": "timedOut", "said": ["last"] },
            "terminals": [{
                "id": "t",
                "kind": "agent",
                "isRunning": true,
                "agent": { "is": "ended", "status": 1 },
                "told": null,
            }],
            "isWithoutAgent": true,
            "canContinue": false,
            "holdsMessage": true,
            "conversationNotFound": false,
            "unsent": "fix it",
        })
    }

    /// The page's types are `src/shared/lib/started-work/started-work-link.ts`.
    #[test]
    fn the_page_reads_these_names() {
        let answer = StartAnswer::WithoutAgent {
            task: a_task(),
            why: UnopenedAgent::TooManyTerminals { most: 12 },
        };
        let told = json!({
            "is": "withoutAgent",
            "why": { "is": "tooManyTerminals", "most": 12 },
            "task": a_task_as_told(),
        });
        assert_eq!(serde_json::to_value(answer).unwrap(), told);

        let preview = Preview::Would {
            branch: "fix".into(),
            folder: "/f".into(),
            from: Box::new(StartingPoint {
                name: "main".into(),
                is_remote: false,
                commit: "c".into(),
                committed_at: 1,
                fetched_at: None,
            }),
            makes: Makes::FollowingBranchAndWorktree,
            uncommitted: Some(2),
            base_gone: None,
            settings_file: SettingsFile::Read,
            unreadable: vec![SettingName::StartingPoint],
            left_out: LeftOut::IgnoredFiles,
            report_request: Some("tell"),
            agent_missing: false,
            problem: Some(Refusal::TooLong { most: 1, count: 2 }),
        };
        let told = json!({
            "is": "would",
            "branch": "fix",
            "folder": "/f",
            "from": { "name": "main", "isRemote": false, "commit": "c", "committedAt": 1, "fetchedAt": null },
            "makes": "followingBranchAndWorktree",
            "uncommitted": 2,
            "baseGone": null,
            "settingsFile": "read",
            "unreadable": ["starting-point"],
            "leftOut": "ignoredFiles",
            "reportRequest": "tell",
            "agentMissing": false,
            "problem": { "is": "tooLong", "most": 1, "count": 2 },
        });
        assert_eq!(serde_json::to_value(preview).unwrap(), told);
        let why = Refusal::PlaceUnusable {
            folder: "/trees".into(),
            inside: None,
        };
        assert_eq!(
            serde_json::to_value(why).unwrap(),
            json!({ "is": "placeUnusable", "folder": "/trees", "inside": null })
        );
        let why = Refusal::Account {
            why: AccountRefusal::FolderGone,
        };
        assert_eq!(
            serde_json::to_value(why).unwrap(),
            json!({ "is": "account", "why": { "is": "folderGone" } })
        );
        let refused = |why| serde_json::to_value(StartAnswer::Refused { why }).unwrap();
        let why = Refusal::NotSupportedHere;
        assert_eq!(
            refused(why),
            json!({ "is": "refused", "why": { "is": "notSupportedHere" } })
        );
    }

    #[test]
    fn the_page_reads_what_end_did() {
        assert_eq!(
            [
                serde_json::to_value(EndAnswer::Over { still_run: Some(1) }).unwrap(),
                serde_json::to_value(EndAnswer::Stopping).unwrap(),
            ],
            [
                json!({ "is": "over", "stillRun": 1 }),
                json!({ "is": "stopping" })
            ]
        );
    }
}
