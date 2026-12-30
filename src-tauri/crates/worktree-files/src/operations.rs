use agents_at_work::running::Running;

act_door::operations! {
    pub register_typed for Running;
    fetch project_picture::ProjectPicture;
    fetch work_status_activity::WorkStatusActivity;
    fetch work_status_activity_stamps::WorkStatusActivityStamps;
    fetch work_status_file_pulse::WorkStatusFilePulse;
    fetch work_status_open_worktree::WorkStatusOpenWorktree;
}

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_activity::WorkStatusActivityInput,
        work_status_file_pulse::WorkStatusFilePulseInput;
    output:
        crate::activity::WorktreeActivity,
        crate::file_pulse::PulseRead,
);
