//! The documents tree in the order a sidebar asks for: folders or notes first, then by the name a
//! row shows or by time. A folder is as new as the newest note in it.

use std::cmp::Reverse;
use std::collections::HashMap;

use crate::name_order::NameOrder;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TreeGroup {
    FoldersFirst,
    NotesFirst,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TreeSort {
    Name,
    /// Newest first, then by name.
    Recent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TreeOrder {
    pub group: TreeGroup,
    pub sort: TreeSort,
}

/// A note beside a folder of its name is one [`Self::Note`] whose path also keys a list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TreeEntryKind {
    Folder,
    Note { modified_ms: i64 },
}

/// A row of the tree under its folder.
#[derive(Debug, Clone, Copy)]
pub struct TreeEntry<'a> {
    pub path: &'a str,
    /// The name shown in the reader's language.
    pub name: &'a str,
    pub kind: TreeEntryKind,
}

#[derive(Debug, Clone, Copy)]
struct Row<'a> {
    name: &'a str,
    is_folder: bool,
    /// Of the note, or of the newest note in the folder.
    modified_ms: i64,
    /// Its place in its folder's own order.
    position: u32,
}

#[derive(Debug)]
struct Folder<'a> {
    path: &'a str,
    rows: Vec<Row<'a>>,
}

/// Where the row at a path is: its folder in the list of folders, and its place there.
type RowPlaces<'a> = HashMap<&'a str, (usize, usize)>;

/// Every folder's rows in one order.
#[derive(Debug)]
pub struct DocumentTree<'a> {
    /// By folder, each row's position in the folder's own order.
    shown: HashMap<&'a str, Vec<u32>>,
}

impl<'a> DocumentTree<'a> {
    /// `folders` holds every folder's entries in the folder's own order; the root's path is empty.
    /// O(entries), and one sort of each list.
    pub fn new(
        order: TreeOrder,
        names: NameOrder,
        folders: impl IntoIterator<Item = (&'a str, Vec<TreeEntry<'a>>)>,
    ) -> Self {
        let mut held = Vec::new();
        let mut places = RowPlaces::new();
        for (path, entries) in folders {
            for (at, entry) in entries.iter().enumerate() {
                places.insert(entry.path, (held.len(), at));
            }
            held.push(Folder {
                path,
                rows: entries.iter().zip(0..).map(Row::of).collect(),
            });
        }
        if order.sort == TreeSort::Recent {
            date_folders(&mut held, &places);
        }
        let notes_first = order.group == TreeGroup::NotesFirst;
        let shown = held
            .iter()
            .map(|folder| {
                let by_time =
                    order.sort == TreeSort::Recent && is_dated(folder.path, &held, &places);
                let mut rows = folder.rows.clone();
                names.sort_between(
                    &mut rows,
                    |row| {
                        let time = if by_time { row.modified_ms } else { 0 };
                        (row.is_folder == notes_first, Reverse(time))
                    },
                    |row| row.name,
                    |row| row.position,
                );
                (folder.path, rows.iter().map(|row| row.position).collect())
            })
            .collect();
        Self { shown }
    }

    /// A folder's entries in the order asked for, by their position in its own order.
    pub fn shown(&self, folder: &str) -> &[u32] {
        self.shown.get(folder).map_or(&[], Vec::as_slice)
    }
}

impl<'a> Row<'a> {
    fn of((entry, position): (&TreeEntry<'a>, u32)) -> Self {
        let (is_folder, modified_ms) = match entry.kind {
            TreeEntryKind::Folder => (true, 0),
            TreeEntryKind::Note { modified_ms } => (false, modified_ms),
        };
        Self {
            name: entry.name,
            is_folder,
            modified_ms,
            position,
        }
    }
}

/// Gives every folder the time of its newest note, the deepest first, so a time is settled before
/// the folder above reads it. A note that is also a folder keeps its own.
fn date_folders(folders: &mut [Folder<'_>], places: &RowPlaces<'_>) {
    let depth = |path: &str| path.split('/').count();
    let mut deepest_first: Vec<usize> = (0..folders.len()).collect();
    deepest_first
        .sort_by_key(|&at| Reverse(folders.get(at).map_or(0, |folder| depth(folder.path))));
    for at in deepest_first {
        let Some(folder) = folders.get(at) else {
            continue;
        };
        let newest_ms = folder.rows.iter().map(|row| row.modified_ms).max();
        let Some(&(above, place)) = places.get(folder.path) else {
            continue;
        };
        let row = folders
            .get_mut(above)
            .and_then(|above| above.rows.get_mut(place));
        if let Some(row) = row.filter(|row| row.is_folder) {
            row.modified_ms = newest_ms.unwrap_or(0).max(0);
        }
    }
}

/// Whether only folders lie above this list: beneath a note that is also a folder no row has a
/// time, and all are in order of name.
fn is_dated(path: &str, folders: &[Folder<'_>], places: &RowPlaces<'_>) -> bool {
    std::iter::successors(Some(path), |path| {
        path.rsplit_once('/').map(|(above, _)| above)
    })
    .filter_map(|path| places.get(path))
    .filter_map(|&(folder, place)| folders.get(folder)?.rows.get(place))
    .all(|row| row.is_folder)
}
