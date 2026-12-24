use super::fix_worktree::deletion::Fixes;

#[cfg(test)]
mod generated_types_tests;

pub(super) use fix_worktree_delete::{
    FixCommit, FixDeleteFailure, FixStands, FixWorktreeDelete, FixWorktreeDeleteInput,
    FixWorktreeDeleted, FixWorktreeLoss, LostPaths,
};

act_door::operations! {
    pub(crate) register for Fixes;
    act fix_worktree_delete::FixWorktreeDelete;
    fetch fix_task_again::FixTaskAgain;
}
