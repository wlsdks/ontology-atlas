use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation};
use serde::Deserialize;

use crate::work_status::agent_processes;
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::fingerprint::admin_fingerprint;
use crate::work_status::running::Running;

/// Spawns no process; the page rereads the snapshot only when it differs.
pub(crate) struct WorkStatusFingerprint;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct WorkStatusFingerprintInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusFingerprint {
    const NAME: &'static str = "work_status_fingerprint";
    const SUMMARY: &'static str = "A digest that moves when a worktree is added, removed, locked, unlocked or committed to, or an agent starts or ends in one.";
}

impl Fetch for WorkStatusFingerprint {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusFingerprintInput;
    type Output = Option<String>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFingerprintInput) -> Option<&str> {
        Some(input.repository_path.as_asked())
    }
}

impl Fetches<WorkStatusFingerprint> for Running {
    fn fetch(
        &self,
        input: WorkStatusFingerprintInput,
        _: &Budget,
    ) -> Result<Option<String>, Halt<Infallible>> {
        let digest = || {
            let root = input.repository_path.granted().ok()?;
            let processes = agent_processes::agent_processes(&self.agent_pids());
            admin_fingerprint(&root, processes.unless_refused()?)
        };
        Ok(digest())
    }
}
