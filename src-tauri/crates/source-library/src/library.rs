//! Raw sources are copied, measured and hashed, never parsed (`docs/DECISIONS.md`).
//! Discovery returns metadata for granted roots only, so no credential is scanned
//! (`.claude/rules/local-first.md`); mirrored in `tests/e2e/source-discovery-rules.ts`, or they drift.

mod discovery_rules;
pub mod dropped;
pub mod file_hashing;
mod import_destination;
mod import_run;
pub mod import_undo;
pub mod note_vault;
pub mod page_write_judgement;
pub mod reveal;
pub mod round_texts;
pub mod running_imports;
mod source_copy;
pub mod source_discovery;
pub mod source_import;
mod source_offer;
pub mod source_picker;

#[cfg(test)]
mod fixture_folder;
