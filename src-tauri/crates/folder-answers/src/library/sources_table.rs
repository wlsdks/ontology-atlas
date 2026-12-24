//! The Sources table: the folder's sources counted by folder or by file type.

use std::collections::HashSet;
use std::sync::Arc;

use folder_views::{
    SourceGroupKey, SourceGrouping, SourceGroups, SourceRow, SourceSort, SourceSortColumn,
    SourceState, SourceTableRow, source_table,
};
use open_folder::SourceFileRow;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::changes::count;
use super::sources::LibrarySource;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum TableGrouping {
    Folder,
    Type,
}

impl From<TableGrouping> for SourceGrouping {
    fn from(grouping: TableGrouping) -> Self {
        match grouping {
            TableGrouping::Folder => Self::Folder,
            TableGrouping::Type => Self::Type,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub enum TableColumn {
    Name,
    Sources,
    /// The share of sources that have their page.
    WithPage,
    Waiting,
    /// The newest page's day.
    Latest,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableSort {
    pub column: TableColumn,
    pub descending: bool,
}

impl From<TableSort> for SourceSort {
    fn from(sort: TableSort) -> Self {
        Self {
            column: match sort.column {
                TableColumn::Name => SourceSortColumn::Name,
                TableColumn::Sources => SourceSortColumn::Sources,
                TableColumn::WithPage => SourceSortColumn::WithPage,
                TableColumn::Waiting => SourceSortColumn::Waiting,
                TableColumn::Latest => SourceSortColumn::Latest,
            },
            is_descending: sort.descending,
        }
    }
}

/// The groups a person narrowed the sources to.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TablePick {
    pub grouping: TableGrouping,
    pub keys: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TableAsked {
    /// `null` for the one the folder's own shape reads best by.
    pub grouping: Option<TableGrouping>,
    /// The folder's first read has ended. A walk names one folder first, so its shape is judged only
    /// then.
    pub has_read_all: bool,
    pub sort: TableSort,
    pub pick: Option<TablePick>,
    /// The most of the pick's waiting sources to name.
    pub waiting_named: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum TableRowKind {
    /// The files directly in `sources/`.
    Root,
    Folder,
    Type,
}

/// The folders that share one row because their counts are the same.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct AlikeFolders {
    pub count: u32,
    /// The first and the last of them by name.
    pub first: Arc<str>,
    pub last: Arc<str>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct TableRow {
    /// `root`, `folder:<name>`, `type:<extension>`, or a name alike folders keep while their counts
    /// stay as they are.
    pub key: String,
    pub kind: TableRowKind,
    /// The folder's name, or the file type's extension, empty for none.
    pub name: Arc<str>,
    pub total: u32,
    /// How many are compiled, partial, stale, checking, unreadable and not compiled.
    pub by_state: [u32; SourceState::COUNT],
    /// Sources the write button acts on.
    pub waiting: u32,
    /// The day of its newest page, in days since 1970-01-01.
    pub latest_day: Option<u32>,
    pub alike: Option<AlikeFolders>,
}

/// What a pick stands for now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct PickedGroups {
    /// The row that draws the first of them still there; `null` when the table is grouped the other
    /// way or they all left.
    pub row: Option<String>,
    /// None of them holds a source any more.
    pub is_gone: bool,
    /// Their first sources that still need a page, in the folder's order.
    pub waiting: Vec<Arc<str>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct SourcesTable {
    pub grouping: TableGrouping,
    /// Groups by folder, the files directly in `sources/` among them.
    pub folders: u32,
    pub types: u32,
    /// In the order asked for.
    pub rows: Vec<TableRow>,
    pub picked: Option<PickedGroups>,
}

/// Counted from the folder's rows, with each one's format from its file. O(sources).
pub(super) fn source_groups(
    files: &[Arc<SourceFileRow>],
    rows: &[Arc<LibrarySource>],
) -> SourceGroups {
    SourceGroups::new(files.iter().zip(rows).map(|(file, row)| SourceRow {
        path: &row.path,
        format: &file.format,
        state: row.state.into(),
        is_waiting: row.needs_compile,
        compiled_day: row.compiled_day.and_then(|day| u32::try_from(day).ok()),
    }))
}

fn key_under(grouping: SourceGrouping, file: &SourceFileRow, row: &LibrarySource) -> Arc<str> {
    match grouping {
        SourceGrouping::Folder => Arc::clone(&row.folder),
        SourceGrouping::Type => SourceGroupKey::Type(Arc::clone(&file.format)).text().into(),
    }
}

/// O(groups log groups), and O(sources) while something is picked.
pub(super) fn sources_table(
    groups: &SourceGroups,
    files: &[Arc<SourceFileRow>],
    rows: &[Arc<LibrarySource>],
    asked: &TableAsked,
    today: i32,
) -> SourcesTable {
    let shape = groups.shape();
    let grouping = asked
        .grouping
        .map_or_else(|| shape.grouping(asked.has_read_all), Into::into);
    let drawn = drawn_rows(groups, grouping, asked, today);
    let picked = asked.pick.as_ref().map(|pick| PickedGroups {
        row: (SourceGrouping::from(pick.grouping) == grouping)
            .then(|| row_drawing(&drawn, pick))
            .flatten(),
        is_gone: !groups
            .groups(pick.grouping.into())
            .any(|group| pick.keys.contains(&group.key.text())),
        waiting: waiting_of(files, rows, pick, asked.waiting_named as usize),
    });
    SourcesTable {
        grouping: match grouping {
            SourceGrouping::Folder => TableGrouping::Folder,
            SourceGrouping::Type => TableGrouping::Type,
        },
        folders: shape.folders,
        types: shape.types,
        rows: drawn.iter().map(table_row).collect(),
        picked,
    }
}

/// The keys of the folders the row `key` stands for; empty when it is no longer drawn.
pub(super) fn folders_alike(
    groups: &SourceGroups,
    key: &str,
    asked: &TableAsked,
    today: i32,
) -> Vec<String> {
    drawn_rows(groups, SourceGrouping::Folder, asked, today)
        .iter()
        .find(|row| row.key_text() == key)
        .map_or_default(|row| row.groups.iter().map(|group| group.key.text()).collect())
}

fn drawn_rows<'a>(
    groups: &'a SourceGroups,
    grouping: SourceGrouping,
    asked: &TableAsked,
    today: i32,
) -> Vec<SourceTableRow<'a>> {
    let today = u32::try_from(today).unwrap_or_default();
    source_table(groups, grouping, |_| false, asked.sort.into(), today)
}

fn row_drawing(drawn: &[SourceTableRow<'_>], pick: &TablePick) -> Option<String> {
    let places: std::collections::HashMap<String, &SourceTableRow<'_>> = drawn
        .iter()
        .flat_map(|row| row.groups.iter().map(move |group| (group.key.text(), row)))
        .collect();
    let row = pick.keys.iter().find_map(|key| places.get(key))?;
    Some(row.key_text())
}

fn waiting_of(
    files: &[Arc<SourceFileRow>],
    rows: &[Arc<LibrarySource>],
    pick: &TablePick,
    most: usize,
) -> Vec<Arc<str>> {
    let keys: HashSet<&str> = pick.keys.iter().map(String::as_str).collect();
    files
        .iter()
        .zip(rows)
        .filter(|(file, row)| {
            row.needs_compile && keys.contains(&*key_under(pick.grouping.into(), file, row))
        })
        .map(|(_, row)| Arc::clone(&row.path))
        .take(most)
        .collect()
}

fn table_row(row: &SourceTableRow<'_>) -> TableRow {
    let (kind, name) = match row.groups.first().map(|group| &group.key) {
        None | Some(SourceGroupKey::Root) => (TableRowKind::Root, "".into()),
        Some(SourceGroupKey::Folder(name)) => (TableRowKind::Folder, Arc::clone(name)),
        Some(SourceGroupKey::Type(name)) => (TableRowKind::Type, Arc::clone(name)),
    };
    let alike = (row.groups.len() > 1).then(|| AlikeFolders {
        count: count(row.groups.len()),
        first: Arc::clone(&name),
        last: row
            .groups
            .last()
            .map_or_else(|| Arc::clone(&name), |group| group.key.name().into()),
    });
    TableRow {
        key: row.key_text(),
        kind,
        name,
        total: row.total,
        by_state: row.by_state,
        waiting: row.waiting,
        latest_day: row.latest_day,
        alike,
    }
}
