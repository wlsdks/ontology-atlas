use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::cleaning::Cleaning;
use crate::operations::{CleanupFailure, CleanupPlan};
use agents_at_work::asked_repository::AskedRepository;

/// The plan of `work_status_cleanup` without its press: `crate::cleanup` judges both alike.
pub(crate) struct WorkStatusCleanupPlan;

#[wire(input)]
pub(crate) struct WorkStatusCleanupPlanInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusCleanupPlan {
    const NAME: &'static str = "work_status_cleanup_plan";
    const SUMMARY: &'static str = "What the cleanup would remove and why the rest stays, judged by origin as last fetched: it asks no remote and changes nothing.";
}

impl Fetch for WorkStatusCleanupPlan {
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = WorkStatusCleanupPlanInput;
    type Output = CleanupPlan;
    type Failure = CleanupFailure;

    fn subject(input: &WorkStatusCleanupPlanInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusCleanupPlan> for Cleaning {
    #[cfg(not(windows))]
    fn fetch(
        &self,
        input: WorkStatusCleanupPlanInput,
        _: &Budget,
    ) -> Result<CleanupPlan, Halt<CleanupFailure>> {
        crate::cleanup::plan_as_last_fetched(&input.repository_path, (self.task_folders)())
            .map_err(Halt::Refused)
    }

    #[cfg(windows)]
    fn fetch(
        &self,
        _: WorkStatusCleanupPlanInput,
        _: &Budget,
    ) -> Result<CleanupPlan, Halt<CleanupFailure>> {
        Err(Halt::Refused(CleanupFailure::Unsupported))
    }
}
