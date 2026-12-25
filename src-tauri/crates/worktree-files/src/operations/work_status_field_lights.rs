use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use agents_at_work::asked_repository::AskedRepository;
use crate::field::{self, FieldLightsRead};
use agents_at_work::running::Running;

/// A join in memory, after one `git ls-files` for each worktree whose list is due.
pub(crate) struct WorkStatusFieldLights;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusFieldLightsInput {
    pub(crate) repository_path: AskedRepository,
    /// The field the page draws.
    pub(crate) generation: u64,
    /// The serial of the answer the page holds.
    pub(crate) since: Option<u64>,
}

impl Operation for WorkStatusFieldLights {
    const NAME: &'static str = "work_status_field_lights";
    const SUMMARY: &'static str = "The files of one field that a session opened or left uncommitted, each on its dot, as far as they changed since the answer the page holds.";
}

impl Fetch for WorkStatusFieldLights {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusFieldLightsInput;
    type Output = Option<FieldLightsRead>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFieldLightsInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusFieldLights> for Running {
    fn fetch(
        &self,
        input: WorkStatusFieldLightsInput,
        budget: &Budget,
    ) -> Result<Option<FieldLightsRead>, Halt<Infallible>> {
        let Ok(root) = input.repository_path.granted() else {
            return Ok(None);
        };
        Ok(field::lights(&root, input.generation, input.since, budget)?)
    }
}
