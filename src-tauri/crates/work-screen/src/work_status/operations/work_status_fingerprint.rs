use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, wire};

use crate::work_status::fingerprint::admin_fingerprint;
use agents_at_work::agent_processes::to_compare;
use agents_at_work::asked_repository::AskedRepository;
use agents_at_work::running::Running;

/// Spawns no process; the page rereads the snapshot only when it differs.
pub(crate) struct WorkStatusFingerprint;

#[wire(input)]
pub(crate) struct WorkStatusFingerprintInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusFingerprint {
    const NAME: &'static str = "work_status_fingerprint";
    const SUMMARY: &'static str = "A digest that moves when a worktree is added, removed, locked, unlocked or committed to, or an agent starts, leaves or ends in one.";
}

impl Fetch for WorkStatusFingerprint {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = WorkStatusFingerprintInput;
    type Output = Option<String>;
    type Failure = Infallible;

    fn subject(input: &WorkStatusFingerprintInput) -> Option<Subject> {
        Some(input.repository_path.subject())
    }
}

impl Fetches<WorkStatusFingerprint> for Running {
    fn fetch(
        &self,
        input: WorkStatusFingerprintInput,
        budget: &Budget,
    ) -> Result<Option<String>, Halt<Infallible>> {
        let Ok(root) = input.repository_path.granted() else {
            return Ok(None);
        };
        let agents = to_compare(self.agents_outside(&self.agent_pids(), budget)?);
        Ok(agents.and_then(|agents| admin_fingerprint(&root, &agents)))
    }
}
