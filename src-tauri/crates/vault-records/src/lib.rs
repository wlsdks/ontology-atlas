//! The records kept in a vault's `.ontology-atlas/`, as the page is told them. Each file has one
//! type and one parser here. None opens a file or asks the time: whoever calls does both.

pub mod activity;
pub mod agent_work;
pub mod analyses;
pub mod collections;
pub mod connectors;
mod fields;
pub mod finished_check;
pub mod heartbeat;
mod json_layout;
mod last_lines;
pub mod ledger;
pub mod log;
mod record;
pub mod sent;

pub use record::VaultRecord;
