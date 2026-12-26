//! What Atlas keeps beside a vault so that a person can go back: the commands of an agent turn's undo and
//! the records written once.
//!
//! - [`undo_commands`]: the page's door to the crate `agent-undo`, which owns the copies. An undo writes
//!   through the same confined writer a person's edit uses.
//! - [`analysis_append`]: adds a record to `.ontology-atlas/analyses`. The crate `analysis-archive-format`
//!   reads them.
//! - [`meaning_transition_archive`]: adds and reads the evidence of a meaning decision. The crate
//!   `meaning-transition-record` owns the text of a record.
#![deny(unsafe_code)]

#[cfg(test)]
use ::test_folder;

pub mod analysis_append;
pub mod meaning_transition_archive;
pub mod turn_keeper;
pub mod undo_commands;
