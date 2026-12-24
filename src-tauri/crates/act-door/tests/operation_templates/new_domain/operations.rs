use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub register for Reads;
}
