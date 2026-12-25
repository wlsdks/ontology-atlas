//! What the map draws of a folder's graph. [`MapGraph`] holds the concepts and relations the map
//! reads, keeps each capability's and element's place among the domains in step with the rows a
//! saved file changes, and gives the [`MapModel`] every view is laid out and drawn from. [`MapRows`]
//! are those concepts and relations, and [`wire`] answers the WebView's requests about them.
//!
//! Ids and names are compared as JavaScript compares strings (UTF-16 code units), so the model is
//! the one the WebView's TypeScript made; `tests/recorded_models.rs` holds its answers.

mod domain_order;
mod graph;
mod model;
mod rows;
mod small;
pub mod wire;

pub use graph::{Concept, ConceptKind, GraphChange, MapGraph, Relation, RelationType, Splice};
pub use model::{
    CapabilityDependency, CapabilityPair, DomainFlow, DomainPartner, DomainPartners, MapCapability,
    MapDomain, MapGround, MapModel, MapProject, StatedKind, StatedRelation,
};
pub use rows::MapRows;
pub use small::{SMALL_MAP_REACH, SmallLine, SmallMap, SmallMark};
