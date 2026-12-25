use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::step_trail::{self, StepTrailRead};
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

/// From memory alone. `None` until the steps read is on.
pub(crate) struct WorkStatusStepTrail;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusStepTrailInput {
    pub(crate) repository_path: AskedRepository,
    /// The serial of the answer the page holds.
    pub(crate) since: Option<u64>,
}

impl Operation for WorkStatusStepTrail {
    const NAME: &'static str = "work_status_step_trail";
    const SUMMARY: &'static str = "The steps of the last 15 minutes that started or changed since the answer the page holds, for every session and subagent.";
}

impl Fetch for WorkStatusStepTrail {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusStepTrailInput;
    type Output = Option<StepTrailRead>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusStepTrailInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusStepTrail> for Running {
    fn fetch(
        &self,
        input: WorkStatusStepTrailInput,
        _: &Budget,
    ) -> Result<Option<StepTrailRead>, Halt<Infallible>> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| step_trail::read(&root, input.since)))
    }
}
