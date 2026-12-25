# analysis-archive-format

The analysis records of a vault, kept in `.ontology-atlas/analyses` as one Markdown file each. A run
keeps one question, the nodes it was answered from and the answer; a review keeps what a person
decided about one finding. The page writes the files (`src/entities/analysis-record/`,
`src-tauri/crates/vault-archives/src/analysis_append.rs`); this crate is their one reader, for the app (`vault_analyses`)
and the MCP server (`query_ontology`) alike, and refuses a record that does not match its format or
its digests. It never writes.

| File | What it owns |
|---|---|
| `src/archive_place.rs` | `ARCHIVE_DIRECTORY`, `ARCHIVE_FOLDER`, `MAX_RECORD_BYTES`; a test holds the page's folder and limit equal |
| `src/record_file_name.rs` | The moment-and-id name a record is kept under, and what finds one by its id |
| `src/newest_files.rs` | `NewestFiles`: the newest names of a folder of any size |
| `src/analysis_archive.rs` | `AnalysisArchive`: the newest files, one file, or one record by its id; `record_of_file`, over text someone else read |
| `src/record_text.rs` | `parse_record`: one `name: <JSON>` line per field, then the body |
| `src/analysis_record.rs` | `validate`: every rule of the format `atlas-analysis/v1`; `AnalysisRecord` |
| `src/record_value.rs` | `RecordValue`: JSON with its keys in file order, which an answer writes back as a script lists them |
| `src/field_checks.rs` | The checks a field passes and the sentence each fails with |
| `src/evidence_digest.rs` | `evidence_problems`: the SHA-256 each piece of evidence, observation and profile was stamped with |
| `src/record_fault.rs` | `RecordFault`: a newer Atlas's file, or the first rule a record breaks |

Files are opened through `confined-files` (`VaultSidecar::below`), so a link in the folder, or at a
record's name, reads nothing outside the vault. The crate names no `std::fs`.
