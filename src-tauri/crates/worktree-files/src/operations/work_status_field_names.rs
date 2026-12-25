use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use agents_at_work::asked_repository::AskedRepository;
use crate::field;
use agents_at_work::running::Running;

pub(crate) struct WorkStatusFieldNames;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusFieldNamesInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) generation: u64,
    pub(crate) dot: u32,
}

impl Operation for WorkStatusFieldNames {
    const NAME: &'static str = "work_status_field_names";
    const SUMMARY: &'static str =
        "The names of the files one dot of a field stands for, eight at most.";
}

impl Fetch for WorkStatusFieldNames {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusFieldNamesInput;
    type Output = Option<Vec<String>>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFieldNamesInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusFieldNames> for Running {
    fn fetch(
        &self,
        input: WorkStatusFieldNamesInput,
        _: &Budget,
    ) -> Result<Option<Vec<String>>, Halt<Infallible>> {
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| field::names(&root, input.generation, input.dot)))
    }
}
