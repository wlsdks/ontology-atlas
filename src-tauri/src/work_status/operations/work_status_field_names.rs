use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::field;
use crate::work_status::running::Running;

/// The names of the files one dot of a field stands for, 8 at most.
pub(crate) struct WorkStatusFieldNames;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusFieldNamesInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) generation: u64,
    pub(crate) dot: u32,
}

impl Operation for WorkStatusFieldNames {
    const NAME: &'static str = "work_status_field_names";
}

impl Fetch for WorkStatusFieldNames {
    type Input = WorkStatusFieldNamesInput;
    type Output = Option<Vec<String>>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusFieldNames> for Running {
    fn fetch(&self, input: WorkStatusFieldNamesInput) -> Result<Option<Vec<String>>, Infallible> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| field::names(&root, input.generation, input.dot)))
    }
}
