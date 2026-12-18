//! What a change reaches, the folder's health, and what changed since a baseline: read from the
//! concepts and relations the page draws, so a folder without `uid:` lines answers too.

mod changes;
mod health;
mod places;
mod reach;

pub use changes::{
    ChangeBaseline, ChangesAnswer, ChangesQuestion, FirstChangeBaseline, GraphChanges, changes,
};
pub use health::{FolderHealthAnswer, HealthCheck, health};
pub use reach::{
    ConceptReach, OutwardDepth, OutwardDomain, OutwardReach, ReachAnswer, ReachQuestion, ShortPath,
    reach,
};
