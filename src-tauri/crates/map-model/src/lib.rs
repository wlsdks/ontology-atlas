//! What the map draws of a folder's graph. [`MapGraph`] holds the concepts and relations the map
//! reads, keeps each capability's and element's place among the domains in step with the rows a
//! saved file changes, and gives the [`MapModel`] every view is laid out and drawn from.
//! [`sample_graph`] is the same graph as the website's sample page reads it.
//!
//! Ids and names are compared as JavaScript compares strings (UTF-16 code units), so the model is
//! the one the WebView's TypeScript made; `tests/recorded_models.rs` holds its answers.

mod domain_order;
mod graph;
mod model;
mod sample;
#[cfg(test)]
mod sample_types_tests;

pub use graph::{Concept, ConceptKind, GraphChange, MapGraph, Relation, RelationType, Splice};
pub use model::{
    CapabilityDependency, CapabilityPair, DomainFlow, DomainPartner, DomainPartners, MapCapability,
    MapDomain, MapModel, MapProject, StatedKind, StatedRelation,
};
pub use sample::{SampleConcept, SampleGraph, SampleNode, sample_graph};
