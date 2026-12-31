use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(all(test, unix))]
pub(crate) use agent_changes_take_back::tests::take_back_scene;

act_door::operations! {
    pub(crate) register for Reads;
    fetch agent_changes::AgentChanges;
    act agent_changes_take_back::AgentChangesTakeBack;
    fetch agent_changes_file::AgentChangesFile;
}
