use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::file_pulse::PulseRead;
use crate::work_status::running::Running;

/// Watches the folders asked for that Git lists for the repository, one watcher for all, and answers
/// from memory; at most one `git check-ignore` per worktree in 10 s. `None` until switched on, and on
/// every platform but macOS.
pub(crate) struct WorkStatusFilePulse;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusFilePulseInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) worktree_ids: Vec<String>,
}

impl Operation for WorkStatusFilePulse {
    const NAME: &'static str = "work_status_file_pulse";
    const SUMMARY: &'static str = "How many files changed in each drawn worktree in every ten seconds of the last hour, and when the last one did.";
}

impl Fetch for WorkStatusFilePulse {
    const DEADLINE: Duration = Duration::from_secs(15);
    type Input = WorkStatusFilePulseInput;
    type Output = Option<PulseRead>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFilePulseInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusFilePulse> for Running {
    fn fetch(
        &self,
        input: WorkStatusFilePulseInput,
        budget: &Budget,
    ) -> Result<Option<PulseRead>, Halt<Infallible>> {
        #[cfg(target_os = "macos")]
        {
            use git_calls::worktree_places::worktree_folders;
            use crate::work_status::file_pulse;
            Ok(input.repository_path.granted().ok().and_then(|root| {
                file_pulse::pulse_read(
                    worktree_folders(&root),
                    &input.worktree_ids,
                    machine_calls::open_files::soft_open_file_limit(),
                    file_pulse::git_checks(budget),
                )
            }))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (input.repository_path, input.worktree_ids, budget);
            Ok(None)
        }
    }
}
