use super::reads::Reads;

#[cfg(unix)]
#[cfg(test)]
pub(crate) use ended_session_go_on::tests::go_on_scene;
#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    act ended_session_go_on::EndedSessionGoOn;
}
