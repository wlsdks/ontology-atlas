use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod last_work_tests;
#[cfg(test)]
mod merged_since_tests;

#[cfg(test)]
pub(crate) use merged_commits::MergedCommits;
pub(crate) use {
    changed_file_counts::ChangedFileCounts, merged_commits::MergedCommits,
    repository_refs::RepositoryRefs,
};
pub(crate) use {merged_commits::MergedCommits, repository_refs::RepositoryRefs};
pub(crate) use {
    commits_not_in_head::CommitsNotInHead, commits_past_default::CommitsPastDefault,
    fork_of_ref::ForkOfRef, merged_commits::MergedCommits, repository_refs::RepositoryRefs,
};

act_door::operations! {
    pub register for Reads;
    fetch commits_not_in_head::CommitsNotInHead;
    fetch commits_past_default::CommitsPastDefault;
    fetch fork_of_ref::ForkOfRef;
    fetch last_work::LastWork;
    fetch merged_commits::MergedCommits;
    fetch merged_since::MergedSince;
    fetch repository_refs::RepositoryRefs;
}
