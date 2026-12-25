use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod last_work_tests;
#[cfg(test)]
mod merged_since_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch git_wait::GitWait;
    fetch cited_code::CitedCode;
    fetch last_work::LastWork;
    fetch merged_since::MergedSince;
}
