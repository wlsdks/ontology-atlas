use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::activity::{WorktreeActivity, read_activity};
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;

/// What one worktree is doing: its newest commit subjects beyond the base branch and its
/// uncommitted files. Two `git` processes, one read at a time.
pub(crate) struct WorkStatusActivity;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusActivityInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) worktree_id: String,
    pub(crate) base_branch: Option<String>,
}

impl Operation for WorkStatusActivity {
    const NAME: &'static str = "work_status_activity";
}

impl Fetch for WorkStatusActivity {
    type Input = WorkStatusActivityInput;
    type Output = Option<WorktreeActivity>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusActivity> for Running {
    fn fetch(
        &self,
        input: WorkStatusActivityInput,
    ) -> Result<Option<WorktreeActivity>, Infallible> {
        Ok(input.repository_path.granted().ok().and_then(|root| {
            read_activity(&root, &input.worktree_id, input.base_branch.as_deref())
        }))
    }
}
