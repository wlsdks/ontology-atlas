//! The Sources table: one row per group, and one for five folders or more whose counts are all the
//! same.

use std::cmp::{Ordering, Reverse};
use std::collections::HashMap;

use super::source_groups::{
    SourceGroup, SourceGroupKey, SourceGrouping, SourceGroups, SourceState,
};

const ALIKE_FROM: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceSortColumn {
    Name,
    Sources,
    /// The share of sources that have their page.
    WithPage,
    Waiting,
    /// The newest page's day.
    Latest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SourceSort {
    pub column: SourceSortColumn,
    pub is_descending: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceTableRow<'a> {
    /// The folders that share the row by name, or the one group it is.
    pub groups: Vec<&'a SourceGroup>,
    /// Counts of them all together.
    pub total: u32,
    pub by_state: [u32; SourceState::COUNT],
    pub waiting: u32,
    pub latest_day: Option<u32>,
}

/// The counts that make folders alike: what waits, then each state.
type Counts = (u32, [u32; SourceState::COUNT]);

impl<'a> SourceTableRow<'a> {
    fn of(mut groups: Vec<&'a SourceGroup>, today: u32) -> Self {
        groups.sort_by(|left, right| left.compare_names(right));
        let mut row = Self {
            total: 0,
            by_state: [0; SourceState::COUNT],
            waiting: 0,
            latest_day: None,
            groups,
        };
        for group in &row.groups {
            row.total += group.total;
            row.waiting += group.waiting;
            for (sum, count) in row.by_state.iter_mut().zip(group.by_state) {
                *sum += count;
            }
            row.latest_day = row.latest_day.max(group.latest_day(today));
        }
        row
    }

    /// Whether it stands for several folders.
    pub fn is_alike(&self) -> bool {
        self.groups.len() >= ALIKE_FROM
    }

    /// A name the row keeps while its counts stay as they are, for a screen to follow it by.
    pub fn key_text(&self) -> String {
        match self.groups.as_slice() {
            [group] => group.key_text(),
            groups => groups.first().map_or_else(String::new, |group| {
                let counts = group.by_state.map(|count| format!("|{count}")).concat();
                format!("alike:{}{counts}", group.waiting)
            }),
        }
    }

    fn with_page(&self) -> u32 {
        let [compiled, ..] = self.by_state;
        compiled
    }

    fn compare(&self, other: &Self, column: SourceSortColumn) -> Ordering {
        match column {
            SourceSortColumn::Name => self.compare_names(other),
            SourceSortColumn::Sources => self.total.cmp(&other.total),
            SourceSortColumn::WithPage => {
                let share =
                    |row: &Self, other: &Self| u64::from(row.with_page()) * u64::from(other.total);
                share(self, other).cmp(&share(other, self))
            }
            SourceSortColumn::Waiting => self.waiting.cmp(&other.waiting),
            SourceSortColumn::Latest => self.latest_day.cmp(&other.latest_day),
        }
    }

    fn compare_names(&self, other: &Self) -> Ordering {
        match (self.groups.first(), other.groups.first()) {
            (Some(left), Some(right)) => left.compare_names(right),
            _ => Ordering::Equal,
        }
    }
}

impl SourceGroup {
    /// `root`, `folder:<name>` or `type:<extension>`.
    pub fn key_text(&self) -> String {
        match &self.key {
            SourceGroupKey::Root => "root".to_string(),
            SourceGroupKey::Folder(name) => format!("folder:{name}"),
            SourceGroupKey::Type(name) => format!("type:{name}"),
        }
    }
}

/// The rows in the order asked for; the same value in the sorted column puts what waits most first,
/// then what holds most, then the name. A folder being written keeps a row of its own, and `today`
/// is the reader's day number. O(groups log groups).
pub fn source_table<'a>(
    groups: &'a SourceGroups,
    grouping: SourceGrouping,
    is_being_written: impl Fn(&SourceGroup) -> bool,
    sort: SourceSort,
    today: u32,
) -> Vec<SourceTableRow<'a>> {
    let mut rows = Vec::new();
    let mut alike: HashMap<Counts, Vec<&SourceGroup>> = HashMap::new();
    for group in groups.groups(grouping) {
        if matches!(group.key, SourceGroupKey::Folder(_)) && !is_being_written(group) {
            let counts = (group.waiting, group.by_state);
            alike.entry(counts).or_default().push(group);
        } else {
            rows.push(SourceTableRow::of(vec![group], today));
        }
    }
    for folders in alike.into_values() {
        if folders.len() >= ALIKE_FROM {
            rows.push(SourceTableRow::of(folders, today));
        } else {
            rows.extend(
                folders
                    .into_iter()
                    .map(|group| SourceTableRow::of(vec![group], today)),
            );
        }
    }
    rows.sort_by(|left, right| {
        let column = left.compare(right, sort.column);
        let column = if sort.is_descending {
            column.reverse()
        } else {
            column
        };
        column
            .then_with(|| Reverse(left.waiting).cmp(&Reverse(right.waiting)))
            .then_with(|| Reverse(left.total).cmp(&Reverse(right.total)))
            .then_with(|| left.compare_names(right))
    });
    rows
}
