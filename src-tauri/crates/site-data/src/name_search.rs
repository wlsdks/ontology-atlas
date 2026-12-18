//! The open folder's name commands for `serve`, answered by the code the app's commands call
//! (`name_match::wire`). The names a held folder tells for each revision are held under a number
//! (`open_folder.rs` answers it as `snapshot`), as are a snapshot's bytes sent once and prepared;
//! every later question names the one it asks by that number, and a change names by `base` the one
//! it changes, which stays.
//!
//! ```text
//! {"command":"open_vault_snapshot","bytes":<base64>}          -> {"ok":{"snapshot":1,"openId":0}}
//! {"command":"open_vault_snapshot","bytes":<base64>,"base":1} -> {"ok":{"snapshot":2,"openId":1}}
//! {"command":"open_vault_search","snapshot":1,"request":…}    -> {"ok":<SearchReply>}
//! {"command":"open_vault_name_filter","snapshot":1,"request":…} -> {"ok":"<base64 reply bytes>"}
//! {"command":"open_vault_similar_title","snapshot":1,"request":…} -> {"ok":<SimilarTitleReply>}
//! {"command":"open_vault_rank_projects","snapshot":1,"request":…} -> {"ok":<RankProjectsReply>}
//! ```
//!
//! A request and a reply are the ones `src/shared/lib/open-vault/open-vault-protocol.ts` types, and
//! an error is the code the command fails with. What depends on the window, its open, revision and
//! request numbers and its size limits, is the caller's.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;

use name_match::wire::{
    answer, change_head, decode_snapshot, encode_name_filter_reply, Answer, Ask, NameList,
    NodeKind, PreparedSnapshot,
};
use name_match::{MatchEvidence, MatchField, SearchFilter, SearchPage};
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
    held: VecDeque<(u32, Arc<PreparedSnapshot>)>,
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

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum List {
    Concepts,
    Documents,
}

impl From<List> for NameList {
    fn from(list: List) -> Self {
        match list {
            List::Concepts => NameList::Concepts,
            List::Documents => NameList::Documents,
        }
    }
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
    list: List,
    title: String,
    kind: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RankProjectsRequest {
    stamp: Stamp,
    query: String,
    is_hub: Option<bool>,
    limit: usize,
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
    position: usize,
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
    stamp: Stamp,
    rows: Vec<ProjectRow>,
    total: usize,
}

impl HeldSnapshots {
    /// Prepares a snapshot body, whole or a change of the one `base` numbers, and holds it, letting
    /// the oldest go. O(the body's bytes), and O(rows) pointers for a change.
    pub(crate) fn hold(
        &mut self,
        body: &[u8],
        base: Option<u32>,
    ) -> Result<HeldSnapshot, &'static str> {
        let (open_id, prepared) = match change_head(body).map_err(|_| SNAPSHOT_MALFORMED)? {
            Some(head) => {
                let base = self.held_as(base.ok_or(SNAPSHOT_MALFORMED)?)?;
                (
                    head.open_id,
                    base.changed(body).map_err(|_| SNAPSHOT_MALFORMED)?,
                )
            }
            None => {
                let message = decode_snapshot(body).map_err(|_| SNAPSHOT_MALFORMED)?;
                (message.open_id, PreparedSnapshot::new(&message.snapshot))
            }
        };
        Ok(HeldSnapshot {
            snapshot: self.keep(Arc::new(prepared)),
            open_id,
        })
    }

    /// Holds the names a held folder told for one of its revisions, as the app's searches read
    /// them (`accept_held`), and gives the number later questions ask them by. O(1).
    pub(crate) fn keep(&mut self, prepared: Arc<PreparedSnapshot>) -> u32 {
        self.last = self.last.wrapping_add(1);
        self.held.push_back((self.last, prepared));
        if self.held.len() > SNAPSHOTS_HELD {
            self.held.pop_front();
        }
        self.last
    }

    pub(crate) fn held_as(&self, snapshot: u32) -> Result<&PreparedSnapshot, &'static str> {
        self.held
            .iter()
            .find(|(number, _)| *number == snapshot)
            .map(|(_, prepared)| &**prepared)
            .ok_or(NOT_HELD)
    }

    /// Nothing here outdates a question, so it is never stopped: the caller drops a late answer.
    fn ask(&self, snapshot: u32, ask: &Ask) -> Result<Answer, &'static str> {
        answer(self.held_as(snapshot)?, ask, || false).map_err(|_| SEARCH_FAILED)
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
            list: request.list.into(),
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
            list: request.list.into(),
            title: request.title,
            kind: NodeKind::from_name(&request.kind).ok_or(SEARCH_MALFORMED)?,
        };
        match self.ask(snapshot, &ask)? {
            Answer::SimilarTitle(found) => Ok(SimilarTitleReply {
                stamp: request.stamp,
                found: found.map(|found| SimilarTitleFound {
                    position: found.candidate,
                    score: found.score,
                }),
            }),
            _ => Err(SEARCH_FAILED),
        }
    }

    pub(crate) fn rank_projects(
        &self,
        snapshot: u32,
        request: RankProjectsRequest,
    ) -> Result<RankProjectsReply, &'static str> {
        let ask = Ask::Projects {
            query: request.query,
            is_hub: request.is_hub,
            limit: request.limit,
        };
        match self.ask(snapshot, &ask)? {
            Answer::Projects(page) => Ok(RankProjectsReply {
                stamp: request.stamp,
                total: page.total,
                rows: page
                    .hits
                    .into_iter()
                    .map(|found| ProjectRow {
                        project: found.project,
                        score: found.score,
                        field: field_name(found.field),
                        source: found.source.as_str(),
                        text: found.text,
                    })
                    .collect(),
            }),
            _ => Err(SEARCH_FAILED),
        }
    }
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
