//! The maps no Flat layout draws. An open branch that holds a domain is a dial ([`dial`]): its
//! domains in two columns of a pair, their capabilities beside them. A map without a domain, and an
//! open branch under Neural, stand on rings round their first concept ([`rings`]).
//!
//! Both are arithmetic from one end to the other, and one input gives one picture.

mod dial;
mod expand;
mod folds;
mod rings;
mod unpile;

pub use dial::{
    Dial, DialCapability, DialCluster, DialDomain, DialGraph, DialItem, DialOrphans, DialPitches,
    Side, lay_out_dial,
};
pub use expand::ExpandStructure;
pub use rings::{
    BranchConcept, Radii, RingConcept, RingSettings, Rings, Tier, lay_out_branch_rings,
    lay_out_rings,
};

#[expect(
    clippy::cast_precision_loss,
    reason = "a count of concepts is far below 2^53"
)]
const fn number(count: usize) -> f64 {
    count as f64
}
