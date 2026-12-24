use std::collections::BTreeMap;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::work_status::activity::stamps::activity_stamps;
use crate::work_status::asked_repository::{AskedBranch, AskedRepository};
use crate::work_status::running::Running;

/// Spawns no process. The page reads a worktree's activity again only when its stamp moves or on its
/// beat.
pub(crate) struct WorkStatusActivityStamps;

#[wire(input)]
pub(crate) struct WorkStatusActivityStampsInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) base_branch: Option<AskedBranch>,
}

impl Operation for WorkStatusActivityStamps {
    const NAME: &'static str = "work_status_activity_stamps";
    const SUMMARY: &'static str =
        "A stamp for each worktree that moves when it commits, switches branch or stages a change, when its branch is pushed and when the base moves.";
}

impl Fetch for WorkStatusActivityStamps {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusActivityStampsInput;
    type Output = Option<BTreeMap<String, String>>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusActivityStampsInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusActivityStamps> for Running {
    fn fetch(
        &self,
        input: WorkStatusActivityStampsInput,
        _: &Budget,
    ) -> Result<Option<BTreeMap<String, String>>, Halt<Infallible>> {
        let base_branch = input.base_branch.as_ref().map(AskedBranch::named);
        let root = input.repository_path.granted().ok();
        Ok(root.and_then(|root| activity_stamps(&root, base_branch)))
    }
}
