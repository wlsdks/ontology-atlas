//! The map's `⌘K` filters as the page names them (`docs/specs/2026-12-21-search-narrowing.md`):
//! the values a request narrows by, the filter whose values it counts, the names the page shows
//! for the offered row, and the reply's counts and offered row. `name_match::narrowing` decides
//! membership; this only translates names to positions and back. A request that names none of
//! these is today's search, answered by today's path.

use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use name_match::narrowing::{
    ChangedWindow, CreatedBy, Direction, FilterKey, FilterValue, GitUnknown, NarrowedPage,
    Narrowing, OfferWords, ReviewValue,
};
use name_match::wire::PreparedSnapshot;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
#[cfg(test)]
use ts_rs::TS;

use super::super::protocol::OpenVaultError;
use super::super::snapshot::KindByName;
use super::{NAME_QUERY_BYTES_MAX, SearchRequest, as_count};

/// The most names one request may hand over for the offered row, and the most values it may
/// narrow by: each filter lists a handful.
pub(crate) const FILTER_VALUES_MAX: usize = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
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

impl From<FilterKeyName> for FilterKey {
    fn from(key: FilterKeyName) -> Self {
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
}

/// The Review filter's values; `code-changed` asks Git.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ReviewName {
    NeedsDecision,
    ChangedAfter,
    Checked,
    NotChecked,
    CodeChanged,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CreatedByName {
    /// `created_by: agent:<name>`.
    Agent,
    /// `created_by: human`.
    Person,
    /// Absent, or any other value.
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum DirectionName {
    /// What the selected concept depends on.
    DependsOn,
    /// What depends on the selected concept.
    UsedBy,
}

/// A Changed window: 1, 7 or 30 days, the INDEX's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct WindowDays(ChangedWindow);

impl<'de> Deserialize<'de> for WindowDays {
    fn deserialize<D: Deserializer<'de>>(json: D) -> Result<Self, D::Error> {
        let days = u32::deserialize(json)?;
        ChangedWindow::of_days(days)
            .map(WindowDays)
            .ok_or_else(|| serde::de::Error::custom(format!("no window of {days} days")))
    }
}

impl Serialize for WindowDays {
    fn serialize<S: Serializer>(&self, json: S) -> Result<S::Ok, S::Error> {
        json.serialize_u32(self.0.days())
    }
}

/// One value of one filter, as the page names it: a domain by its concept's id, a project by the
/// id concepts name it by.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(tag = "key", content = "value", rename_all = "camelCase")]
pub(crate) enum FilterChoice {
    Project(String),
    Domain(String),
    Kind(#[cfg_attr(test, ts(type = "NodeKind"))] KindByName),
    Review(ReviewName),
    CreatedBy(CreatedByName),
    Changed(#[cfg_attr(test, ts(type = "1 | 7 | 30"))] WindowDays),
    Relation(DirectionName),
}

/// The selected concept the Relations filter reads, and the directions chosen; none chosen
/// narrows nothing yet, though its values are counted.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RelationChoice {
    pub concept: String,
    #[serde(default)]
    pub directions: Vec<DirectionName>,
}

/// Every active filter. A filter with no value lets every concept through.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SearchFilters {
    /// Domain concepts' ids.
    #[serde(default)]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<String>>"))]
    pub domains: Vec<String>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional, type = "Array<NodeKind>"))]
    pub kinds: Vec<KindByName>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<String>>"))]
    pub projects: Vec<String>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<ReviewName>>"))]
    pub review: Vec<ReviewName>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional, as = "Option<Vec<CreatedByName>>"))]
    pub created_by: Vec<CreatedByName>,
    /// Changed within the last 1, 7 or 30 days.
    #[serde(default)]
    #[cfg_attr(test, ts(optional, type = "Array<1 | 7 | 30>"))]
    pub changed_days: Vec<WindowDays>,
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub relation: Option<RelationChoice>,
}

impl SearchFilters {
    fn value_count(&self) -> usize {
        self.domains.len()
            + self.kinds.len()
            + self.projects.len()
            + self.review.len()
            + self.created_by.len()
            + self.changed_days.len()
            + self
                .relation
                .as_ref()
                .map_or(0, |relation| relation.directions.len())
    }

    /// Whether only Git can decide some active value.
    pub(crate) fn asks_git(&self) -> bool {
        !self.changed_days.is_empty() || self.review.contains(&ReviewName::CodeChanged)
    }
}

/// A name the page shows for a kind or a fixed value, in the person's language: what typed words
/// are compared with for the offered row. Domains are named by their concepts and need none.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct ShownName {
    pub value: FilterChoice,
    pub name: String,
}

/// Which Git read the Changed and Code changed values come from: the page's `look`
/// (`git-look.ts`) and its clock, as `recentConceptsOfOpenVault` sends them.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct GitLook {
    pub look: u32,
    /// The reader's clock, in milliseconds since 1970.
    #[cfg_attr(test, ts(type = "number"))]
    pub now_ms: i64,
}

/// A palette search on the map: today's [`SearchRequest`], and what it may add. Without any
/// addition it is today's request and is answered as today.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct FilteredSearchRequest {
    #[serde(flatten)]
    pub search: SearchRequest,
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub filters: Option<SearchFilters>,
    /// The filter whose values to count: the pill that is open.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub count: Option<FilterKeyName>,
    /// The shown names of the kinds and fixed values, when an offered row is wanted: the same list
    /// for a language, which Rust prepares once ([`offer_words`]).
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub offer: Option<Vec<ShownName>>,
    /// Needed for Changed and Code changed; without it they read `reading`.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub git: Option<GitLook>,
}

impl FilteredSearchRequest {
    /// Whether the request adds anything to today's search.
    pub(crate) fn is_plain(&self) -> bool {
        self.filters.is_none() && self.count.is_none() && self.offer.is_none()
    }

    /// Too many values or names, or a name over the query's size, is refused before any work.
    pub(crate) fn bounded(&self) -> Result<(), OpenVaultError> {
        let values = self.filters.as_ref().map_or(0, SearchFilters::value_count);
        let names = self.offer.as_ref().map_or(&[][..], Vec::as_slice);
        let too_long = |text: &str| text.len() > NAME_QUERY_BYTES_MAX as usize;
        let relation = self
            .filters
            .as_ref()
            .and_then(|filters| filters.relation.as_ref());
        if values > FILTER_VALUES_MAX
            || names.len() > FILTER_VALUES_MAX
            || names.iter().any(|shown| too_long(&shown.name))
            || relation.is_some_and(|relation| too_long(&relation.concept))
        {
            return Err(OpenVaultError::SearchMalformed);
        }
        Ok(())
    }

    /// Whether Git must have answered before the rows can be told: an active value only it decides.
    pub(crate) fn waits_for_git(&self) -> bool {
        self.filters.as_ref().is_some_and(SearchFilters::asks_git)
    }

    /// Whether anything asked reads Git at all.
    pub(crate) fn reads_git(&self) -> bool {
        self.waits_for_git()
            || matches!(
                self.count,
                Some(FilterKeyName::Review | FilterKeyName::Changed)
            )
            || self.offer.is_some()
    }
}

/// Why a Changed or Code changed value has no count.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum GitUnknownName {
    /// Git has not answered for this revision yet: `filters.reading`.
    Reading,
    /// No repository, or no Git: `filters.changedNoHistory`.
    NoHistory,
    /// No concept cites code: `filters.codeNotCompared`.
    NotCompared,
}

impl From<GitUnknown> for GitUnknownName {
    fn from(unknown: GitUnknown) -> Self {
        match unknown {
            GitUnknown::Reading => Self::Reading,
            GitUnknown::NoHistory => Self::NoHistory,
            GitUnknown::NotCompared => Self::NotCompared,
        }
    }
}

/// One value of the counted filter: how many rows it would leave with every other filter and the
/// query, or why Git cannot say. Never a count of 0 for an unknown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct ValueCountRow {
    pub value: FilterChoice,
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<u32>,
    #[cfg_attr(test, ts(optional))]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unknown: Option<GitUnknownName>,
}

/// The offered row: every value the typed words name, what it would leave, and the query that
/// remains once those words are taken out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct OfferedRow {
    pub values: Vec<FilterChoice>,
    pub count: u32,
    pub rest: String,
}

/// Why an active value narrowed nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SetAsideReason {
    /// The folder no longer has the domain, project or selected concept it names.
    Missing,
    Reading,
    NoHistory,
    NotCompared,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct SetAsideRow {
    pub value: FilterChoice,
    pub reason: SetAsideReason,
}

/// The request's filters with every name resolved to the snapshot, and the values the folder no
/// longer has.
pub(crate) struct Resolved {
    pub narrowing: Narrowing,
    pub missing: Vec<FilterChoice>,
}

fn review_value(name: ReviewName) -> ReviewValue {
    match name {
        ReviewName::NeedsDecision => ReviewValue::NeedsDecision,
        ReviewName::ChangedAfter => ReviewValue::ChangedAfter,
        ReviewName::Checked => ReviewValue::Checked,
        ReviewName::NotChecked => ReviewValue::NotChecked,
        ReviewName::CodeChanged => ReviewValue::CodeChanged,
    }
}

fn created_by_value(name: CreatedByName) -> CreatedBy {
    match name {
        CreatedByName::Agent => CreatedBy::Agent,
        CreatedByName::Person => CreatedBy::Person,
        CreatedByName::Unknown => CreatedBy::Unknown,
    }
}

fn direction_value(name: DirectionName) -> Direction {
    match name {
        DirectionName::DependsOn => Direction::DependsOn,
        DirectionName::UsedBy => Direction::UsedBy,
    }
}

/// The domain concept `id` names, by its position.
fn domain_at(names: &PreparedSnapshot, id: &str) -> Option<u32> {
    names
        .facts()
        .listed_domains()
        .iter()
        .copied()
        .find(|&domain| names.concept_id(domain as usize) == Some(id))
}

/// The value `choice` names in this revision; `None` when it names a domain or project the folder
/// no longer has. A relation direction is resolved by [`resolve`], which knows the concept.
fn value_of(names: &PreparedSnapshot, choice: &FilterChoice) -> Option<FilterValue> {
    Some(match choice {
        FilterChoice::Project(id) => FilterValue::Project(Arc::clone(
            names.project_ids().iter().find(|held| ***held == **id)?,
        )),
        FilterChoice::Domain(id) => FilterValue::Domain(domain_at(names, id)?),
        FilterChoice::Kind(kind) => FilterValue::Kind(kind.0),
        FilterChoice::Review(review) => FilterValue::Review(review_value(*review)),
        FilterChoice::CreatedBy(class) => FilterValue::CreatedBy(created_by_value(*class)),
        FilterChoice::Changed(days) => FilterValue::Changed(days.0),
        FilterChoice::Relation(direction) => FilterValue::Relation(direction_value(*direction)),
    })
}

/// The name the page knows `value` by.
fn choice_of(names: &PreparedSnapshot, value: &FilterValue) -> Option<FilterChoice> {
    Some(match value {
        FilterValue::Project(id) => FilterChoice::Project(id.to_string()),
        FilterValue::Domain(domain) => {
            FilterChoice::Domain(names.concept_id(*domain as usize)?.to_string())
        }
        FilterValue::Kind(kind) => FilterChoice::Kind(KindByName(*kind)),
        FilterValue::Review(review) => FilterChoice::Review(match review {
            ReviewValue::NeedsDecision => ReviewName::NeedsDecision,
            ReviewValue::ChangedAfter => ReviewName::ChangedAfter,
            ReviewValue::Checked => ReviewName::Checked,
            ReviewValue::NotChecked => ReviewName::NotChecked,
            ReviewValue::CodeChanged => ReviewName::CodeChanged,
        }),
        FilterValue::CreatedBy(class) => FilterChoice::CreatedBy(match class {
            CreatedBy::Agent => CreatedByName::Agent,
            CreatedBy::Person => CreatedByName::Person,
            CreatedBy::Unknown => CreatedByName::Unknown,
        }),
        FilterValue::Changed(window) => FilterChoice::Changed(WindowDays(*window)),
        FilterValue::Relation(direction) => FilterChoice::Relation(match direction {
            Direction::DependsOn => DirectionName::DependsOn,
            Direction::UsedBy => DirectionName::UsedBy,
        }),
    })
}

/// Every active value resolved to the snapshot. A value naming what the folder no longer has is
/// set aside, so the list widens rather than empties; a stale selected concept sets aside its
/// directions too.
pub(crate) fn resolve(names: &PreparedSnapshot, filters: &SearchFilters) -> Resolved {
    let mut choices: Vec<FilterChoice> = Vec::new();
    choices.extend(filters.projects.iter().cloned().map(FilterChoice::Project));
    choices.extend(filters.domains.iter().cloned().map(FilterChoice::Domain));
    choices.extend(filters.kinds.iter().copied().map(FilterChoice::Kind));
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
        match value_of(names, &choice) {
            Some(value) if !values.contains(&value) => values.push(value),
            Some(_) => {}
            None => missing.push(choice),
        }
    }
    Resolved {
        narrowing: Narrowing {
            values,
            relation_concept,
        },
        missing,
    }
}

/// One language's shown names, and the same prepared.
type PreparedWords = (Vec<ShownName>, Arc<OfferWords>);

/// The shown names of the latest few languages, each prepared once.
static OFFER_WORDS: LazyLock<Mutex<Vec<PreparedWords>>> = LazyLock::new(Mutex::default);
/// Languages whose names are kept prepared.
const OFFER_LANGUAGES_KEPT: usize = 4;

/// `shown` prepared for the offered row: the same list a page sends with every keystroke of its
/// language is prepared once. O(bytes) to compare.
pub(crate) fn offer_words(names: &PreparedSnapshot, shown: &[ShownName]) -> Arc<OfferWords> {
    let mut kept = OFFER_WORDS.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(at) = kept.iter().position(|(held, _)| held == shown) {
        let entry = kept.remove(at);
        let words = Arc::clone(&entry.1);
        kept.push(entry);
        return words;
    }
    let words = Arc::new(OfferWords::new(shown.iter().filter_map(|shown| {
        Some((value_of(names, &shown.value)?, shown.name.clone()))
    })));
    kept.push((shown.to_vec(), Arc::clone(&words)));
    if kept.len() > OFFER_LANGUAGES_KEPT {
        kept.remove(0);
    }
    words
}

/// The reply's counts, offered row and set-aside values.
pub(crate) struct ReplyParts {
    pub counts: Option<Vec<ValueCountRow>>,
    pub offered: Option<OfferedRow>,
    pub set_aside: Vec<SetAsideRow>,
}

pub(crate) fn reply_parts(
    names: &PreparedSnapshot,
    page: &NarrowedPage,
    missing: Vec<FilterChoice>,
) -> ReplyParts {
    let counts = page.counts.as_ref().map(|counts| {
        counts
            .iter()
            .filter_map(|(value, count)| {
                Some(ValueCountRow {
                    value: choice_of(names, value)?,
                    count: count.as_ref().ok().map(|count| as_count(*count)),
                    unknown: count.as_ref().err().map(|unknown| (*unknown).into()),
                })
            })
            .collect()
    });
    let offered = page.offered.as_ref().map(|offered| OfferedRow {
        values: offered
            .values
            .iter()
            .filter_map(|value| choice_of(names, value))
            .collect(),
        count: as_count(offered.count),
        rest: offered.rest.clone(),
    });
    let undecided = page.set_aside.iter().filter_map(|(value, unknown)| {
        Some(SetAsideRow {
            value: choice_of(names, value)?,
            reason: match unknown {
                GitUnknown::Reading => SetAsideReason::Reading,
                GitUnknown::NoHistory => SetAsideReason::NoHistory,
                GitUnknown::NotCompared => SetAsideReason::NotCompared,
            },
        })
    });
    let set_aside = missing
        .into_iter()
        .map(|value| SetAsideRow {
            value,
            reason: SetAsideReason::Missing,
        })
        .chain(undecided)
        .collect();
    ReplyParts {
        counts,
        offered,
        set_aside,
    }
}

#[cfg(test)]
#[path = "filters_tests.rs"]
mod tests;
