use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::work_status::agent_processes::of_now;
use crate::work_status::agent_sessions::{Folders, SessionsRead, list_is_on, sessions_read};
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;

/// One `claude agents --json` every ten seconds, or a second after a Claude Code process appears or
/// ends, with no network; `None` while one runs, and until the person's choice to read it is here.
pub(crate) struct WorkStatusAgentSessions;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusAgentSessionsInput {
    /// None asks for the started tasks alone, where the page has no repository to read.
    pub(crate) repository_path: Option<AskedRepository>,
    /// The serial of the answer the page holds, a plain integer and nothing else: an answer that
    /// has not changed since comes without rows.
    pub(crate) read_serial: Option<u64>,
    /// True only from Running: with the steps read on, the rows carry each agent's steps, read
    /// every 5 s; any other ask drops them.
    pub(crate) steps: bool,
}

impl Operation for WorkStatusAgentSessions {
    const NAME: &'static str = "work_status_agent_sessions";
    const SUMMARY: &'static str = "What each Claude Code session in the repository's worktrees, or in the folder of a task Atlas started whose terminal is open here, says of itself (waiting, working or done), and how the last read of the list went.";
}

impl Fetch for WorkStatusAgentSessions {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusAgentSessionsInput;
    type Output = Option<SessionsRead>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusAgentSessionsInput) -> Option<Subject> {
        input.repository_path.as_ref().map(AskedRepository::subject)
    }
}

impl Fetches<WorkStatusAgentSessions> for Running {
    fn fetch(
        &self,
        input: WorkStatusAgentSessionsInput,
        budget: &Budget,
    ) -> Result<Option<SessionsRead>, Halt<Infallible>> {
        let root = match input.repository_path.map(|asked| asked.granted()) {
            Some(Ok(root)) => Some(root),
            Some(Err(_)) => return Ok(None),
            None => None,
        };
        if !list_is_on() {
            return Ok(None);
        }
        let agents = of_now(self.agents_outside(&self.agent_pids(), budget)?);
        let folders = Folders {
            root,
            tasks: self.open_task_folders(),
        };
        let read = || {
            sessions_read(
                &folders,
                agents.as_deref(),
                self.data_folder.as_deref()?,
                input.read_serial,
                input.steps,
            )
        };
        Ok(read())
    }
}
