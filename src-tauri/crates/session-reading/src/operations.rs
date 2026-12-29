use agents_at_work::running::Running;

pub(crate) use work_status_agent_sessions::WorkStatusAgentSessions;

act_door::operations! {
    pub register_typed for Running;
    fetch work_status_agent_sessions::WorkStatusAgentSessions;
    fetch work_status_command_line::WorkStatusCommandLine;
    fetch work_status_last_words::WorkStatusLastWords;
    fetch work_status_step_trail::WorkStatusStepTrail;
}

atlas_contract::spelled_before_the_rules!(
    input:
        work_status_agent_sessions::WorkStatusAgentSessionsInput,
        work_status_command_line::WorkStatusCommandLineInput,
        work_status_step_trail::WorkStatusStepTrailInput;
    output:
        crate::agent_sessions::SessionsRead,
        crate::command_line::CommandLineRead,
        crate::step_trail::StepTrailRead,
);
