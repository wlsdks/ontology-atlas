use std::convert::Infallible;
use std::time::Duration;

use agents_at_work::asked_repository::AskedRepository;
use atlas_contract::{Budget, Fetch, Fetches, Halt, List, Operation, Text, wire};
use confined_files::repository_folder;
use machine_calls::free_port;

use crate::next_ports::NextPort;
use crate::this_computer::ThisComputer;

/// Of a worktree, which Git names after a folder.
const LONGEST_ID: usize = 1_024;

/// It tries ports as `work_status_ports_free` does.
pub(crate) struct WorkStatusPortsNext;

#[wire(input)]
pub(crate) struct WorkStatusPortsNextInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) worktree_ids: List<Text<LONGEST_ID>, 1_000>,
}

impl Operation for WorkStatusPortsNext {
    const NAME: &'static str = "work_status_ports_next";
    const SUMMARY: &'static str = "A free port for the next server of each asked worktree, no two alike and each the same while it stays free.";
}

impl Fetch for WorkStatusPortsNext {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusPortsNextInput;
    type Output = Vec<NextPort>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusPortsNext> for ThisComputer {
    fn fetch(
        &self,
        input: WorkStatusPortsNextInput,
        _: &Budget,
    ) -> Result<Vec<NextPort>, Halt<Infallible>> {
        let Ok(root) = input.repository_path.granted() else {
            return Ok(Vec::new());
        };
        let ids = input.worktree_ids.as_slice().iter();
        let ids: Vec<&str> = ids.map(Text::as_str).collect();
        let repository = repository_folder(&root);
        Ok(self.next_ports().of(&repository, &ids, free_port::state))
    }
}
