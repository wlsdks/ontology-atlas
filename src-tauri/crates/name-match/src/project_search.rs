//! Project search on the node matcher's ladder: 7 to 3 by name or English name, 2 by description,
//! a tag, a stack item or the category, 1 by slug. Ties go to the later `updated_at_ms`, then
//! input order.

use std::cmp::Ordering;

use crate::node_name::{NameQuery, NodeNames};
use crate::ontology_search::{MatchField, NODES_PER_CANCELLATION_CHECK};
use crate::text::{js_trim, normalize_for_match};
use crate::Stopped;

const DESCRIBING_FIELD_SCORE: u8 = 2;
const SLUG_SCORE: u8 = 1;

#[derive(Debug, Clone, Default)]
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
    pub updated_at_ms: f64,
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
    /// The project's position in the input.
    pub project: usize,
    pub score: u8,
    pub field: MatchField,
    pub source: ProjectMatchSource,
    pub text: String,
}

fn match_project(
    project: &SearchProject,
    query: &NameQuery,
) -> Option<(u8, MatchField, ProjectMatchSource, String)> {
    let names = NodeNames::new(
        &project.name,
        project.name_en.as_deref(),
        project.display_names.iter().map(String::as_str),
    );
    if let Some(found) = names.find(query) {
        let name = names.raw(found.slot);
        let is_english_name =
            name != js_trim(&project.name) && project.name_en.as_deref().map(js_trim) == Some(name);
        let source = if is_english_name {
            ProjectMatchSource::NameEn
        } else {
            ProjectMatchSource::Name
        };
        return Some((
            found.tier.score(),
            MatchField::Name,
            source,
            name.to_string(),
        ));
    }
    let normalized = query.normalized();
    let describing = std::iter::once((
        ProjectMatchSource::Description,
        project.description.as_deref(),
    ))
    .chain(
        project
            .tags
            .iter()
            .map(|tag| (ProjectMatchSource::Tags, Some(tag.as_str()))),
    )
    .chain(
        project
            .stack
            .iter()
            .map(|item| (ProjectMatchSource::Stack, Some(item.as_str()))),
    )
    .chain(std::iter::once((
        ProjectMatchSource::Category,
        project.category.as_deref(),
    )));
    for (source, text) in describing {
        if let Some(text) = text.filter(|text| !text.is_empty()) {
            if normalize_for_match(text).contains(normalized) {
                return Some((
                    DESCRIBING_FIELD_SCORE,
                    MatchField::Summary,
                    source,
                    text.to_string(),
                ));
            }
        }
    }
    normalize_for_match(&project.slug)
        .contains(normalized)
        .then(|| {
            (
                SLUG_SCORE,
                MatchField::Id,
                ProjectMatchSource::Slug,
                project.slug.clone(),
            )
        })
}

/// `b - a` as a sort comparator reads it: NaN counts as equal.
fn later_first(left: f64, right: f64) -> Ordering {
    right.partial_cmp(&left).unwrap_or(Ordering::Equal)
}

/// O(n * f) over n projects of f names and fields each, then O(m log m) to order the m matches.
/// An empty query matches nothing.
pub fn rank_project_matches(projects: &[SearchProject], query: &str) -> Vec<ProjectMatch> {
    // Never stopped: nothing cancels it.
    rank_project_matches_until(projects, query, || false).unwrap_or_default()
}

/// [`rank_project_matches`], asking `is_cancelled` before every [`NODES_PER_CANCELLATION_CHECK`]
/// projects; [`Stopped`] once it answers true.
pub fn rank_project_matches_until(
    projects: &[SearchProject],
    query: &str,
    mut is_cancelled: impl FnMut() -> bool,
) -> Result<Vec<ProjectMatch>, Stopped> {
    let query = NameQuery::new(query);
    if query.normalized().is_empty() {
        return Ok(Vec::new());
    }
    let mut matches = Vec::new();
    for (position, project) in projects.iter().enumerate() {
        if position % NODES_PER_CANCELLATION_CHECK == 0 && is_cancelled() {
            return Err(Stopped);
        }
        if let Some((score, field, source, text)) = match_project(project, &query) {
            matches.push(ProjectMatch {
                project: position,
                score,
                field,
                source,
                text,
            });
        }
    }
    matches.sort_by(|left, right| {
        right.score.cmp(&left.score).then_with(|| {
            let updated = |found: &ProjectMatch| {
                projects
                    .get(found.project)
                    .map_or(f64::NAN, |project| project.updated_at_ms)
            };
            later_first(updated(left), updated(right))
        })
    });
    Ok(matches)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_outranks_a_tag_and_ties_go_to_the_later_update() {
        let projects = [
            SearchProject {
                slug: "shop".into(),
                name: "Shop".into(),
                tags: vec!["payments".into()],
                updated_at_ms: 1.0,
                ..SearchProject::default()
            },
            SearchProject {
                slug: "ledger".into(),
                name: "Ledger".into(),
                name_en: Some("Payments ledger".into()),
                updated_at_ms: 2.0,
                ..SearchProject::default()
            },
            SearchProject {
                slug: "pay".into(),
                name: "Wallet".into(),
                description: Some("Payments at the till".into()),
                updated_at_ms: 3.0,
                ..SearchProject::default()
            },
        ];
        let ranked: Vec<(usize, u8, &str)> = rank_project_matches(&projects, "payments")
            .iter()
            .map(|found| (found.project, found.score, found.source.as_str()))
            .collect();
        assert_eq!(
            ranked,
            [(1, 6, "nameEn"), (2, 2, "description"), (0, 2, "tags")]
        );
        assert!(rank_project_matches(&projects, " ").is_empty());
    }
}
