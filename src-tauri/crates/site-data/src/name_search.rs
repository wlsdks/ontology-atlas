//! The open folder's name commands for `serve`, answered by the code the app's commands call
//! (`name_match::wire` and the project ranking beside it). A snapshot's bytes come in once and are
//! prepared; every later question names the one it asks by the number this program gave it.
//!
//! ```text
//! {"command":"open_vault_snapshot","bytes":<base64>}          -> {"ok":{"snapshot":1,"openId":0}}
//! {"command":"open_vault_search","snapshot":1,"request":…}    -> {"ok":<SearchReply>}
//! {"command":"open_vault_name_filter","snapshot":1,"request":…} -> {"ok":"<base64 reply bytes>"}
//! {"command":"open_vault_similar_title","snapshot":1,"request":…} -> {"ok":<SimilarTitleReply>}
//! {"command":"open_vault_rank_projects","request":…}          -> {"ok":<RankProjectsReply>}
//! ```
//!
//! A request and a reply are the ones `src/shared/lib/open-vault/open-vault-protocol.ts` types, and
//! an error is the code the command fails with. What depends on the window, its open, revision and
//! request numbers and its size limits, is the caller's.

use std::collections::{BTreeMap, VecDeque};

use name_match::wire::{
    answer, decode_snapshot, encode_name_filter_reply, Answer, Ask, NameList, NodeKind,
    PreparedSnapshot,
};
use name_match::{
    rank_project_matches, MatchEvidence, MatchField, SearchFilter, SearchPage, SearchProject,
};
use serde::{Deserialize, Serialize};

/// The snapshots held at once: more than the folders one test's pages have open together.
pub(crate) const SNAPSHOTS_HELD: usize = 8;

/// The question names a snapshot this program never had or has since let go.
pub(crate) const NOT_HELD: &str = "snapshot-not-held";
const SNAPSHOT_MALFORMED: &str = "snapshot-malformed";
const SEARCH_MALFORMED: &str = "search-malformed";
const SEARCH_FAILED: &str = "search-failed";

/// The last [`SNAPSHOTS_HELD`] snapshots sent, the newest last.
#[derive(Default)]
pub(crate) struct HeldSnapshots {
    held: VecDeque<(u32, PreparedSnapshot)>,
    last: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HeldSnapshot {
    snapshot: u32,
    /// The open the body continues, 0 for a new one; the caller keeps the opens.
    open_id: u32,
}

/// What a search reply repeats of the request it answers.
#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Stamp {
    open_id: u32,
    revision: u32,
    request: u32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchRequest {
    stamp: Stamp,
    query: String,
    kinds: Vec<String>,
    project_ids: Vec<String>,
    limit: usize,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum List {
    Concepts,
    Documents,
}

#[derive(Debug, Deserialize)]
pub(crate) struct NameFilterRequest {
    stamp: Stamp,
    list: List,
    query: String,
}

#[derive(Debug, Deserialize)]
pub(crate) struct SimilarTitleRequest {
    stamp: Stamp,
    title: String,
    kind: String,
}

#[derive(Debug, Deserialize)]
struct RankProjectsRequest {
    request: u32,
    query: String,
    projects: Vec<ProjectCard>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProjectCard {
    slug: String,
    name: String,
    name_en: Option<String>,
    display_names: Vec<String>,
    description: Option<String>,
    tags: Vec<String>,
    stack: Vec<String>,
    category: Option<String>,
    updated_at_ms: Option<f64>,
}

#[derive(Debug, Serialize)]
struct Evidence {
    field: &'static str,
    text: String,
}

#[derive(Debug, Serialize)]
struct SearchRow {
    node: usize,
    score: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    matched: Option<Evidence>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchReply {
    stamp: Stamp,
    rows: Vec<SearchRow>,
    total: usize,
    total_by_kind: BTreeMap<String, usize>,
}

#[derive(Debug, Serialize)]
struct SimilarTitleFound {
    node: usize,
    score: f64,
}

#[derive(Debug, Serialize)]
pub(crate) struct SimilarTitleReply {
    stamp: Stamp,
    #[serde(skip_serializing_if = "Option::is_none")]
    found: Option<SimilarTitleFound>,
}

#[derive(Debug, Serialize)]
struct ProjectRow {
    project: usize,
    score: u8,
    field: &'static str,
    source: &'static str,
    text: String,
}

#[derive(Debug, Serialize)]
pub(crate) struct RankProjectsReply {
    request: u32,
    rows: Vec<ProjectRow>,
    total: usize,
}

impl HeldSnapshots {
    /// Prepares a snapshot body and holds it, letting the oldest go. O(the body's bytes).
    pub(crate) fn hold(&mut self, body: &[u8]) -> Result<HeldSnapshot, &'static str> {
        let message = decode_snapshot(body).map_err(|_| SNAPSHOT_MALFORMED)?;
        self.last = self.last.wrapping_add(1);
        self.held
            .push_back((self.last, PreparedSnapshot::new(&message.snapshot)));
        if self.held.len() > SNAPSHOTS_HELD {
            self.held.pop_front();
        }
        Ok(HeldSnapshot {
            snapshot: self.last,
            open_id: message.open_id,
        })
    }

    /// Nothing here outdates a question, so it is never stopped: the caller drops a late answer.
    fn ask(&self, snapshot: u32, ask: &Ask) -> Result<Answer, &'static str> {
        let (_, prepared) = self
            .held
            .iter()
            .find(|(number, _)| *number == snapshot)
            .ok_or(NOT_HELD)?;
        answer(prepared, ask, || false).map_err(|_| SEARCH_FAILED)
    }

    pub(crate) fn search(
        &self,
        snapshot: u32,
        request: SearchRequest,
    ) -> Result<SearchReply, &'static str> {
        let ask = Ask::Search {
            query: request.query,
            filter: SearchFilter {
                kinds: request.kinds.into_iter().collect(),
                project_ids: request.project_ids.into_iter().collect(),
            },
            limit: request.limit,
        };
        match self.ask(snapshot, &ask)? {
            Answer::Search(page) => Ok(search_reply(request.stamp, page)),
            _ => Err(SEARCH_FAILED),
        }
    }

    /// The reply bytes the app's command answers with.
    pub(crate) fn filter_names(
        &self,
        snapshot: u32,
        request: NameFilterRequest,
    ) -> Result<Vec<u8>, &'static str> {
        let Stamp {
            open_id,
            revision,
            request: number,
        } = request.stamp;
        let ask = Ask::NameFilter {
            list: match request.list {
                List::Concepts => NameList::Concepts,
                List::Documents => NameList::Documents,
            },
            query: request.query,
        };
        match self.ask(snapshot, &ask)? {
            Answer::NameFilter(kept) => {
                Ok(encode_name_filter_reply([open_id, revision, number], &kept))
            }
            _ => Err(SEARCH_FAILED),
        }
    }

    pub(crate) fn similar_title(
        &self,
        snapshot: u32,
        request: SimilarTitleRequest,
    ) -> Result<SimilarTitleReply, &'static str> {
        let ask = Ask::SimilarTitle {
            title: request.title,
            kind: NodeKind::from_name(&request.kind).ok_or(SEARCH_MALFORMED)?,
        };
        match self.ask(snapshot, &ask)? {
            Answer::SimilarTitle(found) => Ok(SimilarTitleReply {
                stamp: request.stamp,
                found: found.map(|found| SimilarTitleFound {
                    node: found.candidate,
                    score: found.score,
                }),
            }),
            _ => Err(SEARCH_FAILED),
        }
    }
}

/// Ranks the cards a request carries; they travel with the question, so no snapshot is asked.
pub(crate) fn rank_projects(request: serde_json::Value) -> Result<RankProjectsReply, &'static str> {
    let request: RankProjectsRequest =
        serde_json::from_value(request).map_err(|_| SEARCH_MALFORMED)?;
    let projects: Vec<SearchProject> = request
        .projects
        .into_iter()
        .map(|card| SearchProject {
            slug: card.slug,
            name: card.name,
            name_en: card.name_en,
            display_names: card.display_names,
            description: card.description,
            tags: card.tags,
            stack: card.stack,
            category: card.category,
            updated_at_ms: card.updated_at_ms.unwrap_or(f64::NAN),
        })
        .collect();
    let rows: Vec<ProjectRow> = rank_project_matches(&projects, &request.query)
        .into_iter()
        .map(|found| ProjectRow {
            project: found.project,
            score: found.score,
            field: field_name(found.field),
            source: found.source.as_str(),
            text: found.text,
        })
        .collect();
    Ok(RankProjectsReply {
        request: request.request,
        total: rows.len(),
        rows,
    })
}

fn search_reply(stamp: Stamp, page: SearchPage) -> SearchReply {
    SearchReply {
        stamp,
        rows: page
            .hits
            .into_iter()
            .map(|hit| SearchRow {
                node: hit.node,
                score: hit.score,
                matched: hit.matched.map(|MatchEvidence { field, text }| Evidence {
                    field: field_name(field),
                    text,
                }),
            })
            .collect(),
        total: page.total,
        total_by_kind: page.total_by_kind.into_iter().collect(),
    }
}

fn field_name(field: MatchField) -> &'static str {
    match field {
        MatchField::Name => "name",
        MatchField::Summary => "summary",
        MatchField::Id => "id",
    }
}
