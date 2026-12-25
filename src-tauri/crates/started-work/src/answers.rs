use std::path::PathBuf;

use serde::Serialize;
use uuid::Uuid;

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Preview {
    Would {
        branch: String,
        folder: PathBuf,
        from: StartingPoint,
        left_out: LeftOut,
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
    NoCommit,
    NameTaken {
        /// A free name like it.
        free: String,
    },
    NameInvalid,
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
    /// No task of this run has this id any more.
    Unknown,
    /// Its folder or its agent is being started.
    Busy,
    /// Claude Code still runs in one of its terminals, paused or not.
    AgentRuns,
    TerminalsRun,
    /// Git lists no such folder any more.
    FolderGone,
    /// The disk did not take the change, so nothing changed.
    NotSaved,
    NoTerminal {
        reason: String,
    },
    /// The person ended the task before its agent opened.
    Ended,
    Quitting,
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
    TooManyTerminals { most: usize },
    NoTerminal { reason: String },
    Ended,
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
pub struct StartedTask {
    /// The id its box was opened with.
    pub id: Uuid,
    /// The id of its Claude Code session: of the second one where Continue had to go over to it.
    pub session: Uuid,
    /// The top of the repository it was started in.
    pub repository: PathBuf,
    /// The first line of what was typed; of a task that came back, the few words that were kept of it.
    pub title: String,
    /// The name the person gave it.
    pub name: Option<String>,
    pub branch: String,
    pub folder: PathBuf,
    /// The commit the branch began at, unless Git no longer says so.
    pub commit: Option<String>,
    pub started_at: i64,
    pub phase: Phase,
    /// What earlier failed tries of the same box made and could not take away.
    pub left_before: Vec<Left>,
    pub set_up: Option<SetUp>,
    /// In the order they were opened. A plain shell that ended is none any more; an agent's stays,
    /// with what it last showed.
    pub terminals: Vec<TaskTerminal>,
    /// Whether [`continue_task`](crate::StartedWork::continue_task) would start an agent now.
    pub can_continue: bool,
    /// Whether Continue would send the first message: only while it is known that it never was.
    pub holds_message: bool,
    pub conversation: ConversationState,
    /// The whole first message where Atlas sends it no more by itself: of a failed start, and of a
    /// conversation that was not found and is not known to have begun.
    pub unsent: Option<String>,
}

/// What a person has to know of a task's conversation before they go on with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ConversationState {
    Usual,
    /// Continue opened Claude Code without the first message, since that may have been sent, and
    /// Claude Code did not go on with the task's first conversation.
    NotFound,
    /// An earlier Atlas ended before any agent was opened here: the set-up may be unfinished, and the
    /// message is gone.
    NeverBegan,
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
    /// What the terminal's own Claude Code does; `None` in a plain shell.
    pub agent: Option<Agent>,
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
    Claude,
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
    Ended {
        status: u8,
    },
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn full_task() -> StartedTask {
        StartedTask {
            id: Uuid::nil(),
            session: Uuid::max(),
            repository: "/shop".into(),
            title: "fix".into(),
            name: Some("mine".into()),
            branch: "fix".into(),
            folder: "/shop-worktrees/fix".into(),
            commit: Some("c".into()),
            started_at: 1,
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
                kind: TerminalKind::Claude,
                is_running: true,
                agent: Some(Agent::Ended { status: 1 }),
                began_anew: true,
                is_spare: false,
            }],
            can_continue: false,
            holds_message: true,
            conversation: ConversationState::NeverBegan,
            unsent: Some("fix it".into()),
        }
    }

    /// The page's types are `src/shared/lib/started-work/started-work-link.ts`.
    #[test]
    fn the_page_reads_these_names() {
        let answer = StartAnswer::WithoutAgent {
            task: full_task(),
            why: UnopenedAgent::TooManyTerminals { most: 12 },
        };
        let told = json!({
            "is": "withoutAgent",
            "why": { "is": "tooManyTerminals", "most": 12 },
            "task": {
                "id": "00000000-0000-0000-0000-000000000000",
                "session": "ffffffff-ffff-ffff-ffff-ffffffffffff",
                "repository": "/shop",
                "title": "fix",
                "name": "mine",
                "branch": "fix",
                "folder": "/shop-worktrees/fix",
                "commit": "c",
                "startedAt": 1,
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
                    "kind": "claude",
                    "isRunning": true,
                    "agent": { "is": "ended", "status": 1 },
                }],
                "canContinue": false,
                "holdsMessage": true,
                "conversation": "neverBegan",
                "unsent": "fix it",
            },
        });
        assert_eq!(serde_json::to_value(answer).unwrap(), told);

        let preview = Preview::Would {
            branch: "fix".into(),
            folder: "/f".into(),
            from: StartingPoint {
                name: "main".into(),
                is_remote: false,
                commit: "c".into(),
                committed_at: 1,
                fetched_at: None,
            },
            left_out: LeftOut::IgnoredFiles,
            problem: Some(Refusal::TooLong { most: 1, count: 2 }),
        };
        let told = json!({
            "is": "would",
            "branch": "fix",
            "folder": "/f",
            "from": { "name": "main", "isRemote": false, "commit": "c", "committedAt": 1, "fetchedAt": null },
            "leftOut": "ignoredFiles",
            "problem": { "is": "tooLong", "most": 1, "count": 2 },
        });
        assert_eq!(serde_json::to_value(preview).unwrap(), told);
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
