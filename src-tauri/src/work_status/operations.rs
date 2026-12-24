use super::running::Running;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod one_at_a_time_tests;

pub(super) use work_status_agent_sessions::WorkStatusAgentSessions;
pub(super) use work_status_cleanup::{CleanupFailure, WorkStatusCleanup};
#[cfg(not(windows))]
pub(super) use work_status_cleanup::{
    CleanupItem, CleanupKept, CleanupLeft, CleanupPlan, CleanupRemoved, FetchState, KeptReason,
    WorkStatusCleanupInput,
};
#[cfg(not(windows))]
pub(super) use work_status_cleanup_put_back::{
    CleanupPutBack, CleanupRestored, WorkStatusCleanupPutBackInput,
};
pub(super) use work_status_cleanup_put_back::{CleanupPutBackFailure, WorkStatusCleanupPutBack};
pub(crate) use work_status_fingerprint::{WorkStatusFingerprint, WorkStatusFingerprintInput};
pub(crate) use work_status_read::{WorkStatusRead, WorkStatusReadInput};

/// No caller asks by these two yet: they are not in the list below.
#[cfg_attr(
    not(any(test, windows)),
    expect(dead_code, reason = "the commands of the cleanup are still asked")
)]
mod work_status_cleanup;
#[cfg_attr(
    not(any(test, windows)),
    expect(dead_code, reason = "the commands of the cleanup are still asked")
)]
mod work_status_cleanup_put_back;

act_door::operations! {
    pub(crate) register for Running;
    fetch work_status_activity::WorkStatusActivity;
    fetch work_status_activity_stamps::WorkStatusActivityStamps;
    fetch work_status_agent_sessions::WorkStatusAgentSessions;
    fetch work_status_command_line::WorkStatusCommandLine;
    fetch work_status_field::WorkStatusField;
    fetch work_status_field_lights::WorkStatusFieldLights;
    fetch work_status_field_names::WorkStatusFieldNames;
    fetch work_status_file_pulse::WorkStatusFilePulse;
    fetch work_status_fingerprint::WorkStatusFingerprint;
    fetch work_status_load::WorkStatusLoad;
    fetch work_status_open_worktree::WorkStatusOpenWorktree;
    fetch work_status_read::WorkStatusRead;
    fetch work_status_step_trail::WorkStatusStepTrail;
}

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_activity::WorkStatusActivityInput,
        work_status_agent_sessions::WorkStatusAgentSessionsInput,
        work_status_command_line::WorkStatusCommandLineInput,
        work_status_field::WorkStatusFieldInput,
        work_status_field_lights::WorkStatusFieldLightsInput,
        work_status_field_names::WorkStatusFieldNamesInput,
        work_status_file_pulse::WorkStatusFilePulseInput,
        work_status_load::WorkStatusLoadInput,
        work_status_step_trail::WorkStatusStepTrailInput;
    output:
        super::activity::WorktreeActivity,
        super::agent_sessions::SessionsRead,
        super::command_line::CommandLineRead,
        super::field::FieldRead,
        super::field::FieldLightsRead,
        super::file_pulse::PulseRead,
        super::load::LoadAnswer,
        super::step_trail::StepTrailRead,
        work_status_read::WorkStatusSnapshot,
);
