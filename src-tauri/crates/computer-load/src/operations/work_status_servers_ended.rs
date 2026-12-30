use std::convert::Infallible;
use std::time::Duration;

use agents_at_work::asked_repository::AskedRepository;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::load::servers_ended::ServerEnded;
use crate::load::shown::places_of;
use crate::this_computer::ThisComputer;

/// It reads no process: ask it after an answer of `work_status_load`, whose readings it compares.
pub(crate) struct WorkStatusServersEnded;

#[wire(input)]
pub(crate) struct WorkStatusServersEndedInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusServersEnded {
    const NAME: &'static str = "work_status_servers_ended";
    const SUMMARY: &'static str = "The last five servers of the repository's worktrees that ended since Atlas started, the newest first.";
}

impl Fetch for WorkStatusServersEnded {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusServersEndedInput;
    type Output = Vec<ServerEnded>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusServersEndedInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusServersEnded> for ThisComputer {
    fn fetch(
        &self,
        input: WorkStatusServersEndedInput,
        _: &Budget,
    ) -> Result<Vec<ServerEnded>, Halt<Infallible>> {
        let Ok(root) = input.repository_path.granted() else {
            return Ok(Vec::new());
        };
        let worktrees = places_of(&root);
        let home = machine_calls::home::home_folder();
        Ok(self.servers_ended().of(&worktrees, home.as_deref()))
    }
}
