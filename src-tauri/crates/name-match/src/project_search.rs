//! Project search on the node matcher's ladder: 7 to 3 by name or English name, 2 by description,
//! a tag, a stack item or the category, 1 by slug. Ties go to the later `updated_at_ms`, a project
//! without one last, then input order.

use std::cmp::Ordering;
use std::sync::Arc;

use crate::Stopped;
use crate::node_name::{NameQuery, NodeNames};
use crate::ontology_search::{MatchField, NODES_PER_CANCELLATION_CHECK};
use crate::splice::{Splice, spliced};
use crate::text::{js_trim, normalize_for_match};

const DESCRIBING_FIELD_SCORE: u8 = 2;
const SLUG_SCORE: u8 = 1;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct SearchProject {
    pub slug: String,
    pub name: String,
    pub name_en: Option<String>,
    /// Every `display_<locale>` value, in the order the project lists them.
    pub display_names: Vec<String>,
    pub description: Option<String>,
    pub tags: Vec<String>,
    pub stack: Vec<String>,
    pub category: Option<String>,
    /// Milliseconds since the epoch; absent for a project without a date.
    pub updated_at_ms: Option<f64>,
    /// Whether the project states that it is a hub, which a palette's layer filter reads.
    pub is_hub: bool,
}

/// Which of the project's fields matched.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProjectMatchSource {
    Name,
    NameEn,
    Description,
    Tags,
    Stack,
    Category,
    Slug,
}

impl ProjectMatchSource {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Name => "name",
            Self::NameEn => "nameEn",
            Self::Description => "description",
            Self::Tags => "tags",
            Self::Stack => "stack",
            Self::Category => "category",
            Self::Slug => "slug",
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ProjectMatch {
    /// The project's position in the index's input.
    pub project: usize,
    pub score: u8,
    pub field: MatchField,
    pub source: ProjectMatchSource,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ProjectPage {
    pub hits: Vec<ProjectMatch>,
    /// Every match, not only the hits returned.
    pub total: usize,
}

#[derive(Debug, Clone)]
struct DescribingField {
    source: ProjectMatchSource,
    text: String,
    normalized: String,
}

#[derive(Debug, Clone)]
struct IndexedProject {
    names: NodeNames,
    /// Where `names` holds the English name, when it is not the name itself.
    english_slot: Option<usize>,
    /// Description, tags, stack and category, in the order a match is looked for.
    describing: Vec<DescribingField>,
    slug: String,
    slug_normalized: String,
    updated_at_ms: Option<f64>,
    is_hub: bool,
}

#[derive(Clone, Copy)]
enum Carrier {
    Name(usize),
    Describing(usize),
    Slug,
}

impl IndexedProject {
    fn new(project: SearchProject) -> Self {
        let names = NodeNames::new(
            &project.name,
            project.name_en.as_deref(),
            project.display_names.iter().map(String::as_str),
        );
        let english_slot = project
            .name_en
            .as_deref()
            .map(js_trim)
            .filter(|english| *english != js_trim(&project.name))
            .and_then(|english| names.slot_written(english));
        let describing = project
            .description
            .map(|text| (ProjectMatchSource::Description, text))
            .into_iter()
            .chain(
                project
                    .tags
                    .into_iter()
                    .map(|tag| (ProjectMatchSource::Tags, tag)),
            )
            .chain(
                project
                    .stack
                    .into_iter()
                    .map(|item| (ProjectMatchSource::Stack, item)),
            )
            .chain(
                project
                    .category
                    .map(|category| (ProjectMatchSource::Category, category)),
            )
            .filter(|(_, text)| !text.is_empty())
            .map(|(source, text)| DescribingField {
                source,
                normalized: normalize_for_match(&text),
                text,
            })
            .collect();
        Self {
            names,
            english_slot,
            describing,
            slug_normalized: normalize_for_match(&project.slug),
            slug: project.slug,
            updated_at_ms: project.updated_at_ms.filter(|date| !date.is_nan()),
            is_hub: project.is_hub,
        }
    }

    fn carrier(&self, query: &NameQuery) -> Option<(u8, Carrier)> {
        if let Some(found) = self.names.find(query) {
            return Some((found.tier.score(), Carrier::Name(found.slot)));
        }
        if let Some(at) = self
            .describing
            .iter()
            .position(|field| query.is_in(&field.normalized))
        {
            return Some((DESCRIBING_FIELD_SCORE, Carrier::Describing(at)));
        }
        query
            .is_in(&self.slug_normalized)
            .then_some((SLUG_SCORE, Carrier::Slug))
    }

    fn matched(&self, project: usize, score: u8, carrier: Carrier) -> Option<ProjectMatch> {
        let (field, source, text) = match carrier {
            Carrier::Name(slot) => (
                MatchField::Name,
                if self.english_slot == Some(slot) {
                    ProjectMatchSource::NameEn
                } else {
                    ProjectMatchSource::Name
                },
                self.names.raw(slot),
            ),
            Carrier::Describing(at) => {
                let field = self.describing.get(at)?;
                (MatchField::Summary, field.source, field.text.as_str())
            }
            Carrier::Slug => (MatchField::Id, ProjectMatchSource::Slug, self.slug.as_str()),
        };
        Some(ProjectMatch {
            project,
            score,
            field,
            source,
            text: text.to_string(),
        })
    }
}

/// The later date first and a missing one last: a total order, as a sort needs.
fn later_first(left: Option<f64>, right: Option<f64>) -> Ordering {
    match (left, right) {
        (Some(left), Some(right)) => right.total_cmp(&left),
        (left, right) => right.is_some().cmp(&left.is_some()),
    }
}

/// The projects with every name and field prepared once, so a keystroke prepares only the query.
#[derive(Debug, Clone, Default)]
pub struct ProjectIndex {
    projects: Vec<Arc<IndexedProject>>,
}

impl ProjectIndex {
    pub fn new(projects: impl IntoIterator<Item = SearchProject>) -> Self {
        Self {
            projects: projects
                .into_iter()
                .map(|project| Arc::new(IndexedProject::new(project)))
                .collect(),
        }
    }

    pub fn len(&self) -> usize {
        self.projects.len()
    }

    pub fn is_empty(&self) -> bool {
        self.projects.is_empty()
    }

    /// This index with the runs of `splices` replaced by `added`: only those are prepared, every
    /// other project is shared with this one.
    pub(crate) fn spliced(&self, splices: &[Splice], added: Vec<SearchProject>) -> Self {
        let added = added
            .into_iter()
            .map(|project| Arc::new(IndexedProject::new(project)))
            .collect();
        Self {
            projects: spliced(&self.projects, splices, added),
        }
    }

    /// The best `limit` matches among the projects whose hub flag is `is_hub` (`None` lets every
    /// one through), with the total of every match; an empty query matches nothing. O(n * f) over
    /// n projects of f names and fields, then O(m log m) to order the m matches, asking
    /// `is_cancelled` before every [`NODES_PER_CANCELLATION_CHECK`] projects; [`Stopped`] once it
    /// answers true.
    pub fn rank_until(
        &self,
        query: &str,
        is_hub: Option<bool>,
        limit: usize,
        mut is_cancelled: impl FnMut() -> bool,
    ) -> Result<ProjectPage, Stopped> {
        let query = NameQuery::new(query);
        if query.normalized().is_empty() {
            return if is_cancelled() {
                Err(Stopped)
            } else {
                Ok(ProjectPage::default())
            };
        }
        let mut matches = Vec::new();
        for (position, project) in self.projects.iter().enumerate() {
            if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
                return Err(Stopped);
            }
            if is_hub.is_some_and(|is_hub| is_hub != project.is_hub) {
                continue;
            }
            if let Some((score, carrier)) = project.carrier(&query) {
                matches.push((position, project, score, carrier));
            }
        }
        matches.sort_by(|left, right| {
            right
                .2
                .cmp(&left.2)
                .then_with(|| later_first(left.1.updated_at_ms, right.1.updated_at_ms))
        });
        Ok(ProjectPage {
            total: matches.len(),
            hits: matches
                .into_iter()
                .take(limit)
                .filter_map(|(position, project, score, carrier)| {
                    project.matched(position, score, carrier)
                })
                .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ranked(projects: &[SearchProject], query: &str) -> Vec<(usize, u8, &'static str)> {
        ProjectIndex::new(projects.to_vec())
            .rank_until(query, None, usize::MAX, || false)
            .unwrap()
            .hits
            .iter()
            .map(|found| (found.project, found.score, found.source.as_str()))
            .collect()
    }

    #[test]
    fn a_name_outranks_a_tag_and_ties_go_to_the_later_update() {
        let projects = [
            SearchProject {
                slug: "shop".into(),
                name: "Shop".into(),
                tags: vec!["payments".into()],
                updated_at_ms: Some(1.0),
                ..SearchProject::default()
            },
            SearchProject {
                slug: "ledger".into(),
                name: "Ledger".into(),
                name_en: Some("Payments ledger".into()),
                updated_at_ms: Some(2.0),
                ..SearchProject::default()
            },
            SearchProject {
                slug: "pay".into(),
                name: "Wallet".into(),
                description: Some("Payments at the till".into()),
                updated_at_ms: Some(3.0),
                ..SearchProject::default()
            },
        ];
        assert_eq!(
            ranked(&projects, "payments"),
            [(1, 6, "nameEn"), (2, 2, "description"), (0, 2, "tags")]
        );
        assert!(ranked(&projects, " ").is_empty());
    }

    /// Enough tied projects that the sort merges runs, where an order that calls a missing date
    /// equal to every other is no order at all and may panic or shuffle.
    #[test]
    fn a_missing_date_is_the_oldest() {
        let projects: Vec<SearchProject> = (0..200u32)
            .map(|position| SearchProject {
                slug: format!("shop-{position}"),
                name: "Shop".into(),
                updated_at_ms: match position % 4 {
                    0 => None,
                    1 => Some(f64::NAN),
                    _ => Some(f64::from(position * 37 % 101)),
                },
                ..SearchProject::default()
            })
            .collect();
        let order: Vec<usize> = ranked(&projects, "shop").iter().map(|row| row.0).collect();
        let dates: Vec<f64> = order
            .iter()
            .map(|&at| {
                projects[at]
                    .updated_at_ms
                    .filter(|date| !date.is_nan())
                    .unwrap_or(f64::NEG_INFINITY)
            })
            .collect();
        assert!(dates.windows(2).all(|pair| pair[0] >= pair[1]), "{dates:?}");
        let undated: Vec<usize> = order[100..].to_vec();
        assert!(undated.windows(2).all(|pair| pair[0] < pair[1]));
    }

    #[test]
    fn a_hub_filter_applies_before_the_cut_and_the_total_counts_every_match() {
        let projects: Vec<SearchProject> = (0..30u32)
            .map(|position| SearchProject {
                slug: format!("shop-{position}"),
                name: "Shop".into(),
                updated_at_ms: Some(f64::from(position)),
                is_hub: position >= 10,
                ..SearchProject::default()
            })
            .collect();
        let index = ProjectIndex::new(projects);
        let first = |is_hub| {
            let page = index.rank_until("shop", is_hub, 5, || false).unwrap();
            (
                page.hits.iter().map(|hit| hit.project).collect::<Vec<_>>(),
                page.total,
            )
        };
        assert_eq!(first(None), (vec![29, 28, 27, 26, 25], 30));
        assert_eq!(first(Some(true)), (vec![29, 28, 27, 26, 25], 20));
        assert_eq!(first(Some(false)), (vec![9, 8, 7, 6, 5], 10));
    }
}
