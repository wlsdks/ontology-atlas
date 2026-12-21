//! The palette's filters: which concepts each value keeps. Values of one filter combine with OR,
//! filters with AND. The page names values; this decides membership.

use std::sync::Arc;

use vault_document::CreatedBy;

use super::facts::{Review, SearchFacts};
use crate::wire::NodeKind;

/// A filter, as the pill that holds it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum FilterKey {
    Project,
    Domain,
    Kind,
    Review,
    CreatedBy,
    Changed,
    Relation,
}

/// The Review filter's values, in the order the pill lists them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ReviewValue {
    NeedsDecision,
    ChangedAfter,
    Checked,
    NotChecked,
    /// The recheck walk found its cited code changed after its note.
    CodeChanged,
}

impl ReviewValue {
    pub const ALL: [ReviewValue; 5] = [
        ReviewValue::NeedsDecision,
        ReviewValue::ChangedAfter,
        ReviewValue::Checked,
        ReviewValue::NotChecked,
        ReviewValue::CodeChanged,
    ];
}

/// The Changed filter's windows, the INDEX's.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ChangedWindow {
    Day,
    Week,
    Month,
}

impl ChangedWindow {
    pub const ALL: [ChangedWindow; 3] = [
        ChangedWindow::Day,
        ChangedWindow::Week,
        ChangedWindow::Month,
    ];

    pub fn days(self) -> u32 {
        match self {
            Self::Day => 1,
            Self::Week => 7,
            Self::Month => 30,
        }
    }

    pub fn of_days(days: u32) -> Option<Self> {
        Self::ALL.into_iter().find(|window| window.days() == days)
    }

    fn slot(self) -> usize {
        match self {
            Self::Day => 0,
            Self::Week => 1,
            Self::Month => 2,
        }
    }
}

/// One hop from the concept selected on the map, as the concept panel counts it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Direction {
    DependsOn,
    UsedBy,
}

impl Direction {
    pub const ALL: [Direction; 2] = [Direction::DependsOn, Direction::UsedBy];
}

/// One value of one filter. A domain is named by its concept's position.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum FilterValue {
    Project(Arc<str>),
    Domain(u32),
    Kind(NodeKind),
    Review(ReviewValue),
    CreatedBy(CreatedBy),
    Changed(ChangedWindow),
    Relation(Direction),
}

impl FilterValue {
    pub fn key(&self) -> FilterKey {
        match self {
            Self::Project(_) => FilterKey::Project,
            Self::Domain(_) => FilterKey::Domain,
            Self::Kind(_) => FilterKey::Kind,
            Self::Review(_) => FilterKey::Review,
            Self::CreatedBy(_) => FilterKey::CreatedBy,
            Self::Changed(_) => FilterKey::Changed,
            Self::Relation(_) => FilterKey::Relation,
        }
    }

    /// Whether only Git can say which concepts the value keeps.
    pub fn asks_git(&self) -> bool {
        matches!(
            self,
            Self::Changed(_) | Self::Review(ReviewValue::CodeChanged)
        )
    }
}

/// Why Git cannot say which concepts a Changed or Code changed value keeps. Never a count of 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GitUnknown {
    /// Git has not answered for this revision yet.
    Reading,
    /// The folder is in no repository, or Git cannot run here.
    NoHistory,
    /// No concept cites code, so nothing was compared.
    NotCompared,
}

/// What Git said of the revision searched: per concept, one flag each.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitMarks {
    /// Per window of [`ChangedWindow::ALL`], whether the concept's note changed within it.
    pub changed: Result<[Vec<bool>; 3], GitUnknown>,
    /// Whether the concept's cited code changed after its note.
    pub code_changed: Result<Vec<bool>, GitUnknown>,
}

impl GitMarks {
    /// Nothing asked of Git yet.
    pub fn reading() -> Self {
        Self {
            changed: Err(GitUnknown::Reading),
            code_changed: Err(GitUnknown::Reading),
        }
    }

    /// Why `value` cannot be decided, if it asks Git and Git cannot say.
    pub fn unknown(&self, value: &FilterValue) -> Option<GitUnknown> {
        match value {
            FilterValue::Changed(_) => self.changed.as_ref().err().copied(),
            FilterValue::Review(ReviewValue::CodeChanged) => {
                self.code_changed.as_ref().err().copied()
            }
            _ => None,
        }
    }

    fn changed(&self, window: ChangedWindow, position: usize) -> bool {
        self.changed.as_ref().is_ok_and(|windows| {
            windows
                .get(window.slot())
                .and_then(|flags| flags.get(position))
                .copied()
                .unwrap_or(false)
        })
    }

    fn code_changed(&self, position: usize) -> bool {
        self.code_changed
            .as_ref()
            .is_ok_and(|flags| flags.get(position).copied().unwrap_or(false))
    }
}

/// Every active filter, with each value resolved to the snapshot. A key with no value lets every
/// concept through.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Narrowing {
    pub values: Vec<FilterValue>,
    /// The concept selected on the map, whether or not a direction narrows by it.
    pub relation_concept: Option<u32>,
}

/// What a concept is, as the filters read it.
pub(crate) struct Seen<'a> {
    pub position: usize,
    pub kind: &'a str,
    pub project_ids: &'a [Arc<str>],
}

impl Narrowing {
    /// Whether no filter narrows.
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }

    fn has_key(&self, key: FilterKey) -> bool {
        self.values.iter().any(|value| value.key() == key)
    }

    /// These filters with `more` added, each value once.
    pub fn with(&self, more: &[FilterValue]) -> Self {
        let mut values = self.values.clone();
        for value in more {
            if !values.contains(value) {
                values.push(value.clone());
            }
        }
        Self {
            values,
            relation_concept: self.relation_concept,
        }
    }

    /// Whether the concept passes every filter but `except`'s: per key, at least one of its
    /// values keeps it. O(values).
    pub(crate) fn keeps(
        &self,
        seen: &Seen<'_>,
        facts: &SearchFacts,
        git: &GitMarks,
        except: Option<FilterKey>,
    ) -> bool {
        const KEYS: [FilterKey; 7] = [
            FilterKey::Project,
            FilterKey::Domain,
            FilterKey::Kind,
            FilterKey::Review,
            FilterKey::CreatedBy,
            FilterKey::Changed,
            FilterKey::Relation,
        ];
        KEYS.into_iter()
            .filter(|key| Some(*key) != except && self.has_key(*key))
            .all(|key| {
                self.values
                    .iter()
                    .filter(|value| value.key() == key)
                    .any(|value| self.has(value, seen, facts, git))
            })
    }

    /// Whether `value` keeps the concept. A value Git cannot decide keeps none.
    pub(crate) fn has(
        &self,
        value: &FilterValue,
        seen: &Seen<'_>,
        facts: &SearchFacts,
        git: &GitMarks,
    ) -> bool {
        let position = seen.position;
        match value {
            FilterValue::Project(project) => seen.project_ids.iter().any(|held| held == project),
            FilterValue::Domain(domain) => facts.is_in_domain(position, *domain),
            FilterValue::Kind(kind) => vault_document::kind_is(seen.kind, kind.as_str()),
            FilterValue::Review(ReviewValue::CodeChanged) => git.code_changed(position),
            FilterValue::Review(review) => {
                let stands = facts.of(position).review;
                matches!(
                    (review, stands),
                    (ReviewValue::NeedsDecision, Review::NeedsDecision)
                        | (ReviewValue::ChangedAfter, Review::ChangedAfter)
                        | (ReviewValue::Checked, Review::Checked)
                        | (ReviewValue::NotChecked, Review::NotChecked)
                )
            }
            FilterValue::CreatedBy(class) => facts.of(position).created_by == *class,
            FilterValue::Changed(window) => git.changed(*window, position),
            FilterValue::Relation(direction) => {
                let Some(selected) = self.relation_concept else {
                    return false;
                };
                let reach = match direction {
                    Direction::DependsOn => facts.depends_on(selected as usize),
                    Direction::UsedBy => facts.used_by(selected as usize),
                };
                u32::try_from(position).is_ok_and(|position| reach.contains(&position))
            }
        }
    }
}
