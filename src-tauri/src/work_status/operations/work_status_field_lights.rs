use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::field::{self, FieldLightsRead};
use crate::work_status::running::Running;

/// The files sessions opened or left uncommitted that changed since the answer the page holds, on
/// the dots of one field; a join in memory.
pub(crate) struct WorkStatusFieldLights;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusFieldLightsInput {
    pub(crate) repository_path: AskedRepository,
    /// The field the page draws.
    pub(crate) generation: u64,
    /// The serial of the answer the page holds.
    pub(crate) since: Option<u64>,
}

impl Operation for WorkStatusFieldLights {
    const NAME: &'static str = "work_status_field_lights";
}

impl Fetch for WorkStatusFieldLights {
    type Input = WorkStatusFieldLightsInput;
    type Output = Option<FieldLightsRead>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusFieldLights> for Running {
    fn fetch(
        &self,
        input: WorkStatusFieldLightsInput,
    ) -> Result<Option<FieldLightsRead>, Infallible> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| field::lights(&root, input.generation, input.since)))
    }
}
