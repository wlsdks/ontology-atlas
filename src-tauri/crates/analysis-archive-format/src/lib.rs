//! The analysis records of a vault: where they are kept, what a record file is called, and the one
//! reader of the format `atlas-analysis/v1`, for the app and the MCP server alike. See `README.md`.

mod analysis_archive;
mod analysis_record;
mod archive_place;
#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    reason = "these tests plant the record files a vault holds"
)]
mod archive_tests;
mod evidence_digest;
mod field_checks;
mod newest_files;
mod record_fault;
mod record_file_name;
mod record_text;
mod record_value;

pub use analysis_archive::{AnalysisArchive, ArchiveError, RecordAnswer, record_of_file};
pub use analysis_record::{AnalysisRecord, RecordKind};
pub use archive_place::{ARCHIVE_DIRECTORY, ARCHIVE_FOLDER, MAX_RECORD_BYTES};
pub use newest_files::NewestFiles;
pub use record_fault::RecordFault;
pub use record_file_name::{is_record_file_name, is_record_of, is_uuid_v4, record_file_name};
pub use record_value::RecordValue;
