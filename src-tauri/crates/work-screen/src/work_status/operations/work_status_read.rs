use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Reading, Subject, wire};
use serde::Serialize;

use crate::work_status::worktrees::{self, WorktreeRow};
use agents_at_work::agent_processes;
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;
use agents_at_work::unread::Unread;
use computer_load::load;

pub(crate) struct WorkStatusRead;

#[wire(input)]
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
    /// Whether any remote is set, so that work can be pushed; `None` where that was not read.
    has_remote: Option<bool>,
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
            has_remote: None,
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

    fn subject(input: &WorkStatusReadInput) -> Option<Subject> {
        Some(input.repository_path.subject())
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
            let (agents, processes_read) = agent_processes::on_the_board(self.agents(budget)?);
            let read = worktrees::read_repository(&root, &agents, budget)?;
            Ok(WorkStatusSnapshot {
                status: SnapshotStatus::Ready,
                root: read.root.to_string_lossy().into_owned(),
                repository: read.repository,
                host: read.host,
                has_remote: read.has_remote,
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

#[cfg(test)]
#[path = "work_status_read_tests.rs"]
mod tests;
