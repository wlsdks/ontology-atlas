use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;
#[cfg(test)]
mod gray_area_change_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch gray_area_change::GrayAreaChange;
}
