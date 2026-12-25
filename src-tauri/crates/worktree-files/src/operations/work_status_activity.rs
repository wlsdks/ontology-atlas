use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::activity::{WorktreeActivity, read_activity};
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

/// One worktree is read at a time; `None` while another read runs. What its commits say is kept until
/// one of them or the base moves.
pub(crate) struct WorkStatusActivity;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusActivityInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) worktree_id: String,
    pub(crate) base_branch: Option<String>,
}

impl Operation for WorkStatusActivity {
    const NAME: &'static str = "work_status_activity";
    const SUMMARY: &'static str = "What one worktree is doing: its newest commits beyond the base branch, its uncommitted files, and how far it stands from the base and from its remotes.";
}

impl Fetch for WorkStatusActivity {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusActivityInput;
    type Output = Option<WorktreeActivity>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusActivityInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusActivity> for Running {
    fn fetch(
        &self,
        input: WorkStatusActivityInput,
        budget: &Budget,
    ) -> Result<Option<WorktreeActivity>, Halt<Infallible>> {
        let Ok(root) = input.repository_path.granted() else {
            return Ok(None);
        };
        let base_branch = input.base_branch.as_deref();
        Ok(read_activity(
            &root,
            &input.worktree_id,
            base_branch,
            &self.indexes,
            budget,
        )?)
    }
}
