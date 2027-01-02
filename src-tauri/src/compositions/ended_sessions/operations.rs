use super::reads::Reads;

#[cfg(unix)]
#[cfg(test)]
pub(crate) use {
    cut_off_tasks_let_be::tests::let_be_scene, ended_session_go_on::tests::go_on_scene,
};
#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    act cut_off_tasks_let_be::CutOffTasksLetBe;
    act ended_session_go_on::EndedSessionGoOn;
}
