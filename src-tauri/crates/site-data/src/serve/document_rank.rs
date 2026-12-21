//! `open_vault_rank_documents` for `serve`: the documents palette's rows over a held snapshot, with
//! the text of each document the request reads carried in the line, as every other text here is:
//!
//! ```text
//! {"command":"open_vault_rank_documents","snapshot":1,"request":…,"files":{"0":"# Ledger\n…"}}
//! ```
//!
//! `files` holds, by position, the text the app would read for `request.bodies.documents`; a
//! position the request asks without a text there ranks by its names alone, as a file the app
//! cannot read does. The request's folder is never read.

use std::collections::BTreeMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use name_match::{DocumentBody, DocumentMatch, Mark};
use serde::{Deserialize, Serialize};

use crate::name_search::{HeldSnapshots, Stamp};

const SEARCH_MALFORMED: &str = "search-malformed";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentBodiesRequest {
    documents: Vec<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RankDocumentsRequest {
    stamp: Stamp,
    query: String,
    limit: usize,
    #[serde(default)]
    kept: Option<String>,
    #[serde(default)]
    bodies: Option<DocumentBodiesRequest>,
}

#[derive(Debug, Serialize)]
struct DocumentMark {
    start: usize,
    end: usize,
}

impl From<Mark> for DocumentMark {
    fn from(mark: Mark) -> Self {
        Self {
            start: mark.start,
            end: mark.end,
        }
    }
}

#[derive(Debug, Serialize)]
struct DocumentSnippet {
    text: String,
    mark: DocumentMark,
}

#[derive(Debug, Serialize)]
struct RankedDocumentRow {
    document: usize,
    score: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<DocumentMark>,
    #[serde(skip_serializing_if = "Option::is_none")]
    summary: Option<DocumentMark>,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<DocumentSnippet>,
}

impl From<DocumentMatch> for RankedDocumentRow {
    fn from(found: DocumentMatch) -> Self {
        Self {
            document: found.position,
            score: found.score,
            title: found.title.map(DocumentMark::from),
            summary: found.summary.map(DocumentMark::from),
            body: found.body.map(|snippet| DocumentSnippet {
                text: snippet.text,
                mark: snippet.mark.into(),
            }),
        }
    }
}

#[derive(Debug, Serialize)]
pub(crate) struct RankDocumentsReply {
    stamp: Stamp,
    rows: Vec<RankedDocumentRow>,
}

/// The app's `rank_documents` job over the held snapshot `snapshot`: O(n * w * |fields|) plus
/// O(|body| * |query|) per carried text, then O(m log m) over m matches.
pub(crate) fn rank_documents(
    snapshots: &HeldSnapshots,
    snapshot: u32,
    request: &RankDocumentsRequest,
    files: &BTreeMap<String, String>,
) -> Result<RankDocumentsReply, &'static str> {
    let prepared = snapshots.held_as(snapshot)?;
    let kept = match &request.kept {
        Some(kept) => {
            let bits = STANDARD.decode(kept).map_err(|_| SEARCH_MALFORMED)?;
            if bits.len() != prepared.document_count().div_ceil(8) {
                return Err(SEARCH_MALFORMED);
            }
            Some(bits)
        }
        None => None,
    };
    let bodies: BTreeMap<usize, DocumentBody> = request
        .bodies
        .iter()
        .flat_map(|bodies| &bodies.documents)
        .filter_map(|position| {
            let text = files.get(&position.to_string())?;
            Some((
                *position as usize,
                DocumentBody::of_hit(text, &request.query),
            ))
        })
        .collect();
    let is_kept = |position: usize| {
        kept.as_deref().is_none_or(|bits| {
            bits.get(position / 8)
                .is_some_and(|byte| byte & (1 << (position % 8)) != 0)
        })
    };
    let rows = prepared
        .rank_documents(&request.query, request.limit, is_kept, &bodies, || false)
        .map_err(|_| "search-failed")?;
    Ok(RankDocumentsReply {
        stamp: request.stamp,
        rows: rows.into_iter().map(RankedDocumentRow::from).collect(),
    })
}
