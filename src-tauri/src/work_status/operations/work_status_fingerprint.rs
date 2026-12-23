use std::convert::Infallible;

use atlas_contract::{Fetch, Fetches, Operation};
use serde::Deserialize;

use crate::work_status::agent_processes;
use crate::work_status::asked_repository::AskedRepository;
use crate::work_status::fingerprint::admin_fingerprint;
use crate::work_status::running::Running;

/// A digest of the Git administrative files that change when a worktree is added, removed,
/// locked, unlocked or committed to, plus which agent works in which worktree; the page rereads
/// only when it differs. Spawns no process.
pub(crate) struct WorkStatusFingerprint;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(optional_fields = nullable))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkStatusFingerprintInput {
    pub(crate) repository_path: AskedRepository,
}

impl Operation for WorkStatusFingerprint {
    const NAME: &'static str = "work_status_fingerprint";
}

impl Fetch for WorkStatusFingerprint {
    type Input = WorkStatusFingerprintInput;
    type Output = Option<String>;
    type Failure = Infallible;
}

impl Fetches<WorkStatusFingerprint> for Running {
    fn fetch(&self, input: WorkStatusFingerprintInput) -> Result<Option<String>, Infallible> {
        let processes = || agent_processes::agent_processes(&self.agent_pids());
        Ok(input
            .repository_path
            .granted()
            .ok()
            .and_then(|root| admin_fingerprint(&root, processes().rows())))
    }
}
