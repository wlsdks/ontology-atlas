use super::session::hosted_agents::HostedAgents;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for HostedAgents;
    fetch agent_request_verdict::AgentRequestVerdict;
    fetch agent_kept_allow::AgentKeptAllow;
}
