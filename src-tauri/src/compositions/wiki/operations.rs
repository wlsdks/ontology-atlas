use super::reads::Reads;

#[cfg(test)]
mod generated_types_tests;

act_door::operations! {
    pub(crate) register for Reads;
    fetch wiki_find::WikiFind;
    fetch wiki_part::WikiPart;
    fetch wiki_recent::WikiRecent;
}

pub(crate) use wiki_part::PartNamed;
pub(super) use wiki_recent::WikiRecentOutput;
