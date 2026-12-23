use std::collections::HashMap;
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use serde::Deserialize;

use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::load::{Asked, LoadAnswer, load_read};
use crate::work_status::running::Running;
use crate::work_status::worktree_folders;

/// Sampled at most once in 4 s. `None` while switched off and while a sample runs; where this system
/// has no load source, an unknown answer with its reason.
pub(crate) struct WorkStatusLoad;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusLoadInput {
    pub(crate) repository_path: AskedRepository,
    pub(crate) session_pids: Option<Vec<u32>>,
    /// By session pid, when its step now started: its answer then has the cores of the programs that
    /// step started.
    pub(crate) step_starts_ms: Option<HashMap<u32, i64>>,
}

impl Operation for WorkStatusLoad {
    const NAME: &'static str = "work_status_load";
    const SUMMARY: &'static str = "The memory and CPU of each asked session by tool, the ports its programs listen on, and this Mac's memory, CPU and GPU.";
}

impl Fetch for WorkStatusLoad {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusLoadInput;
    type Output = Option<LoadAnswer>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusLoadInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusLoad> for Running {
    fn fetch(
        &self,
        input: WorkStatusLoadInput,
        _: &Budget,
    ) -> Result<Option<LoadAnswer>, Halt<Infallible>> {
        Ok(input.repository_path.granted().ok().and_then(|root| {
            load_read(
                &worktree_folders(&root),
                Asked {
                    root: &root,
                    acp_pids: &self.agent_pids(),
                    session_pids: input.session_pids.as_deref().unwrap_or_default(),
                    step_starts_ms: input.step_starts_ms.as_ref(),
                },
            )
        }))
    }
}
