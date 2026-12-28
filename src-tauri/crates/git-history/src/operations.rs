use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod last_work_tests;
#[cfg(test)]
mod merged_since_tests;

#[cfg(test)]
pub(crate) use {
    branch_line::BranchLine, branch_tree::BranchTree, commits_past_default::CommitsPastDefault,
    code_folder_refs::CodeFolderRefs, commits_past_default::CommitsPastDefault,
    fork_of_ref::ForkOfRef, merged_commits::MergedCommits, repository_refs::RepositoryRefs,
};

act_door::operations! {
    pub register for Reads;
    fetch branch_line::BranchLine;
    fetch branch_tree::BranchTree;
    fetch code_folder_refs::CodeFolderRefs;
    fetch commits_past_default::CommitsPastDefault;
    fetch fork_of_ref::ForkOfRef;
    fetch last_work::LastWork;
    fetch merged_commits::MergedCommits;
    fetch merged_since::MergedSince;
    fetch repository_refs::RepositoryRefs;
}
