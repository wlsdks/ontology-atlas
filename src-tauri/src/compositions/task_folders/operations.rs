use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(all(test, unix))]
pub(crate) use task_folder_tidy::tests::{bring_back_scene, let_go_scene, tidy_scene};

act_door::operations! {
    pub(crate) register for Reads;
    fetch task_branch_facts::TaskBranchFacts;
    act task_folder_bring_back::TaskFolderBringBack;
    fetch task_folder_facts::TaskFolderFacts;
    act task_folder_let_go::TaskFolderLetGo;
    cue task_folder_show::TaskFolderShow;
    act task_folder_tidy::TaskFolderTidy;
}
