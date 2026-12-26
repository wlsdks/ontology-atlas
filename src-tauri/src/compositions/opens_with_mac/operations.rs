use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch opens_with_mac::OpensWithMac;
}
