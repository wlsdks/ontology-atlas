//! Name search over the open folder, the palette's ranking (`name-match`) over the snapshot of the
//! revision a request names. Each revision's name index is built once, on the search pool, as
//! its snapshot arrives; a search reads it and asks its cancellation every 1,024 names.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError, Weak};

use name_match::{MatchField, OntologyIndex, SearchFilter, SearchNode, SearchPage};
use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use super::pool::{run_on, Pool};
use super::protocol::{OpenVaultError, RequestKind, RequestStamp};
use super::requests::Cancellation;
use super::snapshot::{GraphSnapshot, NodeKind};
use super::OpenVaults;

/// The most rows one reply carries, whatever the request asks.
pub(crate) const SEARCH_LIMIT_MAX: u32 = 200;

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

/// Which part of a node carried the match.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SearchField {
    Name,
    Summary,
    Id,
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

fn kind_name(kind: NodeKind) -> &'static str {
    match kind {
        NodeKind::Project => "project",
        NodeKind::Domain => "domain",
        NodeKind::Capability => "capability",
        NodeKind::Element => "element",
        NodeKind::Document => "document",
        NodeKind::VaultReadme => "vault-readme",
        NodeKind::Other => "other",
    }
}

/// The snapshot's nodes as the search reads them: the first name is the title, the others its
/// display names in the order the WebView listed them.
fn search_nodes(snapshot: &GraphSnapshot) -> Vec<SearchNode> {
    (0..snapshot.node_count())
        .map(|position| {
            let names = snapshot
                .node_names
                .get(position)
                .map(Vec::as_slice)
                .unwrap_or_default();
            let (title, display_locales) = match names.split_first() {
                Some((title, others)) => (title.clone(), others.to_vec()),
                None => (String::new(), Vec::new()),
            };
            let project_ids = snapshot
                .node_projects
                .get(position)
                .into_iter()
                .flatten()
                .filter_map(|&project| snapshot.project_ids.get(project as usize).cloned())
                .collect();
            SearchNode {
                id: snapshot.node_ids.get(position).cloned().unwrap_or_default(),
                kind: snapshot
                    .node_kinds
                    .get(position)
                    .map_or("other", |&kind| kind_name(kind))
                    .to_string(),
                title,
                display: None,
                display_locales,
                summary: snapshot
                    .node_summaries
                    .get(position)
                    .filter(|summary| !summary.is_empty())
                    .cloned(),
                project_ids,
            }
        })
        .collect()
}

/// The name index of each snapshot still held, keyed by the snapshot itself: a revision's index
/// lives exactly as long as some open or job holds its snapshot.
static NAME_INDEXES: Mutex<Vec<(Weak<GraphSnapshot>, Arc<OntologyIndex>)>> = Mutex::new(Vec::new());

/// The snapshot's name index, built on first use: O(names) once per revision.
pub(crate) fn name_index_of(snapshot: &Arc<GraphSnapshot>) -> Arc<OntologyIndex> {
    let mut indexes = NAME_INDEXES.lock().unwrap_or_else(PoisonError::into_inner);
    indexes.retain(|(held, _)| held.strong_count() > 0);
    if let Some((_, index)) = indexes
        .iter()
        .find(|(held, _)| std::ptr::eq(held.as_ptr(), Arc::as_ptr(snapshot)))
    {
        return Arc::clone(index);
    }
    let index = Arc::new(OntologyIndex::new(&search_nodes(snapshot)));
    indexes.push((Arc::downgrade(snapshot), Arc::clone(&index)));
    index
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
                    field: match evidence.field {
                        MatchField::Name => SearchField::Name,
                        MatchField::Summary => SearchField::Summary,
                        MatchField::Id => SearchField::Id,
                    },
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

/// The search job: O(names * |query|) over the revision's index, refused as `cancelled` once a
/// newer search, another open or a closed window outdates it.
pub(crate) fn search_snapshot(
    snapshot: &Arc<GraphSnapshot>,
    request: &SearchRequest,
    cancellation: &Cancellation,
) -> Result<SearchReply, OpenVaultError> {
    let index = name_index_of(snapshot);
    cancellation.check()?;
    let filter = SearchFilter {
        kinds: request.kinds.iter().cloned().collect(),
        project_ids: request.project_ids.iter().cloned().collect(),
    };
    let limit = request.limit.min(SEARCH_LIMIT_MAX) as usize;
    let page = index
        .search_until(&request.query, limit, &filter, || {
            cancellation.is_cancelled()
        })
        .ok_or(OpenVaultError::Cancelled)?;
    Ok(reply_of(request.stamp, page))
}

/// Answers one keystroke of the palette with ranked rows of the revision it was asked on. Fails
/// with a code: `stale-open`, `stale-revision`, `cancelled` or `search-failed`.
#[tauri::command]
pub(crate) async fn open_vault_search(
    webview: tauri::Webview,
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

/// Builds a new revision's name index ahead of its first keystroke, on the search pool.
pub(crate) fn prepare_name_index(snapshot: Arc<GraphSnapshot>) {
    tauri::async_runtime::spawn(async move {
        let built = run_on(Pool::Search, move || {
            name_index_of(&snapshot);
            Ok(())
        })
        .await;
        if let Err(error) = built {
            log::warn!("open-vault name index was not prepared: {}", error.code());
        }
    });
}

#[cfg(test)]
#[path = "search_tests.rs"]
mod tests;
