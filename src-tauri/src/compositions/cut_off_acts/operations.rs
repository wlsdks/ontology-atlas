use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

#[cfg(test)]
pub(crate) use acts_cut_off::ActsCutOff;

act_door::operations! {
    pub(crate) register for Reads;
    fetch acts_cut_off::ActsCutOff;
}
