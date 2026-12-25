use super::running::Running;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod one_at_a_time_tests;

pub(super) use build_output_clear::{BuildOutputClear, BuildOutputClearInput};
#[cfg(test)]
#[cfg(target_os = "macos")]
pub(super) use build_output_rule_set::BuildOutputRuleSet;
pub(super) use server_stop::{ServerStop, ServerStopFailure, ServerStopInput, ServerStopped};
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

act_door::operations! {
    pub(crate) register for Running;
    fetch build_output_read::BuildOutputRead;
    act build_output_clear::BuildOutputClear;
    act build_output_rule_set::BuildOutputRuleSet;
    fetch build_output_rule_news::BuildOutputRuleNews;
    cue build_output_stop::BuildOutputStop;
    act server_stop::ServerStop;
    fetch work_status_activity::WorkStatusActivity;
    fetch work_status_activity_stamps::WorkStatusActivityStamps;
    fetch work_status_agent_sessions::WorkStatusAgentSessions;
    act work_status_cleanup::WorkStatusCleanup;
    act work_status_cleanup_put_back::WorkStatusCleanupPutBack;
    fetch work_status_command_line::WorkStatusCommandLine;
    fetch work_status_field::WorkStatusField;
    fetch work_status_field_lights::WorkStatusFieldLights;
    fetch work_status_field_names::WorkStatusFieldNames;
    fetch work_status_file_pulse::WorkStatusFilePulse;
    fetch work_status_fingerprint::WorkStatusFingerprint;
    fetch work_status_left_running::WorkStatusLeftRunning;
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
