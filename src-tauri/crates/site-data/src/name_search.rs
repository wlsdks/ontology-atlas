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
//!   (the request may carry the map's `filters`, `count` and `offer`; Git reads no history here)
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

use name_match::narrowing::{
    ChangedWindow, CreatedBy, Direction, FilterKey, FilterValue, GitMarks, GitUnknown, NarrowedAsk,
    Narrowing, OfferWords, ReviewValue,
};
use name_match::wire::{
    Answer, Ask, NameList, NodeKind, PreparedSnapshot, answer, change_head, decode_snapshot,
    encode_name_filter_reply,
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
    /// The map's filters (`FilteredSearchRequest`); without them, today's search.
    #[serde(default)]
    filters: Option<SearchFilters>,
    #[serde(default)]
    count: Option<FilterKeyName>,
    #[serde(default)]
    offer: Option<Vec<ShownName>>,
}

/// The page's filter names, as `open_vault/search/filters.rs` reads them in the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum FilterKeyName {
    Project,
    Domain,
    Kind,
    Review,
    CreatedBy,
    Changed,
    Relation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum ReviewName {
    NeedsDecision,
    ChangedAfter,
    Checked,
    NotChecked,
    CodeChanged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum CreatedByName {
    Agent,
    Person,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum DirectionName {
    DependsOn,
    UsedBy,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(tag = "key", content = "value", rename_all = "camelCase")]
enum FilterChoice {
    Project(String),
    Domain(String),
    Kind(String),
    Review(ReviewName),
    CreatedBy(CreatedByName),
    Changed(u32),
    Relation(DirectionName),
}

#[derive(Debug, Deserialize)]
struct RelationChoice {
    concept: String,
    #[serde(default)]
    directions: Vec<DirectionName>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(crate) struct SearchFilters {
    domains: Vec<String>,
    kinds: Vec<String>,
    projects: Vec<String>,
    review: Vec<ReviewName>,
    created_by: Vec<CreatedByName>,
    changed_days: Vec<u32>,
    relation: Option<RelationChoice>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ShownName {
    value: FilterChoice,
    name: String,
}

#[derive(Debug, Serialize)]
struct ValueCountRow {
    value: FilterChoice,
    #[serde(skip_serializing_if = "Option::is_none")]
    count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    unknown: Option<&'static str>,
}

#[derive(Debug, Serialize)]
struct OfferedRow {
    values: Vec<FilterChoice>,
    count: usize,
    rest: String,
}

#[derive(Debug, Serialize)]
struct SetAsideRow {
    value: FilterChoice,
    reason: &'static str,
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
    concept_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    counts: Option<Vec<ValueCountRow>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    offered: Option<OfferedRow>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    set_aside: Vec<SetAsideRow>,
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
        mut request: SearchRequest,
    ) -> Result<SearchReply, &'static str> {
        let names = self.held_as(snapshot)?;
        let filter = SearchFilter {
            kinds: std::mem::take(&mut request.kinds).into_iter().collect(),
            project_ids: std::mem::take(&mut request.project_ids)
                .into_iter()
                .collect(),
        };
        if request.filters.is_none() && request.count.is_none() && request.offer.is_none() {
            let ask = Ask::Search {
                query: request.query,
                filter,
                limit: request.limit,
            };
            return match self.ask(snapshot, &ask)? {
                Answer::Search(page) => Ok(search_reply(request.stamp, page, names)),
                _ => Err(SEARCH_FAILED),
            };
        }
        narrowed_search(names, request, filter)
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

/// The map's filtered search, by the narrowing the app's command runs; a folder `serve` holds has
/// no Git history, so Changed reads `no-history` and Code changed `not-compared`, as on Storefront.
fn narrowed_search(
    names: &PreparedSnapshot,
    request: SearchRequest,
    filter: SearchFilter,
) -> Result<SearchReply, &'static str> {
    let filters = request.filters.unwrap_or_default();
    let (narrowing, missing) = resolve(names, &filters)?;
    let offer = match &request.offer {
        Some(shown) => {
            let mut named = Vec::with_capacity(shown.len());
            for shown in shown {
                if let Some(value) = value_of(names, &shown.value)? {
                    named.push((value, shown.name.clone()));
                }
            }
            Some(Arc::new(OfferWords::new(named)))
        }
        None => None,
    };
    let ask = NarrowedAsk {
        query: request.query,
        limit: request.limit,
        filter,
        narrowing,
        count: request.count.map(key_of),
        offer,
        git: GitMarks {
            changed: Err(GitUnknown::NoHistory),
            code_changed: Err(GitUnknown::NotCompared),
        },
    };
    let page = names.narrowed(&ask, || false).map_err(|_| SEARCH_FAILED)?;
    let mut reply = search_reply(request.stamp, page.page, names);
    reply.counts = page.counts.map(|counts| {
        counts
            .iter()
            .filter_map(|(value, count)| {
                Some(ValueCountRow {
                    value: choice_of(names, value)?,
                    count: count.as_ref().ok().copied(),
                    unknown: count.as_ref().err().map(|unknown| unknown_name(*unknown)),
                })
            })
            .collect()
    });
    reply.offered = page.offered.map(|offered| OfferedRow {
        values: offered
            .values
            .iter()
            .filter_map(|value| choice_of(names, value))
            .collect(),
        count: offered.count,
        rest: offered.rest,
    });
    reply.set_aside = missing
        .into_iter()
        .map(|value| SetAsideRow {
            value,
            reason: "missing",
        })
        .chain(page.set_aside.iter().filter_map(|(value, unknown)| {
            Some(SetAsideRow {
                value: choice_of(names, value)?,
                reason: unknown_name(*unknown),
            })
        }))
        .collect();
    Ok(reply)
}

fn unknown_name(unknown: GitUnknown) -> &'static str {
    match unknown {
        GitUnknown::Reading => "reading",
        GitUnknown::NoHistory => "no-history",
        GitUnknown::NotCompared => "not-compared",
    }
}

fn key_of(key: FilterKeyName) -> FilterKey {
    match key {
        FilterKeyName::Project => FilterKey::Project,
        FilterKeyName::Domain => FilterKey::Domain,
        FilterKeyName::Kind => FilterKey::Kind,
        FilterKeyName::Review => FilterKey::Review,
        FilterKeyName::CreatedBy => FilterKey::CreatedBy,
        FilterKeyName::Changed => FilterKey::Changed,
        FilterKeyName::Relation => FilterKey::Relation,
    }
}

const REVIEW: [(ReviewName, ReviewValue); 5] = [
    (ReviewName::NeedsDecision, ReviewValue::NeedsDecision),
    (ReviewName::ChangedAfter, ReviewValue::ChangedAfter),
    (ReviewName::Checked, ReviewValue::Checked),
    (ReviewName::NotChecked, ReviewValue::NotChecked),
    (ReviewName::CodeChanged, ReviewValue::CodeChanged),
];
const CREATED_BY: [(CreatedByName, CreatedBy); 3] = [
    (CreatedByName::Agent, CreatedBy::Agent),
    (CreatedByName::Person, CreatedBy::Person),
    (CreatedByName::Unknown, CreatedBy::Unknown),
];
const DIRECTIONS: [(DirectionName, Direction); 2] = [
    (DirectionName::DependsOn, Direction::DependsOn),
    (DirectionName::UsedBy, Direction::UsedBy),
];

fn named<N: Copy + PartialEq, V: Copy + PartialEq>(pairs: &[(N, V)], name: N) -> Option<V> {
    pairs
        .iter()
        .find(|(held, _)| *held == name)
        .map(|(_, value)| *value)
}

fn name_of<N: Copy + PartialEq, V: Copy + PartialEq>(pairs: &[(N, V)], value: V) -> Option<N> {
    pairs
        .iter()
        .find(|(_, held)| *held == value)
        .map(|(name, _)| *name)
}

/// The value `choice` names in this revision: `Ok(None)` for a domain or project the folder no
/// longer has, an error for a name no page sends.
fn value_of(
    names: &PreparedSnapshot,
    choice: &FilterChoice,
) -> Result<Option<FilterValue>, &'static str> {
    Ok(match choice {
        FilterChoice::Project(id) => names
            .project_ids()
            .iter()
            .find(|held| ***held == **id)
            .map(|id| FilterValue::Project(Arc::clone(id))),
        FilterChoice::Domain(id) => names
            .facts()
            .listed_domains()
            .iter()
            .copied()
            .find(|&domain| names.concept_id(domain as usize) == Some(id))
            .map(FilterValue::Domain),
        FilterChoice::Kind(kind) => Some(FilterValue::Kind(
            NodeKind::from_name(kind).ok_or(SEARCH_MALFORMED)?,
        )),
        FilterChoice::Review(name) => named(&REVIEW, *name).map(FilterValue::Review),
        FilterChoice::CreatedBy(name) => named(&CREATED_BY, *name).map(FilterValue::CreatedBy),
        FilterChoice::Changed(days) => Some(FilterValue::Changed(
            ChangedWindow::of_days(*days).ok_or(SEARCH_MALFORMED)?,
        )),
        FilterChoice::Relation(name) => named(&DIRECTIONS, *name).map(FilterValue::Relation),
    })
}

/// The name the page knows `value` by.
fn choice_of(names: &PreparedSnapshot, value: &FilterValue) -> Option<FilterChoice> {
    Some(match value {
        FilterValue::Project(id) => FilterChoice::Project(id.to_string()),
        FilterValue::Domain(domain) => {
            FilterChoice::Domain(names.concept_id(*domain as usize)?.to_string())
        }
        FilterValue::Kind(kind) => FilterChoice::Kind(kind.as_str().to_string()),
        FilterValue::Review(value) => FilterChoice::Review(name_of(&REVIEW, *value)?),
        FilterValue::CreatedBy(value) => FilterChoice::CreatedBy(name_of(&CREATED_BY, *value)?),
        FilterValue::Changed(window) => FilterChoice::Changed(window.days()),
        FilterValue::Relation(value) => FilterChoice::Relation(name_of(&DIRECTIONS, *value)?),
    })
}

/// Every active value resolved to the snapshot; what the folder no longer has is set aside, so
/// the list widens, and a stale selected concept sets aside its directions.
fn resolve(
    names: &PreparedSnapshot,
    filters: &SearchFilters,
) -> Result<(Narrowing, Vec<FilterChoice>), &'static str> {
    let mut choices: Vec<FilterChoice> = Vec::new();
    choices.extend(filters.projects.iter().cloned().map(FilterChoice::Project));
    choices.extend(filters.domains.iter().cloned().map(FilterChoice::Domain));
    choices.extend(filters.kinds.iter().cloned().map(FilterChoice::Kind));
    choices.extend(filters.review.iter().copied().map(FilterChoice::Review));
    choices.extend(
        filters
            .created_by
            .iter()
            .copied()
            .map(FilterChoice::CreatedBy),
    );
    choices.extend(
        filters
            .changed_days
            .iter()
            .copied()
            .map(FilterChoice::Changed),
    );
    let relation_concept = filters.relation.as_ref().and_then(|relation| {
        names
            .concept_position(&relation.concept)
            .and_then(|position| u32::try_from(position).ok())
    });
    let mut missing = Vec::new();
    if let Some(relation) = &filters.relation {
        let directions = relation
            .directions
            .iter()
            .copied()
            .map(FilterChoice::Relation);
        if relation_concept.is_some() {
            choices.extend(directions);
        } else {
            missing.extend(directions);
        }
    }
    let mut values = Vec::with_capacity(choices.len());
    for choice in choices {
        match value_of(names, &choice)? {
            Some(value) if !values.contains(&value) => values.push(value),
            Some(_) => {}
            None => missing.push(choice),
        }
    }
    Ok((
        Narrowing {
            values,
            relation_concept,
        },
        missing,
    ))
}

fn search_reply(stamp: Stamp, page: SearchPage, names: &PreparedSnapshot) -> SearchReply {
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
        concept_count: names.concept_count(),
        counts: None,
        offered: None,
        set_aside: Vec::new(),
    }
}

fn field_name(field: MatchField) -> &'static str {
    match field {
        MatchField::Name => "name",
        MatchField::Summary => "summary",
        MatchField::Id => "id",
    }
}
