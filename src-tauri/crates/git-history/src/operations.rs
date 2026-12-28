use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod last_work_tests;
#[cfg(test)]
mod merged_since_tests;

#[cfg(test)]
pub(crate) use merged_commits::MergedCommits;

act_door::operations! {
    pub register for Reads;
    fetch last_work::LastWork;
    fetch merged_commits::MergedCommits;
    fetch merged_since::MergedSince;
}
