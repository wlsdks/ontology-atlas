use super::reads::Reads;

#[cfg(test)]
pub(crate) mod asked_tests;
#[cfg(test)]
mod gray_area_change_tests;

act_door::operations! {
    pub register_typed for Reads;
    fetch gray_area_scope::GrayAreaScope;
    fetch gray_area_evidence::GrayAreaEvidence;
    fetch gray_area_standing::GrayAreaStanding;
    fetch gray_area_change::GrayAreaChange;
}
