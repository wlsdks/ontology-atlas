use super::*;
use crate::listed_agents::listed_agent;

#[test]
fn every_folder_atlas_kept_is_of_a_listed_agent() {
    for spec in ISOLATION {
        assert!(listed_agent(spec.id).is_some(), "{} is not listed", spec.id);
    }
}
