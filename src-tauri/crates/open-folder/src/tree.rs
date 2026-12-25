//! The documents tree: the rows under each folder, folders before notes, each in the app's order.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::Arc;

use crate::keyed_lists::KeyedLists;
use crate::message::KeyedSplice;
use crate::order;
use crate::rows::{DocumentRow, TreeRow, TreeRowType};
use crate::splices::RowKey;
use vault_document::tail_of;

/// The folder a path lies in; the root is the empty path.
fn parent(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

fn key_of(row: &TreeRow) -> RowKey<'_> {
    RowKey::Name(&row.path)
}

fn row_order(left: &TreeRow, right: &TreeRow) -> Ordering {
    let is_note = |row: &TreeRow| row.row_type == TreeRowType::Doc;
    is_note(left)
        .cmp(&is_note(right))
        .then_with(|| order::compare(&left.name, &right.name))
}

fn folder_row(path: &Arc<str>) -> TreeRow {
    TreeRow {
        name: tail_of(path).into(),
        path: path.clone(),
        row_type: TreeRowType::Dir,
        slug: None,
        title: None,
    }
}

fn note_row(note: &DocumentRow) -> TreeRow {
    TreeRow {
        name: tail_of(&note.slug).into(),
        path: note.slug.clone(),
        row_type: TreeRowType::Doc,
        slug: Some(note.slug.clone()),
        title: Some(note.title.clone()),
    }
}

#[derive(Debug, Default)]
pub(crate) struct Tree {
    folders: KeyedLists<TreeRow>,
}

impl Tree {
    /// O(notes · depth) to place them and O(n log n) to sort each folder.
    pub fn of(notes: &[Arc<DocumentRow>]) -> Self {
        let mut folders: HashMap<Arc<str>, Vec<Arc<TreeRow>>> = HashMap::new();
        let slugs: HashMap<&str, &DocumentRow> =
            notes.iter().map(|note| (&*note.slug, &**note)).collect();
        let mut keys: Vec<Arc<str>> = Vec::new();
        for note in notes {
            let mut row = note_row(note);
            // Up to the first folder already listed: a note's row stands for a folder of its name.
            loop {
                let folder = parent(&row.path);
                if let Some(rows) = folders.get_mut(folder) {
                    rows.push(Arc::new(row));
                    break;
                }
                let folder: Arc<str> = folder.into();
                folders.insert(folder.clone(), vec![Arc::new(row)]);
                keys.push(folder.clone());
                if folder.is_empty() || slugs.contains_key(&*folder) {
                    break;
                }
                row = folder_row(&folder);
            }
        }
        Self {
            folders: KeyedLists::of(keys.into_iter().map(|key| {
                let mut rows = folders.remove(&key).unwrap_or_default();
                // Notes come in the order of their paths, so most folders are sorted already.
                rows.sort_by(|left, right| row_order(left, right));
                (key, rows)
            })),
        }
    }

    /// Adds the note's row, or the folder rows on its way. O(depth · folder).
    pub fn insert(&mut self, note: &DocumentRow) {
        let mut row = note_row(note);
        loop {
            let folder: Arc<str> = parent(&row.path).into();
            let is_listed = self
                .folders
                .get(&folder)
                .iter()
                .any(|held| held.path == row.path);
            // A folder already listed as a folder or as a note stays what it is.
            if is_listed && row.row_type == TreeRowType::Dir {
                return;
            }
            self.put(&folder, row);
            if folder.is_empty() {
                return;
            }
            row = folder_row(&folder);
        }
    }

    /// Takes the note's row away, with every folder row that held nothing else. A folder of its
    /// name stays as a folder. O(depth · folder).
    pub fn remove(&mut self, slug: &str) {
        let mut path: Arc<str> = slug.into();
        let mut is_note = true;
        loop {
            let folder: Arc<str> = parent(&path).into();
            if self.folders.contains_key(&path) {
                if is_note {
                    self.put(&folder, folder_row(&path));
                }
                return;
            }
            let stays = |row: &Arc<TreeRow>| {
                row.path != path || (!is_note && row.row_type == TreeRowType::Doc)
            };
            self.folders.edit(&folder, |rows| rows.retain(stays));
            if folder.is_empty() || self.folders.contains_key(&folder) {
                return;
            }
            path = folder;
            is_note = false;
        }
    }

    pub fn retitle(&mut self, note: &DocumentRow) {
        self.put(&parent(&note.slug).into(), note_row(note));
    }

    fn put(&mut self, folder: &Arc<str>, row: TreeRow) {
        self.folders.edit(folder, |rows| {
            rows.retain(|held| held.path != row.path);
            let at = rows.partition_point(|held| row_order(held, &row) == Ordering::Less);
            rows.insert(at, Arc::new(row));
        });
    }

    pub fn take_changes(&mut self) -> Vec<KeyedSplice<TreeRow>> {
        self.folders.take_changes(key_of)
    }

    pub fn changes_from(&self, held: &Self) -> Vec<KeyedSplice<TreeRow>> {
        self.folders.changes_from(&held.folders, key_of)
    }
}
