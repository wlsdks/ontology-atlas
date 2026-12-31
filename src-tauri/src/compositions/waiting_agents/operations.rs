use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

#[cfg(target_os = "macos")]
pub(crate) use waiting_agents::RepositoryWaits;
pub(super) use waiting_agents::{WaitingAgents, WaitingAgentsNow};

act_door::operations! {
    pub(crate) register for Reads;
    stream waiting_agents::WaitingAgents;
}
