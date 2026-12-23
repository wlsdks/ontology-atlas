use std::collections::BTreeMap;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation};
use serde::Deserialize;

use crate::work_status::activity::activity_stamps;
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;

/// Spawns no process. The page reads a worktree's activity again only when its stamp moves or on its
/// beat.
pub(crate) struct WorkStatusActivityStamps;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusActivityStampsInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusActivityStamps {
    const NAME: &'static str = "work_status_activity_stamps";
    const SUMMARY: &'static str =
        "A stamp for each worktree that moves when it commits, switches branch or stages a change.";
}

impl Fetch for WorkStatusActivityStamps {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusActivityStampsInput;
    type Output = Option<BTreeMap<String, String>>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusActivityStampsInput) -> Option<&str> {
        Some(input.repository_path.as_asked())
    }
}

impl Fetches<WorkStatusActivityStamps> for Running {
    fn fetch(
        &self,
        input: WorkStatusActivityStampsInput,
        _: &Budget,
    ) -> Result<Option<BTreeMap<String, String>>, Halt<Infallible>> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| activity_stamps(&root)))
    }
}
