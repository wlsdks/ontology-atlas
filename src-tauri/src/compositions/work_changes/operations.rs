use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

pub(crate) use started_work_changes::{AskedMap, MapRead};

act_door::operations! {
    pub(crate) register for Reads;
    fetch started_work_at_place::StartedWorkAtPlace;
    fetch started_work_changes::StartedWorkChanges;
    fetch started_work_file::StartedWorkFile;
    fetch started_work_places::StartedWorkPlaces;
    fetch worktree_file_compare::WorktreeFileCompare;
}
