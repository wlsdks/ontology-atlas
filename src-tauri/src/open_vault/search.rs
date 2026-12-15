//! Name search over the open folder: the palette's ranking, the INDEX and documents tree filters
//! and the near-title check over the snapshot of the revision a request names, and the project
//! ranking over the cards its request carries. Every answer comes from `name_match::wire`, which
//! programs standing in for the app call too. Each revision's names are prepared once, on the
//! search pool, as its snapshot arrives; a job reads them and asks its cancellation every 1,024
//! names. No command reads a file.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError, Weak};

use name_match::wire::{self, Answer, Ask, NameList, PreparedSnapshot};
use name_match::{
    rank_project_matches_until, MatchField, ProjectMatchSource, SearchFilter, SearchPage,
    SearchProject, Stopped,
};
use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
#[cfg(test)]
use ts_rs::TS;

use super::pool::{run_on, Pool};
use super::protocol::{OpenVaultError, RequestKind, RequestStamp};
use super::requests::Cancellation;
use super::snapshot::{GraphSnapshot, KindByName};
use super::OpenVaults;

/// The most rows one search reply carries, whatever the request asks.
pub(crate) const SEARCH_LIMIT_MAX: u32 = 200;
/// The longest query or title a name filter or near-title request may carry, in UTF-8 bytes.
pub(crate) const NAME_QUERY_BYTES_MAX: u32 = 4096;
/// The most project cards one ranking request may carry.
pub(crate) const PROJECT_CARDS_MAX: u32 = 2000;
/// The largest ranking request body, checked before it is parsed.
pub(crate) const PROJECT_REQUEST_BYTES_MAX: u32 = 1024 * 1024;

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
}

/// Which list a tree filter reads: the concepts of the snapshot or its documents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum NameFilterList {
    Concepts,
    Documents,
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

/// The title being typed for a new concept of `kind`, compared with the snapshot's concepts of
/// that kind; kind `other` answers nothing.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SimilarTitleRequest {
    pub stamp: RequestStamp,
    /// At most [`NAME_QUERY_BYTES_MAX`] bytes.
    pub title: String,
    #[cfg_attr(test, ts(type = "NodeKind"))]
    pub kind: KindByName,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SimilarTitleFound {
    /// The concept's position in the snapshot.
    pub node: u32,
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

/// One project as the ranking reads it.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectCard {
    pub slug: String,
    pub name: String,
    #[cfg_attr(test, ts(optional))]
    pub name_en: Option<String>,
    /// Every `display_<locale>` value.
    pub display_names: Vec<String>,
    #[cfg_attr(test, ts(optional))]
    pub description: Option<String>,
    pub tags: Vec<String>,
    pub stack: Vec<String>,
    #[cfg_attr(test, ts(optional))]
    pub category: Option<String>,
    /// Milliseconds since the epoch; ties go to the later one. Absent for a date that is not one.
    #[cfg_attr(test, ts(optional))]
    pub updated_at_ms: Option<f64>,
}

/// One keystroke of a project search, with every card it ranks; a newer number of the same window
/// outdates it. At most [`PROJECT_CARDS_MAX`] cards in a body of at most
/// [`PROJECT_REQUEST_BYTES_MAX`] bytes, sent as UTF-8 JSON bytes.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RankProjectsRequest {
    pub request: u32,
    pub query: String,
    pub projects: Vec<ProjectCard>,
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
    /// The card's position in the request.
    pub project: u32,
    /// 7 exact name to 3 Hangul-aware substring, 2 description, tag, stack or category, 1 slug.
    pub score: u8,
    pub field: SearchField,
    pub source: ProjectSource,
    /// The name or field text as written.
    pub text: String,
}

/// Every matching card, best first: the screen filters the cards before it asks and cuts the
/// rows after. An empty query answers no rows, since recency order is the screen's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct RankProjectsReply {
    pub request: u32,
    pub rows: Vec<ProjectRow>,
    pub total: u32,
}

/// The prepared names of each snapshot still held, keyed by the snapshot itself: a revision's
/// names live exactly as long as some open or job holds its snapshot.
type PreparedEntry = (Weak<GraphSnapshot>, Arc<PreparedSnapshot>);
static PREPARED: Mutex<Vec<PreparedEntry>> = Mutex::new(Vec::new());

/// The snapshot's prepared names, built on first use: O(names) once per revision.
pub(crate) fn prepared_of(snapshot: &Arc<GraphSnapshot>) -> Arc<PreparedSnapshot> {
    let mut held = PREPARED.lock().unwrap_or_else(PoisonError::into_inner);
    held.retain(|(snapshot, _)| snapshot.strong_count() > 0);
    if let Some((_, prepared)) = held
        .iter()
        .find(|(held, _)| std::ptr::eq(held.as_ptr(), Arc::as_ptr(snapshot)))
    {
        return Arc::clone(prepared);
    }
    let prepared = Arc::new(PreparedSnapshot::new(snapshot));
    held.push((Arc::downgrade(snapshot), Arc::clone(&prepared)));
    prepared
}

fn as_count(count: usize) -> u32 {
    u32::try_from(count).unwrap_or(u32::MAX)
}

fn reply_of(stamp: RequestStamp, page: SearchPage) -> SearchReply {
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
    }
}

/// Asks `ask` of the revision, refused as `cancelled` once a newer request of its kind, another
/// open or a closed window outdates it.
fn answer_on(
    snapshot: &Arc<GraphSnapshot>,
    ask: &Ask,
    cancellation: &Cancellation,
) -> Result<Answer, OpenVaultError> {
    let prepared = prepared_of(snapshot);
    cancellation.check()?;
    wire::answer(&prepared, ask, || cancellation.is_cancelled())
        .map_err(|Stopped| OpenVaultError::Cancelled)
}

/// The search job: O(names * |query|) over the revision's prepared names.
pub(crate) fn search_snapshot(
    snapshot: &Arc<GraphSnapshot>,
    request: &SearchRequest,
    cancellation: &Cancellation,
) -> Result<SearchReply, OpenVaultError> {
    let ask = Ask::Search {
        query: request.query.clone(),
        filter: SearchFilter {
            kinds: request.kinds.iter().cloned().collect(),
            project_ids: request.project_ids.iter().cloned().collect(),
        },
        limit: request.limit.min(SEARCH_LIMIT_MAX) as usize,
    };
    match answer_on(snapshot, &ask, cancellation)? {
        Answer::Search(page) => Ok(reply_of(request.stamp, page)),
        _ => Err(OpenVaultError::SearchFailed),
    }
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
    snapshot: &Arc<GraphSnapshot>,
    request: &NameFilterRequest,
    cancellation: &Cancellation,
) -> Result<Vec<u8>, OpenVaultError> {
    let ask = Ask::NameFilter {
        list: match request.list {
            NameFilterList::Concepts => NameList::Concepts,
            NameFilterList::Documents => NameList::Documents,
        },
        query: request.query.clone(),
    };
    match answer_on(snapshot, &ask, cancellation)? {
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

/// The near-title job: O(concepts * words).
pub(crate) fn similar_title(
    snapshot: &Arc<GraphSnapshot>,
    request: &SimilarTitleRequest,
    cancellation: &Cancellation,
) -> Result<SimilarTitleReply, OpenVaultError> {
    let ask = Ask::SimilarTitle {
        title: request.title.clone(),
        kind: request.kind.0,
    };
    match answer_on(snapshot, &ask, cancellation)? {
        Answer::SimilarTitle(found) => Ok(SimilarTitleReply {
            stamp: request.stamp,
            found: found.map(|found| SimilarTitleFound {
                node: as_count(found.candidate),
                score: found.score,
            }),
        }),
        _ => Err(OpenVaultError::SearchFailed),
    }
}

/// Reads a ranking request body: refused as `search-malformed` when it is over
/// [`PROJECT_REQUEST_BYTES_MAX`] (before parsing), is not the request's JSON, or carries more
/// than [`PROJECT_CARDS_MAX`] cards.
pub(crate) fn read_project_request(body: &[u8]) -> Result<RankProjectsRequest, OpenVaultError> {
    if body.len() > PROJECT_REQUEST_BYTES_MAX as usize {
        return Err(OpenVaultError::SearchMalformed);
    }
    let request: RankProjectsRequest =
        serde_json::from_slice(body).map_err(|_| OpenVaultError::SearchMalformed)?;
    if request.projects.len() > PROJECT_CARDS_MAX as usize {
        return Err(OpenVaultError::SearchMalformed);
    }
    Ok(request)
}

/// The ranking job: O(cards * fields * |query|), then O(m log m) over m matches.
pub(crate) fn rank_projects(
    request: &RankProjectsRequest,
    cancellation: &Cancellation,
) -> Result<RankProjectsReply, OpenVaultError> {
    let projects: Vec<SearchProject> = request
        .projects
        .iter()
        .map(|card| SearchProject {
            slug: card.slug.clone(),
            name: card.name.clone(),
            name_en: card.name_en.clone(),
            display_names: card.display_names.clone(),
            description: card.description.clone(),
            tags: card.tags.clone(),
            stack: card.stack.clone(),
            category: card.category.clone(),
            updated_at_ms: card.updated_at_ms.unwrap_or(f64::NAN),
        })
        .collect();
    cancellation.check()?;
    let ranked =
        rank_project_matches_until(&projects, &request.query, || cancellation.is_cancelled())
            .map_err(|Stopped| OpenVaultError::Cancelled)?;
    Ok(RankProjectsReply {
        request: request.request,
        total: as_count(ranked.len()),
        rows: ranked
            .into_iter()
            .map(|found| ProjectRow {
                project: as_count(found.project),
                score: found.score,
                field: found.field.into(),
                source: found.source.into(),
                text: found.text,
            })
            .collect(),
    })
}

/// The ranking command without Tauri: reads the body, numbers it for `window`, ranks on the search
/// pool.
pub(crate) async fn answer_rank_projects(
    state: &OpenVaults,
    window: &str,
    body: &[u8],
) -> Result<RankProjectsReply, OpenVaultError> {
    let request = read_project_request(body)?;
    let cancellation = state.begin_projects(window, request.request)?;
    run_on(Pool::Search, move || rank_projects(&request, &cancellation)).await
}

/// Answers one keystroke of the palette with ranked rows of the revision it was asked on. Fails
/// with a code: `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_search<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: SearchRequest,
) -> Result<SearchReply, String> {
    let (snapshot, cancellation) =
        state.begin_request(webview.label(), request.stamp, RequestKind::Search)?;
    Ok(run_on(Pool::Search, move || {
        search_snapshot(&snapshot, &request, &cancellation)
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
    let (snapshot, cancellation) =
        state.begin_request(webview.label(), request.stamp, request.list.request_kind())?;
    let reply = run_on(Pool::Search, move || {
        filter_names(&snapshot, &request, &cancellation)
    })
    .await?;
    Ok(Response::new(reply))
}

/// Answers the title being typed with the one close concept of its kind, if any. Fails with a
/// code: `search-malformed`, `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_similar_title<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: SimilarTitleRequest,
) -> Result<SimilarTitleReply, String> {
    bounded(&request.title)?;
    let (snapshot, cancellation) =
        state.begin_request(webview.label(), request.stamp, RequestKind::SimilarTitle)?;
    Ok(run_on(Pool::Search, move || {
        similar_title(&snapshot, &request, &cancellation)
    })
    .await?)
}

/// Ranks the project cards a request carries (UTF-8 JSON as the raw body). Fails with a code:
/// `search-malformed`, `cancelled` (a newer number of this window, or a reload) or
/// `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_rank_projects<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: Request<'_>,
) -> Result<RankProjectsReply, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::SearchMalformed.into());
    };
    Ok(answer_rank_projects(&state, webview.label(), body).await?)
}

/// Prepares a new revision's names ahead of its first keystroke, on the search pool.
pub(crate) fn prepare_names(snapshot: Arc<GraphSnapshot>) {
    tauri::async_runtime::spawn(async move {
        let built = run_on(Pool::Search, move || {
            prepared_of(&snapshot);
            Ok(())
        })
        .await;
        if let Err(error) = built {
            log::warn!("open-vault names were not prepared: {}", error.code());
        }
    });
}

#[cfg(test)]
#[path = "search_tests.rs"]
mod tests;
