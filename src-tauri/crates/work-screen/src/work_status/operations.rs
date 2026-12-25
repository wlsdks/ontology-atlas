use agents_at_work::running::Running;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod one_at_a_time_tests;

pub(crate) use work_status_fingerprint::{WorkStatusFingerprint, WorkStatusFingerprintInput};
pub(crate) use work_status_read::{WorkStatusRead, WorkStatusReadInput};

act_door::operations! {
    pub(super) register for Running;
    fetch work_status_fingerprint::WorkStatusFingerprint;
    fetch work_status_left_running::WorkStatusLeftRunning;
    fetch work_status_read::WorkStatusRead;
}

atlas_contract::spelled_before_the_rules!(
    input:;
    output:
        work_status_read::WorkStatusSnapshot,
);
