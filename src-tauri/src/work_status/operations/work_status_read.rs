use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Reading};
use serde::{Deserialize, Serialize};

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;
use crate::work_status::unread::Unread;
use crate::work_status::worktrees::{self, WorktreeRow};
use crate::work_status::{agent_processes, load, pids_of};

pub(crate) struct WorkStatusRead;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusReadInput {
    pub(crate) repository_path: AskedRepository,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SnapshotStatus {
    Ready,
    #[serde(untagged)]
    Unread(Unread),
}

#[derive(Debug, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct WorkStatusSnapshot {
    status: SnapshotStatus,
    /// The repository's top folder; the page watches it through `work_status_fingerprint`.
    root: String,
    /// `owner/name` from `origin` when it has that shape, else the folder name.
    repository: String,
    /// The remote host without user information, when `origin` names one.
    host: Option<String>,
    /// The branch merged rows are measured against.
    base_branch: Option<String>,
    /// Whether each worktree's `agentProcesses` is a read or this system has no way to read them,
    /// in which case an empty list does not mean no agent works there.
    agent_processes_read: Reading,
    /// Whether this system has a load source, told whether or not load is switched on.
    load_read: Reading,
    worktrees: Vec<WorktreeRow>,
    /// `false` when Git was late for a part, which its rows leave unknown: the next ask reads that
    /// part alone.
    whole: bool,
}

impl WorkStatusSnapshot {
    pub(super) fn unread(why: Unread) -> Self {
        Self {
            status: SnapshotStatus::Unread(why),
            root: String::new(),
            repository: String::new(),
            host: None,
            base_branch: None,
            agent_processes_read: agent_processes::source_reading(),
            load_read: load::source_reading(),
            worktrees: vec![],
            whole: true,
        }
    }
}

impl Operation for WorkStatusRead {
    const NAME: &'static str = "work_status_read";
    const SUMMARY: &'static str = "Which agent session holds which worktree of a repository, and how each worktree stands against the base branch.";
}

impl Fetch for WorkStatusRead {
    const DEADLINE: Duration = Duration::from_secs(30);
    type Input = WorkStatusReadInput;
    type Output = WorkStatusSnapshot;
    type Failure = Infallible;

    fn subject(input: &WorkStatusReadInput) -> Option<&str> {
        Some(input.repository_path.as_asked())
    }
}

impl Fetches<WorkStatusRead> for Running {
    fn fetch(
        &self,
        input: WorkStatusReadInput,
        budget: &Budget,
    ) -> Result<WorkStatusSnapshot, Halt<Infallible>> {
        let read = || {
            let root = input.repository_path.granted().map_err(Halt::Refused)?;
            let agents = self.agent_roots();
            let outside = self.agents_outside(&pids_of(&agents), budget)?;
            let (processes, processes_read) = agent_processes::on_the_board(outside);
            let read = worktrees::read_repository(&root, &agents, &processes, budget)?;
            Ok(WorkStatusSnapshot {
                status: SnapshotStatus::Ready,
                root: read.root.to_string_lossy().into_owned(),
                repository: read.repository,
                host: read.host,
                base_branch: read.base_branch,
                agent_processes_read: processes_read,
                load_read: load::source_reading(),
                worktrees: read.rows,
                whole: read.is_whole,
            })
        };
        match read() {
            Err(Halt::Refused(why)) => Ok(WorkStatusSnapshot::unread(why)),
            Err(Halt::Late) => Err(Halt::Late),
            Ok(snapshot) => Ok(snapshot),
        }
    }
}
