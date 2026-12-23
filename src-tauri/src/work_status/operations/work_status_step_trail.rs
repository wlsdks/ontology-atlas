use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::running::Running;
use crate::work_status::step_trail::{self, StepTrailRead};

/// The steps of the last 15 minutes that started or changed, for every session and subagent; from
/// memory alone. `None` while the steps read is off.
pub(crate) struct WorkStatusStepTrail;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusStepTrailInput {
    pub(crate) repository_path: AskedRepository,
    /// The serial of the answer the page holds.
    pub(crate) since: Option<u64>,
}

impl Operation for WorkStatusStepTrail {
    const NAME: &'static str = "work_status_step_trail";
}

impl Fetch for WorkStatusStepTrail {
    type Input = WorkStatusStepTrailInput;
    type Output = Option<StepTrailRead>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusStepTrail> for Running {
    fn fetch(&self, input: WorkStatusStepTrailInput) -> Result<Option<StepTrailRead>, Infallible> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| step_trail::read(&root, input.since)))
    }
}
