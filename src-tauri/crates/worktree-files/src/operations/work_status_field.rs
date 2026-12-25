use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::field::{self, FieldRead, MAX_SIDE_PX, MIN_SIDE_PX};
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

pub(crate) struct WorkStatusField;

#[derive(Deserialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusFieldInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) worktree_ids: Vec<String>,
    /// px, held to 64 to 4,095, as `height` is.
    pub(crate) width: u32,
    pub(crate) height: u32,
}

impl Operation for WorkStatusField {
    const NAME: &'static str = "work_status_field";
    const SUMMARY: &'static str = "Every tracked file of the asked worktrees as one dot, laid out by folder, with the names of the folders drawn.";
}

impl Fetch for WorkStatusField {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusFieldInput;
    type Output = Option<FieldRead>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFieldInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusField> for Running {
    fn fetch(
        &self,
        input: WorkStatusFieldInput,
        budget: &Budget,
    ) -> Result<Option<FieldRead>, Halt<Infallible>> {
        let side = |px: u32| px.clamp(MIN_SIDE_PX, MAX_SIDE_PX);
        let Ok(root) = input.repository_path.granted() else {
            return Ok(None);
        };
        let (width, height) = (side(input.width), side(input.height));
        Ok(field::read(
            &root,
            &input.worktree_ids,
            width,
            height,
            budget,
        )?)
    }
}
