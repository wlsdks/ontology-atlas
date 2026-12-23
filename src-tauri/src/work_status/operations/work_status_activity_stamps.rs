use std::collections::BTreeMap;
use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::activity::activity_stamps;
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;

/// One stamp per worktree from stats of its `HEAD`, `index` and reflog; the page reads a
/// worktree's activity again only when its stamp moves or on its beat. Spawns no process.
pub(crate) struct WorkStatusActivityStamps;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusActivityStampsInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusActivityStamps {
    const NAME: &'static str = "work_status_activity_stamps";
}

impl Fetch for WorkStatusActivityStamps {
    type Input = WorkStatusActivityStampsInput;
    type Output = Option<BTreeMap<String, String>>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusActivityStamps> for Running {
    fn fetch(
        &self,
        input: WorkStatusActivityStampsInput,
    ) -> Result<Option<BTreeMap<String, String>>, Infallible> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| activity_stamps(&root)))
    }
}
