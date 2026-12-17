//! The documents palette's rows over the snapshot of the revision a request names: by title,
//! display names, summary, slug and tags, and, for the few documents the folder's index found, by
//! their text, which Rust reads here so the page holds none of it. A keystroke asks the names first
//! (`documents`), then the bodies once the index answers (`document-bodies`); each kind cancels only
//! its own older requests, so a body read never holds up the names.

use std::collections::BTreeMap;
use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use name_match::wire::PreparedSnapshot;
use name_match::{BodySnippet, DocumentBody, DocumentMatch, Mark, Stopped};
use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use super::super::OpenVaults;
use super::super::pool::{Pool, run_on};
use super::super::protocol::{OpenVaultError, RequestKind, RequestStamp};
use super::super::requests::Cancellation;
use super::{NAME_QUERY_BYTES_MAX, SEARCH_LIMIT_MAX, as_count, bounded};
use crate::vault::scope::{canonical_root, normalize_relative_path};

/// The most documents one request reads the text of: the hits the palette asks the index for.
pub(crate) const DOCUMENT_BODIES_MAX: u32 = 15;
/// A file over this many bytes is ranked by its names alone, as the folder's batch read skips it.
pub(super) const DOCUMENT_FILE_BYTES_MAX: u64 = 4 * 1024 * 1024;

/// The documents whose text the folder's index found for the query, read from the folder Rust
/// holds a grant for, by their positions in the snapshot: a path from the page is never read.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DocumentBodiesRequest {
    pub root_path: String,
    /// At most [`DOCUMENT_BODIES_MAX`] positions among the snapshot's documents.
    pub documents: Vec<u32>,
}

/// One keystroke of the documents palette.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RankDocumentsRequest {
    pub stamp: RequestStamp,
    /// At most [`NAME_QUERY_BYTES_MAX`] bytes; words are separated by white space and all must match.
    pub query: String,
    /// At most [`SEARCH_LIMIT_MAX`] rows are returned, whatever this asks.
    pub limit: u32,
    /// The documents the palette lists, one bit per snapshot document, lowest bit first, as
    /// base64; absent lists every one.
    #[cfg_attr(test, ts(optional))]
    #[serde(default)]
    pub kept: Option<String>,
    /// Absent ranks by names, summary, slug and tags alone and is numbered as `documents`; present,
    /// it is numbered as `document-bodies`.
    #[cfg_attr(test, ts(optional))]
    #[serde(default)]
    pub bodies: Option<DocumentBodiesRequest>,
}

impl RankDocumentsRequest {
    fn request_kind(&self) -> RequestKind {
        if self.bodies.is_some() {
            RequestKind::DocumentBodies
        } else {
            RequestKind::Documents
        }
    }
}

/// UTF-16 offsets, as the screen slices its strings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct DocumentMark {
    pub start: u32,
    pub end: u32,
}

impl From<Mark> for DocumentMark {
    fn from(mark: Mark) -> Self {
        Self {
            start: as_count(mark.start),
            end: as_count(mark.end),
        }
    }
}

/// The line of a document's text around its first match, with the match marked in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct DocumentSnippet {
    pub text: String,
    pub mark: DocumentMark,
}

impl From<BodySnippet> for DocumentSnippet {
    fn from(snippet: BodySnippet) -> Self {
        Self {
            text: snippet.text,
            mark: snippet.mark.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct RankedDocumentRow {
    /// The document's position in the snapshot.
    pub document: u32,
    /// 100 at most for a title match, down to 1 for a word deep in a body.
    pub score: f64,
    /// The first word in the title as written.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<DocumentMark>,
    /// The first word in the summary as the snapshot carries it.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<DocumentMark>,
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<DocumentSnippet>,
}

impl From<DocumentMatch> for RankedDocumentRow {
    fn from(found: DocumentMatch) -> Self {
        Self {
            document: as_count(found.position),
            score: found.score,
            title: found.title.map(DocumentMark::from),
            summary: found.summary.map(DocumentMark::from),
            body: found.body.map(DocumentSnippet::from),
        }
    }
}

/// The best rows, best first; ties keep snapshot order. An empty query answers none.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct RankDocumentsReply {
    pub stamp: RequestStamp,
    pub rows: Vec<RankedDocumentRow>,
}

/// One bit per document, refused unless it has exactly the bytes the snapshot's documents need.
fn kept_of(kept: Option<&str>, documents: usize) -> Result<Option<Vec<u8>>, OpenVaultError> {
    let Some(kept) = kept else {
        return Ok(None);
    };
    let bits = STANDARD
        .decode(kept)
        .map_err(|_| OpenVaultError::SearchMalformed)?;
    if bits.len() != documents.div_ceil(8) {
        return Err(OpenVaultError::SearchMalformed);
    }
    Ok(Some(bits))
}

fn is_kept(bits: Option<&[u8]>, position: usize) -> bool {
    bits.is_none_or(|bits| {
        bits.get(position / 8)
            .is_some_and(|byte| byte & (1 << (position % 8)) != 0)
    })
}

/// Refused before any work: a query or list of bodies over its limit.
pub(crate) fn bounded_request(request: &RankDocumentsRequest) -> Result<(), OpenVaultError> {
    bounded(&request.query)?;
    let over_bodies = request.bodies.as_ref().is_some_and(|bodies| {
        bodies.documents.len() > DOCUMENT_BODIES_MAX as usize
            || bodies.root_path.len() > NAME_QUERY_BYTES_MAX as usize
    });
    if over_bodies {
        return Err(OpenVaultError::SearchMalformed);
    }
    Ok(())
}

/// A Markdown file outside every dot folder, as the folder's batch read admits.
pub(super) fn is_visible_markdown(relative: &Path) -> bool {
    relative
        .extension()
        .is_some_and(|extension| extension == "md")
        && !relative
            .components()
            .any(|part| part.as_os_str().to_string_lossy().starts_with('.'))
}

/// The text of one document of the snapshot, read inside the granted `root`; `None` for a file
/// that is gone, not Markdown, in a dot folder, outside the folder through a link, over
/// [`DOCUMENT_FILE_BYTES_MAX`] or not UTF-8, which then ranks by its names alone.
fn read_document(root: &::confined_files::VaultRoot, path: &str) -> Option<String> {
    let relative = normalize_relative_path(path).ok()?;
    if !is_visible_markdown(&relative) {
        return None;
    }
    let file = root.confined_file(&relative)?;
    let size = std::fs::metadata(file.as_path()).ok()?.len();
    if size > DOCUMENT_FILE_BYTES_MAX {
        return None;
    }
    let snapshot = file.read_snapshot().ok()??;
    if snapshot.bytes.len() as u64 > DOCUMENT_FILE_BYTES_MAX {
        return None;
    }
    String::from_utf8(snapshot.bytes).ok()
}

/// Reads each asked document once: O(total bytes read), at most [`DOCUMENT_BODIES_MAX`] files of at
/// most [`DOCUMENT_FILE_BYTES_MAX`]. A folder without a grant is refused as `read-failed`.
fn read_bodies(
    names: &PreparedSnapshot,
    bodies: &DocumentBodiesRequest,
    query: &str,
    cancellation: &Cancellation,
) -> Result<BTreeMap<usize, DocumentBody>, OpenVaultError> {
    let root = canonical_root(&bodies.root_path).map_err(|_| OpenVaultError::ReadFailed)?;
    let root = ::confined_files::VaultRoot::open(&root).map_err(|_| OpenVaultError::ReadFailed)?;
    let mut read = BTreeMap::new();
    for &position in &bodies.documents {
        cancellation.check()?;
        let position = position as usize;
        let Some(path) = names.document_path(position) else {
            continue;
        };
        if let Some(text) = read_document(&root, path) {
            read.insert(position, DocumentBody::of_hit(&text, query));
        }
    }
    Ok(read)
}

/// The ranking job: the body reads, then O(n * w * |fields|) over n documents and w words plus
/// O(|body| * |query|) per body read, then O(m log m) over m matches.
pub(crate) fn rank_documents(
    names: &PreparedSnapshot,
    request: &RankDocumentsRequest,
    cancellation: &Cancellation,
) -> Result<RankDocumentsReply, OpenVaultError> {
    let kept = kept_of(request.kept.as_deref(), names.document_count())?;
    let query = request.query.as_str();
    // A query of white space alone matches nothing, so nothing is read for it.
    let bodies = match &request.bodies {
        Some(bodies) if !query.trim().is_empty() => {
            read_bodies(names, bodies, query, cancellation)?
        }
        _ => BTreeMap::new(),
    };
    cancellation.check()?;
    let rows = names
        .rank_documents(
            query,
            request.limit.min(SEARCH_LIMIT_MAX) as usize,
            |position| is_kept(kept.as_deref(), position),
            &bodies,
            || cancellation.is_cancelled(),
        )
        .map_err(|Stopped| OpenVaultError::Cancelled)?;
    Ok(RankDocumentsReply {
        stamp: request.stamp,
        rows: rows.into_iter().map(RankedDocumentRow::from).collect(),
    })
}

/// Answers one keystroke of the documents palette with ranked rows of the revision it was asked
/// on. Fails with a code: `search-malformed`, `stale-open`, `stale-revision`, `cancelled`,
/// `read-failed` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_rank_documents<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: RankDocumentsRequest,
) -> Result<RankDocumentsReply, String> {
    bounded_request(&request)?;
    let (names, cancellation) =
        state.begin_request(webview.label(), request.stamp, request.request_kind())?;
    Ok(run_on(Pool::Search, move || {
        rank_documents(&names, &request, &cancellation)
    })
    .await?)
}

#[cfg(test)]
mod tests;
