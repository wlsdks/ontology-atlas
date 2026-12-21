//! The palette's filters on the map's `⌘K` (`docs/specs/2026-12-21-search-narrowing.md`): what
//! each value keeps, the count each value of an opened filter would leave, and the values typed
//! words name. A search that asks for none of these takes the plain search's path
//! (`OntologyIndex::search_until`); one that does reads the query once more only to count an
//! offered row.

mod facts;
mod filter;
mod offered;

use std::sync::Arc;

pub use facts::{ConceptFacts, Lists, Review, SearchFacts};
pub(crate) use filter::Seen;
pub use filter::{
    ChangedWindow, Direction, FilterKey, FilterValue, GitMarks, GitUnknown, Narrowing, ReviewValue,
};
pub use offered::{OfferWords, OfferedValues};
pub use vault_document::CreatedBy;

use crate::Stopped;
use crate::ontology_search::{OntologyIndex, SearchFilter, SearchPage, Visit};
use crate::wire::NodeKind;

/// One keystroke of the filtered palette.
#[derive(Debug, Clone)]
pub struct NarrowedAsk {
    pub query: String,
    pub limit: usize,
    /// The kinds and projects of the plain search, which every count applies too.
    pub filter: SearchFilter,
    pub narrowing: Narrowing,
    /// The filter whose values to count, the one whose pill is open.
    pub count: Option<FilterKey>,
    /// The names the page shows, when an offered row is asked for.
    pub offer: Option<Arc<OfferWords>>,
    pub git: GitMarks,
}

/// How many rows a value would leave; never 0 for a value Git cannot decide.
pub type ValueCount = Result<usize, GitUnknown>;

/// The one offered row: every value the typed words name, and what it would leave.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offered {
    pub values: Vec<FilterValue>,
    /// The query once the words that named the values are taken out.
    pub rest: String,
    /// The rows the active filters and these values leave for `rest`.
    pub count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NarrowedPage {
    pub page: SearchPage,
    /// Every concept of the revision, before any filter or query.
    pub concept_count: usize,
    /// Per value of the counted filter, in the pill's order.
    pub counts: Option<Vec<(FilterValue, ValueCount)>>,
    pub offered: Option<Offered>,
    /// Active values nothing could decide, so they narrowed nothing.
    pub set_aside: Vec<(FilterValue, GitUnknown)>,
}

/// Every value of `key`, in the order its pill lists them: projects and domains as the folder
/// lists them, kinds in `NodeKind::ALL`'s order, the fixed values in the spec's.
fn values_of(
    key: FilterKey,
    index: &OntologyIndex,
    project_ids: &[Arc<str>],
    facts: &SearchFacts,
    narrowing: &Narrowing,
) -> Vec<FilterValue> {
    match key {
        FilterKey::Project => project_ids
            .iter()
            .map(|id| FilterValue::Project(Arc::clone(id)))
            .collect(),
        FilterKey::Domain => facts
            .listed_domains()
            .iter()
            .map(|&domain| FilterValue::Domain(domain))
            .collect(),
        FilterKey::Kind => NodeKind::ALL
            .into_iter()
            .filter(|kind| index.kinds().iter().any(|held| held == kind.as_str()))
            .map(FilterValue::Kind)
            .collect(),
        FilterKey::Review => ReviewValue::ALL.map(FilterValue::Review).to_vec(),
        FilterKey::CreatedBy => CreatedBy::ALL.map(FilterValue::CreatedBy).to_vec(),
        FilterKey::Changed => ChangedWindow::ALL.map(FilterValue::Changed).to_vec(),
        FilterKey::Relation => match narrowing.relation_concept {
            Some(_) => Direction::ALL.map(FilterValue::Relation).to_vec(),
            None => Vec::new(),
        },
    }
}

/// Answers `ask`: the rows every filter and the query leave, the counts of the counted filter and
/// the offered row. One pass over the nodes, and one more when a row is offered.
pub(crate) fn narrowed_until(
    index: &OntologyIndex,
    project_ids: &[Arc<str>],
    facts: &SearchFacts,
    ask: &NarrowedAsk,
    mut is_cancelled: impl FnMut() -> bool,
) -> Result<NarrowedPage, Stopped> {
    let git = &ask.git;
    let (decided, set_aside): (Vec<FilterValue>, Vec<FilterValue>) = ask
        .narrowing
        .values
        .iter()
        .cloned()
        .partition(|value| git.unknown(value).is_none());
    let narrowing = Narrowing {
        values: decided,
        relation_concept: ask.narrowing.relation_concept,
    };
    let counted: Vec<FilterValue> = ask
        .count
        .map(|key| values_of(key, index, project_ids, facts, &narrowing))
        .unwrap_or_default();
    let mut tallies = vec![0usize; counted.len()];
    let page = index
        .scan_until(
            &ask.query,
            ask.limit,
            &ask.filter,
            |seen| Visit {
                listed: narrowing.keeps(&seen, facts, git, None),
                counted: ask.count.is_some() && narrowing.keeps(&seen, facts, git, ask.count),
            },
            |seen| {
                for (tally, value) in tallies.iter_mut().zip(&counted) {
                    if narrowing.has(value, &seen, facts, git) {
                        *tally += 1;
                    }
                }
            },
            &mut is_cancelled,
        )
        .ok_or(Stopped)?;
    let counts = ask.count.map(|_| {
        counted
            .into_iter()
            .zip(tallies)
            .map(|(value, tally)| {
                let count = git.unknown(&value).map_or(Ok(tally), Err);
                (value, count)
            })
            .collect()
    });
    let offered = match &ask.offer {
        Some(words) => offer(index, facts, ask, &narrowing, words, &mut is_cancelled)?,
        None => None,
    };
    Ok(NarrowedPage {
        page,
        concept_count: index.len(),
        counts,
        offered,
        set_aside: set_aside
            .into_iter()
            .filter_map(|value| Some((value.clone(), git.unknown(&value)?)))
            .collect(),
    })
}

/// The offered row and the rows it would leave: a second pass, only when the words name a value.
fn offer(
    index: &OntologyIndex,
    facts: &SearchFacts,
    ask: &NarrowedAsk,
    narrowing: &Narrowing,
    words: &OfferWords,
    is_cancelled: &mut impl FnMut() -> bool,
) -> Result<Option<Offered>, Stopped> {
    let git = &ask.git;
    let Some(named) = offered::offered(&ask.query, Some(words), index, facts, narrowing, git)
    else {
        return Ok(None);
    };
    let applied = narrowing.with(&named.values);
    let page = index
        .scan_until(
            &named.rest,
            0,
            &ask.filter,
            |seen| Visit {
                listed: applied.keeps(&seen, facts, git, None),
                counted: false,
            },
            |_| {},
            is_cancelled,
        )
        .ok_or(Stopped)?;
    Ok(Some(Offered {
        values: named.values,
        rest: named.rest,
        count: page.total,
    }))
}

#[cfg(test)]
mod tests;
