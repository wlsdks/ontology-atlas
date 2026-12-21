//! Name search over the open folder: the palettes' concept and project rankings, the INDEX and
//! documents tree filters and the near-title check, each over the snapshot of the revision a
//! request names. Every answer comes from `name_match::wire`, which
//! programs standing in for the app call too. Each revision's names are prepared once, as its
//! snapshot arrives; a job reads them and asks its cancellation every 1,024 names. No command reads a file.

use std::collections::BTreeMap;

use name_match::narrowing::{FilterKey, GitMarks, NarrowedAsk};
use name_match::wire::{self, Answer, Ask, NameList};
use name_match::{MatchField, ProjectMatchSource, ProjectPage, SearchFilter, SearchPage, Stopped};
use serde::{Deserialize, Serialize};
use tauri::ipc::Response;
#[cfg(test)]
use ts_rs::TS;

use super::OpenVaults;
use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, RequestKind, RequestStamp};
use super::requests::Cancellation;
use super::snapshot::{KindByName, PreparedSnapshot};
use filters::{
    FilteredSearchRequest, OfferedRow, SetAsideRow, ValueCountRow, offer_words, reply_parts,
    resolve,
};

pub(crate) mod desk;
pub(crate) mod documents;
pub(crate) mod filters;

#[cfg(test)]
pub(crate) use documents::{
    DOCUMENT_BODIES_MAX, DocumentBodiesRequest, DocumentMark, DocumentSnippet, RankDocumentsReply,
    RankDocumentsRequest, RankedDocumentRow,
};

/// The most rows one search reply carries, whatever the request asks.
pub(crate) const SEARCH_LIMIT_MAX: u32 = 200;
/// The longest query or title a name filter or near-title request may carry, in UTF-8 bytes.
pub(crate) const NAME_QUERY_BYTES_MAX: u32 = 4096;

/// One keystroke's search: the query, the kinds and projects a row must belong to (empty lets
/// every one through) and how many rows to return.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchRequest {
    pub stamp: RequestStamp,
    pub query: String,
    #[cfg_attr(test, ts(type = "Array<NodeKind>"))]
    pub kinds: Vec<String>,
    pub project_ids: Vec<String>,
    /// At most [`SEARCH_LIMIT_MAX`].
    pub limit: u32,
}

/// Which part of a node or project carried the match.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SearchField {
    Name,
    Summary,
    Id,
}

impl From<MatchField> for SearchField {
    fn from(field: MatchField) -> Self {
        match field {
            MatchField::Name => SearchField::Name,
            MatchField::Summary => SearchField::Summary,
            MatchField::Id => SearchField::Id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SearchEvidence {
    pub field: SearchField,
    /// The name, summary or id text as written.
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SearchRow {
    /// The node's position in the snapshot.
    pub node: u32,
    /// 7 exact name to 3 Hangul-aware substring, 2 summary, 1 id, 0 for an empty query.
    pub score: u8,
    /// Absent for an empty query, where nothing was matched.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matched: Option<SearchEvidence>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchReply {
    pub stamp: RequestStamp,
    pub rows: Vec<SearchRow>,
    /// Every match, not only the rows returned.
    pub total: u32,
    /// `total` per node kind.
    #[cfg_attr(test, ts(type = "Partial<Record<NodeKind, number>>"))]
    pub total_by_kind: BTreeMap<String, u32>,
    /// Every concept of the revision, before any filter or query: the head reads "{total} of
    /// {conceptCount}".
    pub concept_count: u32,
    /// Per value of the counted filter, in its pill's order; present when a request names one.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counts: Option<Vec<ValueCountRow>>,
    /// The one offered row; present when the typed words name a value.
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offered: Option<OfferedRow>,
    /// Active values that narrowed nothing, and why.
    #[cfg_attr(test, ts(optional, as = "Option<Vec<SetAsideRow>>"))]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub set_aside: Vec<SetAsideRow>,
}

/// Which list a tree filter or a near-title check reads: the concepts of the snapshot or its
/// documents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum NameFilterList {
    Concepts,
    Documents,
}

impl From<NameFilterList> for NameList {
    fn from(list: NameFilterList) -> Self {
        match list {
            NameFilterList::Concepts => NameList::Concepts,
            NameFilterList::Documents => NameList::Documents,
        }
    }
}

impl NameFilterList {
    /// Each list's filter has its own kind, numbered on its own (`nextRequestNumber`).
    pub(crate) fn request_kind(self) -> RequestKind {
        match self {
            NameFilterList::Concepts => RequestKind::IndexFilter,
            NameFilterList::Documents => RequestKind::DocumentsFilter,
        }
    }
}

/// One keystroke of a tree filter. The reply is bytes: the stamp as three `u32` LE, a `u32`
/// entry count, then one bit per entry of the list, lowest bit first. A concept is kept by a
/// name or its id slug (an empty query keeps none); a document by a name, its slug or its path
/// (an empty query keeps all). Numbered as an `index-filter` for the concepts and a
/// `documents-filter` for the documents, so one filter never cancels the other.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct NameFilterRequest {
    pub stamp: RequestStamp,
    pub list: NameFilterList,
    /// At most [`NAME_QUERY_BYTES_MAX`] bytes.
    pub query: String,
}

/// The title being typed for a new concept of `kind`, compared with the snapshot's entries of that
/// kind: its concepts, or its documents where the answer is a document to open, so a closer concept
/// that no document defines never hides one. Kind `other` answers nothing.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SimilarTitleRequest {
    pub stamp: RequestStamp,
    pub list: NameFilterList,
    /// At most [`NAME_QUERY_BYTES_MAX`] bytes.
    pub title: String,
    #[cfg_attr(test, ts(type = "NodeKind"))]
    pub kind: KindByName,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SimilarTitleFound {
    /// The entry's position in the list asked.
    pub position: u32,
    /// 1 for an equal title after normalisation, otherwise the share of words in common.
    pub score: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SimilarTitleReply {
    pub stamp: RequestStamp,
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub found: Option<SimilarTitleFound>,
}

/// One keystroke of a project search over the projects of the snapshot.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RankProjectsRequest {
    pub stamp: RequestStamp,
    pub query: String,
    /// Only the hubs or only the others; absent lets every project through.
    #[cfg_attr(test, ts(optional))]
    pub is_hub: Option<bool>,
    /// At most [`SEARCH_LIMIT_MAX`].
    pub limit: u32,
}

/// Which of a project's fields matched.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum ProjectSource {
    Name,
    NameEn,
    Description,
    Tags,
    Stack,
    Category,
    Slug,
}

impl From<ProjectMatchSource> for ProjectSource {
    fn from(source: ProjectMatchSource) -> Self {
        match source {
            ProjectMatchSource::Name => ProjectSource::Name,
            ProjectMatchSource::NameEn => ProjectSource::NameEn,
            ProjectMatchSource::Description => ProjectSource::Description,
            ProjectMatchSource::Tags => ProjectSource::Tags,
            ProjectMatchSource::Stack => ProjectSource::Stack,
            ProjectMatchSource::Category => ProjectSource::Category,
            ProjectMatchSource::Slug => ProjectSource::Slug,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct ProjectRow {
    /// The project's position in the snapshot's projects.
    pub project: u32,
    /// 7 exact name to 3 Hangul-aware substring, 2 description, tag, stack or category, 1 slug.
    pub score: u8,
    pub field: SearchField,
    pub source: ProjectSource,
    /// The name or field text as written.
    pub text: String,
}

/// The best matching projects, best first. An empty query answers no rows, since recency order is
/// the screen's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct RankProjectsReply {
    pub stamp: RequestStamp,
    pub rows: Vec<ProjectRow>,
    /// Every match, not only the rows returned.
    pub total: u32,
}

fn as_count(count: usize) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}

fn reply_of(stamp: RequestStamp, page: SearchPage, concept_count: usize) -> SearchReply {
    SearchReply {
        stamp,
        rows: page
            .hits
            .into_iter()
            .map(|hit| SearchRow {
                node: as_count(hit.node),
                score: hit.score,
                matched: hit.matched.map(|evidence| SearchEvidence {
                    field: evidence.field.into(),
                    text: evidence.text,
                }),
            })
            .collect(),
        total: as_count(page.total),
        total_by_kind: page
            .total_by_kind
            .into_iter()
            .map(|(kind, count)| (kind, as_count(count)))
            .collect(),
        concept_count: as_count(concept_count),
        counts: None,
        offered: None,
        set_aside: Vec::new(),
    }
}

/// Asks `ask` of the revision, refused as `cancelled` once a newer request of its kind, another
/// open or a closed window outdates it.
fn answer_on(
    names: &PreparedSnapshot,
    ask: &Ask,
    cancellation: &Cancellation,
) -> Result<Answer, OpenVaultError> {
    cancellation.check()?;
    wire::answer(names, ask, || cancellation.is_cancelled())
        .map_err(|Stopped| OpenVaultError::Cancelled)
}

fn plain_filter(request: &SearchRequest) -> SearchFilter {
    SearchFilter {
        kinds: request.kinds.iter().cloned().collect(),
        project_ids: request.project_ids.iter().cloned().collect(),
    }
}

/// The search job: O(names * |query|) over the revision's prepared names.
pub(crate) fn search_snapshot(
    names: &PreparedSnapshot,
    request: &SearchRequest,
    cancellation: &Cancellation,
) -> Result<SearchReply, OpenVaultError> {
    let ask = Ask::Search {
        query: request.query.clone(),
        filter: plain_filter(request),
        limit: request.limit.min(SEARCH_LIMIT_MAX) as usize,
    };
    match answer_on(names, &ask, cancellation)? {
        Answer::Search(page) => Ok(reply_of(request.stamp, page, names.concept_count())),
        _ => Err(OpenVaultError::SearchFailed),
    }
}

/// The map palette's job: today's search when the request adds nothing, else one pass that also
/// narrows and counts (`name_match::narrowing`), and one more to count an offered row. `git` is
/// what Git said of the revision, read before the job.
pub(crate) fn filtered_search(
    names: &PreparedSnapshot,
    request: &FilteredSearchRequest,
    git: GitMarks,
    cancellation: &Cancellation,
) -> Result<SearchReply, OpenVaultError> {
    if request.is_plain() {
        return search_snapshot(names, &request.search, cancellation);
    }
    let resolved = request
        .filters
        .as_ref()
        .map(|filters| resolve(names, filters));
    let (narrowing, missing) = resolved
        .map(|resolved| (resolved.narrowing, resolved.missing))
        .unwrap_or_default();
    let ask = NarrowedAsk {
        query: request.search.query.clone(),
        limit: request.search.limit.min(SEARCH_LIMIT_MAX) as usize,
        filter: plain_filter(&request.search),
        narrowing,
        count: request.count.map(FilterKey::from),
        offer: request
            .offer
            .as_deref()
            .map(|shown| offer_words(names, shown)),
        git,
    };
    cancellation.check()?;
    let page = names
        .narrowed(&ask, || cancellation.is_cancelled())
        .map_err(|Stopped| OpenVaultError::Cancelled)?;
    let parts = reply_parts(names, &page, missing);
    Ok(SearchReply {
        counts: parts.counts,
        offered: parts.offered,
        set_aside: parts.set_aside,
        ..reply_of(request.search.stamp, page.page, page.concept_count)
    })
}

/// A query or title over [`NAME_QUERY_BYTES_MAX`] is refused before any work.
fn bounded(text: &str) -> Result<(), OpenVaultError> {
    if text.len() > NAME_QUERY_BYTES_MAX as usize {
        Err(OpenVaultError::SearchMalformed)
    } else {
        Ok(())
    }
}

/// The filter job: one pass over the list, O(entries * |query|); the reply holds one bit per
/// entry of the snapshot's list, whatever the request.
pub(crate) fn filter_names(
    names: &PreparedSnapshot,
    request: &NameFilterRequest,
    cancellation: &Cancellation,
) -> Result<Vec<u8>, OpenVaultError> {
    let ask = Ask::NameFilter {
        list: request.list.into(),
        query: request.query.clone(),
    };
    match answer_on(names, &ask, cancellation)? {
        Answer::NameFilter(matches) => {
            let RequestStamp {
                open_id,
                revision,
                request,
            } = request.stamp;
            Ok(wire::encode_name_filter_reply(
                [open_id, revision, request],
                &matches,
            ))
        }
        _ => Err(OpenVaultError::SearchFailed),
    }
}

/// The near-title job: O(entries * words).
pub(crate) fn similar_title(
    names: &PreparedSnapshot,
    request: &SimilarTitleRequest,
    cancellation: &Cancellation,
) -> Result<SimilarTitleReply, OpenVaultError> {
    let ask = Ask::SimilarTitle {
        list: request.list.into(),
        title: request.title.clone(),
        kind: request.kind.0,
    };
    match answer_on(names, &ask, cancellation)? {
        Answer::SimilarTitle(found) => Ok(SimilarTitleReply {
            stamp: request.stamp,
            found: found.map(|found| SimilarTitleFound {
                position: as_count(found.candidate),
                score: found.score,
            }),
        }),
        _ => Err(OpenVaultError::SearchFailed),
    }
}

fn project_reply_of(stamp: RequestStamp, page: ProjectPage) -> RankProjectsReply {
    RankProjectsReply {
        stamp,
        total: as_count(page.total),
        rows: page
            .hits
            .into_iter()
            .map(|found| ProjectRow {
                project: as_count(found.project),
                score: found.score,
                field: found.field.into(),
                source: found.source.into(),
                text: found.text,
            })
            .collect(),
    }
}

/// The ranking job: O(projects * fields * |query|), then O(m log m) over m matches.
pub(crate) fn rank_projects(
    names: &PreparedSnapshot,
    request: &RankProjectsRequest,
    cancellation: &Cancellation,
) -> Result<RankProjectsReply, OpenVaultError> {
    let ask = Ask::Projects {
        query: request.query.clone(),
        is_hub: request.is_hub,
        limit: request.limit.min(SEARCH_LIMIT_MAX) as usize,
    };
    match answer_on(names, &ask, cancellation)? {
        Answer::Projects(page) => Ok(project_reply_of(request.stamp, page)),
        _ => Err(OpenVaultError::SearchFailed),
    }
}

/// Answers one keystroke of the palette with ranked rows of the revision it was asked on, and, on
/// the map, its filters' counts and offered row. A request with an active Changed or Code changed
/// value waits for Git's read of the revision; counts and the offered row never wait. Fails with a
/// code: `search-malformed`, `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_search(
    webview: tauri::Webview,
    state: tauri::State<'_, OpenVaults>,
    request: FilteredSearchRequest,
) -> Result<SearchReply, String> {
    request.bounded()?;
    let (names, cancellation) =
        state.begin_request(webview.label(), request.search.stamp, RequestKind::Search)?;
    let git = match request.git.filter(|_| request.reads_git()) {
        Some(look) => {
            let at = super::protocol::OpenVaultIdentity {
                open_id: request.search.stamp.open_id,
                revision: request.search.stamp.revision,
            };
            super::evidence::search_marks(&webview, at, look, request.waits_for_git()).await?
        }
        None => GitMarks::reading(),
    };
    Ok(run_on(Pool::Search, move || {
        filtered_search(&names, &request, git, &cancellation)
    })
    .await?)
}

/// Answers one keystroke of the INDEX or documents tree filter with the reply bytes of
/// [`NameFilterRequest`]. Fails with a code: `search-malformed`, `stale-open`, `stale-revision`,
/// `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_name_filter<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: NameFilterRequest,
) -> Result<Response, String> {
    bounded(&request.query)?;
    let (names, cancellation) =
        state.begin_request(webview.label(), request.stamp, request.list.request_kind())?;
    let reply = run_on(Pool::Search, move || {
        filter_names(&names, &request, &cancellation)
    })
    .await?;
    Ok(Response::new(reply))
}

/// Answers the title being typed with the one close concept or document of its kind, if any. Fails with a
/// code: `search-malformed`, `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_similar_title<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: SimilarTitleRequest,
) -> Result<SimilarTitleReply, String> {
    bounded(&request.title)?;
    let (names, cancellation) =
        state.begin_request(webview.label(), request.stamp, RequestKind::SimilarTitle)?;
    Ok(run_on(Pool::Search, move || {
        similar_title(&names, &request, &cancellation)
    })
    .await?)
}

/// Answers one keystroke of a palette with ranked projects of the revision it was asked on. Fails
/// with a code: `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_rank_projects<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: RankProjectsRequest,
) -> Result<RankProjectsReply, String> {
    let (names, cancellation) =
        state.begin_request(webview.label(), request.stamp, RequestKind::Projects)?;
    Ok(run_on(Pool::Search, move || {
        rank_projects(&names, &request, &cancellation)
    })
    .await?)
}

#[cfg(test)]
#[path = "search_tests.rs"]
mod tests;
