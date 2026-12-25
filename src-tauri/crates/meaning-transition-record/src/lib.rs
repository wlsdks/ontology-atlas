//! The `atlas-meaning-transition/v2` record (`docs/contracts/meaning-transition-evidence.md`): how
//! one is prepared from a sealed decision, checked, linked to the record before it, written as
//! Markdown and read back. The app's archive stores what these rules prepare
//! (`crates/vault-archives/src/meaning_transition_archive/`); the site-data program answers the browser
//! tests with them. It opens no file.

mod json;
mod rules;
#[cfg(test)]
mod tests;

pub use json::Json;
pub use rules::{PrepareAnswer, RecordError, VerifyAnswer, parse_text, prepare_text, verify_text};
