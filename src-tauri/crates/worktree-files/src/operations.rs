use agents_at_work::running::Running;

#[cfg(test)]
mod field_deadline_tests;

act_door::operations! {
    pub register_typed for Running;
    fetch work_status_activity::WorkStatusActivity;
    fetch work_status_activity_stamps::WorkStatusActivityStamps;
    fetch work_status_field::WorkStatusField;
    fetch work_status_field_lights::WorkStatusFieldLights;
    fetch work_status_field_names::WorkStatusFieldNames;
    fetch work_status_file_pulse::WorkStatusFilePulse;
    fetch work_status_open_worktree::WorkStatusOpenWorktree;
}

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_activity::WorkStatusActivityInput,
        work_status_field::WorkStatusFieldInput,
        work_status_field_lights::WorkStatusFieldLightsInput,
        work_status_field_names::WorkStatusFieldNamesInput,
        work_status_file_pulse::WorkStatusFilePulseInput;
    output:
        crate::activity::WorktreeActivity,
        crate::field::FieldRead,
        crate::field::FieldLightsRead,
        crate::file_pulse::PulseRead,
);
