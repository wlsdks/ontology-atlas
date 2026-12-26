//! What one check answers with: both sides of each concept, side by side, and how much of either was
//! read. It holds no verdict.

use std::collections::BTreeMap;

use atlas_contract::{Count, Moment, wire};
use serde_json::Value;

use crate::left_out::LeftOut;
use crate::string;

#[wire(output)]
pub(crate) struct CheckEvidence {
    pub(crate) snapshot_id: SnapshotId,
    pub(crate) measured_at: Moment,
    pub(crate) basis: EvidenceBasis,
    pub(crate) nodes: Vec<GrayAreaNode>,
    pub(crate) edges: Vec<GrayAreaEdge>,
    pub(crate) imports: Vec<GrayAreaImport>,
    pub(crate) drift: Vec<GrayAreaDrift>,
    pub(crate) recorded_reads: Vec<RecordedRead>,
    pub(crate) witnesses: Vec<GrayAreaWitness>,
    pub(crate) left_out: Vec<LeftOut>,
    pub(crate) coverage: GrayAreaCoverage,
}

/// The digest of what a check stood on: two checks that share it found the same.
#[wire(output)]
pub(crate) struct SnapshotId(pub(crate) String);

/// The connected folder as the record names it, by the digest of its kind and its real path.
#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct SourceId(pub(crate) String);

/// What a check stood on. While all of it holds, so does the evidence.
#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct EvidenceBasis {
    pub(crate) project_slug: String,
    pub(crate) selected_uids: Vec<String>,
    pub(crate) source_id: SourceId,
    pub(crate) source_fingerprint: String,
    pub(crate) source_roots: Vec<String>,
    pub(crate) graph_digest: String,
    pub(crate) body_digest: String,
    pub(crate) binding_digest: String,
}

/// One document of the ontology, as the check read it.
#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) struct GrayAreaNode {
    pub(crate) uid: String,
    pub(crate) slug: String,
    pub(crate) title: String,
    /// Every `display` name the document has, under the key it is written as.
    pub(crate) names: BTreeMap<String, String>,
    pub(crate) kind: String,
    pub(crate) path: Option<String>,
    /// The first paragraph, which defines the concept; none where a table or a list stands there.
    pub(crate) definition: Option<String>,
    pub(crate) body: String,
    pub(crate) body_digest: String,
}

impl GrayAreaNode {
    /// The code the document names, where it names any.
    pub(crate) fn code(&self) -> Option<&str> {
        self.path.as_deref().filter(|path| !path.is_empty())
    }
}

#[wire(output)]
pub(crate) struct GrayAreaEdge {
    from: String,
    to: String,
    via: String,
    /// The reason the document gives for the relation.
    rationale: Option<String>,
}

impl GrayAreaEdge {
    pub(crate) fn of(row: &Value) -> Self {
        Self {
            from: string(row, "from").into(),
            to: string(row, "to").into(),
            via: string(row, "via").into(),
            rationale: row
                .get("rationale")
                .and_then(Value::as_str)
                .map(str::to_string),
        }
    }
}

#[wire(output)]
pub(crate) struct GrayAreaImport {
    from: String,
    to: String,
    kind: String,
    source_role: String,
    import_usage: String,
}

impl GrayAreaImport {
    pub(crate) fn of(row: &Value) -> Self {
        let text = |key| string(row, key).to_string();
        Self {
            from: text("from"),
            to: text("to"),
            kind: text("kind"),
            source_role: text("sourceRole"),
            import_usage: text("importUsage"),
        }
    }
}

/// Code whose last commit is later than its document's. The dates are Git's own words, with the offset
/// each was committed under.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct GrayAreaDrift {
    pub(crate) slug: String,
    pub(crate) path: String,
    pub(crate) document_date: String,
    pub(crate) document_commit: Option<String>,
    pub(crate) source_date: String,
    pub(crate) source_commit: Option<String>,
    pub(crate) subject: Option<String>,
}

/// What a document itself says nobody has read or settled yet.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RecordedRead {
    slug: String,
    kind: String,
    statement: String,
    paths: Vec<String>,
    ranges: Vec<RecordedRange>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RecordedRange {
    path: String,
    from: Count,
    to: Count,
}

impl RecordedRead {
    pub(crate) fn of(row: &Value) -> Self {
        let rows = |key| row.get(key).and_then(Value::as_array).into_iter().flatten();
        let line = |range: &Value, key| {
            Count::of(range.get(key).and_then(Value::as_u64).unwrap_or_default())
        };
        Self {
            slug: string(row, "slug").into(),
            kind: string(row, "kind").into(),
            statement: string(row, "statement").into(),
            paths: rows("paths")
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect(),
            ranges: rows("ranges")
                .map(|range| RecordedRange {
                    path: string(range, "path").into(),
                    from: line(range, "from"),
                    to: line(range, "to"),
                })
                .collect(),
        }
    }
}

/// The lines of one code file that a document of the check names.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum GrayAreaWitness {
    Read {
        path: String,
        text: String,
        actual_range: LineRange,
        full_file_sha256: String,
        citation: String,
        is_whole_file: bool,
    },
    Refused {
        path: String,
        reason: &'static str,
    },
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct LineRange {
    pub(crate) start_line: Count,
    pub(crate) end_line: Count,
}

/// Whether the dates of the documents and of the code could be compared. Without this an empty list
/// of changes would read as "nothing changed".
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum DatesRead {
    Compared,
    /// The code folder is no Git repository, so nothing says when its code changed.
    CodeWithoutHistory,
    /// The documents are in no Git repository.
    DocumentsWithoutHistory,
    /// Git, or Atlas for it, could not read one of the two histories.
    Unread,
}

#[wire(output)]
pub(crate) struct GrayAreaCoverage {
    pub(crate) files_scanned: Count,
    /// The code files that lie in `source_folders`.
    pub(crate) inventory_files: Count,
    pub(crate) source_folders: Vec<String>,
    pub(crate) max_files: Count,
    pub(crate) imports_available: bool,
    pub(crate) imports_limited: bool,
    pub(crate) unresolved_imports: Count,
    pub(crate) unsupported: Vec<&'static str>,
    pub(crate) reads_limited: bool,
    pub(crate) recorded_reads_total: Count,
    pub(crate) dates: DatesRead,
    /// Concepts naming code for which Git has no date, of the document or of the code.
    pub(crate) undated: Count,
    pub(crate) limits: Vec<&'static str>,
}
