use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod last_work_tests;
#[cfg(test)]
mod merged_since_tests;

#[cfg(test)]
pub(crate) use {
    branch_line::BranchLine, branch_tree::BranchTree, branches_landed::BranchesLanded,
    code_folder_refs::CodeFolderRefs, commits_past_default::CommitsPastDefault,
    fork_of_ref::ForkOfRef, git_github_deployment::GitGithubDeployment,
    git_github_deployments::GitGithubDeployments, git_github_follow::GitGithubFollow,
    git_github_follow_set::GitGithubFollowSet, git_github_place::GitGithubPlace,
    git_github_run::GitGithubRun, git_github_runs::GitGithubRuns, merged_commits::MergedCommits,
    repository_refs::RepositoryRefs,
};

act_door::operations! {
    pub register for Reads;
    fetch branch_line::BranchLine;
    fetch branch_tree::BranchTree;
    fetch branches_landed::BranchesLanded;
    fetch code_folder_refs::CodeFolderRefs;
    fetch commits_past_default::CommitsPastDefault;
    fetch fork_of_ref::ForkOfRef;
    fetch git_github_deployment::GitGithubDeployment;
    fetch git_github_deployments::GitGithubDeployments;
    fetch git_github_follow::GitGithubFollow;
    act git_github_follow_set::GitGithubFollowSet;
    fetch git_github_place::GitGithubPlace;
    fetch git_github_run::GitGithubRun;
    fetch git_github_runs::GitGithubRuns;
    fetch last_work::LastWork;
    fetch merged_commits::MergedCommits;
    fetch merged_since::MergedSince;
    act new_project_clone::NewProjectClone;
    fetch new_project_look::NewProjectLook;
    act new_project_make::NewProjectMake;
    fetch new_project_standing::NewProjectStanding;
    cue new_project_stop::NewProjectStop;
    fetch repository_refs::RepositoryRefs;
}
