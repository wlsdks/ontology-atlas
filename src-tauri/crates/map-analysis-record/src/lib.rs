//! The map analysis record of a vault, `.ontology-atlas/map-analysis.jsonl`
//! (`docs/specs/2026-11-24-map-analysis-record.md`): the one fixed place it is kept, how its lines
//! are read, and the state the map reads it as. Only the MCP server writes it, numbering each
//! analysis from this reader; the app and the site-data program read it. It opens no file.

mod analyses;
mod line;
pub mod shapes;
mod share;

use serde::{Deserialize, Serialize};

pub use analyses::{RecordRead, read_analyses};
pub use line::{COUNT_MAX, ReadLine, parse_line};
pub use share::{MappedShare, WidestShare, widest_share};

/// The folder of the vault the record is kept in.
pub const RECORD_FOLDER: &str = ".ontology-atlas";
/// The record's file name inside [`RECORD_FOLDER`].
pub const RECORD_FILE: &str = "map-analysis.jsonl";
/// The record's path from the vault's root; a reader opens this name and no other.
pub const RECORD_PATH: &str = ".ontology-atlas/map-analysis.jsonl";
/// The most of the file one read takes, from its end and from a whole line: more than the 2,000
/// sessions a fold keeps.
pub const READ_MAX_BYTES: u64 = 1024 * 1024;

/// The record as the map reads it: no file, a file no line of which parses, or its analyses.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MapAnalysisRecordState {
    Absent,
    Unreadable,
    /// `read_at_ms` is the clock the lines were read at, so a line that just arrived is never read
    /// as ahead of it.
    #[serde(rename_all = "camelCase")]
    Read {
        analyses: Vec<MapAnalysis>,
        read_at_ms: i64,
    },
}

/// Where an analysis began: a person's press of Analyse, or an agent's own session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum MapAnalysisOrigin {
    Press,
    Session,
}

/// A part of a whole, as a line records it: how many abilities, and how many of them are off the map.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct MapAnalysisShare {
    pub total: u64,
    pub off_map: u64,
}

/// How many areas of the source there are, and how many of them no concept maps.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct MapAnalysisAreas {
    pub total: u64,
    pub not_mapped: u64,
}

/// The concepts an analysis added, changed and removed, summed over its sessions.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
pub struct MapAnalysisConcepts {
    pub added: u64,
    pub changed: u64,
    pub removed: u64,
}

/// One analysis of the record, in the field names the page reads.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "bindings", derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub struct MapAnalysis {
    pub id: String,
    pub number: u64,
    pub origin: MapAnalysisOrigin,
    pub started_at: String,
    pub at: String,
    pub agent: Option<String>,
    pub source_commit: Option<String>,
    pub source_dirty: Option<bool>,
    pub abilities: Option<MapAnalysisShare>,
    /// `abilities` as the screens state it.
    pub share: Option<MappedShare>,
    pub areas: Option<MapAnalysisAreas>,
    pub concepts: MapAnalysisConcepts,
    pub sessions: u64,
}

#[cfg(test)]
mod tests {
    use super::{MapAnalysisRecordState, RECORD_FILE, RECORD_FOLDER, RECORD_PATH};

    #[test]
    fn the_record_path_is_its_folder_and_file() {
        assert_eq!(RECORD_PATH, format!("{RECORD_FOLDER}/{RECORD_FILE}"));
    }

    #[test]
    fn a_state_is_sent_in_the_shapes_the_page_reads() {
        let json = |state| serde_json::to_string(&state).expect("a state serialises");
        assert_eq!(json(MapAnalysisRecordState::Absent), r#"{"kind":"absent"}"#);
        assert_eq!(
            json(MapAnalysisRecordState::Unreadable),
            r#"{"kind":"unreadable"}"#
        );
        assert_eq!(
            json(MapAnalysisRecordState::Read {
                analyses: Vec::new(),
                read_at_ms: 7
            }),
            r#"{"kind":"read","analyses":[],"readAtMs":7}"#
        );
    }
}
