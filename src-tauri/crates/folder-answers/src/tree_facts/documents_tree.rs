use std::collections::{BTreeMap, HashSet};

use folder_views::{DocumentTree, TreeEntry, TreeEntryKind, TreeGroup, TreeOrder, TreeSort};
use open_folder::DocumentRow;
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::reading::ReaderLanguage;
use crate::FolderRows;

/// Which rows of a folder come first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum DocumentsGroup {
    Folders,
    /// As the page's address writes it.
    Docs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "lowercase")]
pub enum DocumentsSort {
    Name,
    /// Newest first; a folder is as new as the newest note in it.
    Recent,
}

/// One folder of the documents tree whose rows are not shown in the order the folder's tree lists
/// them in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct FolderOrder {
    /// The root's is empty.
    pub path: Box<str>,
    /// The rows from top to bottom, by their position in that list.
    pub order: Vec<u32>,
}

/// Every folder the order moves a row of, by path. O(notes · depth), and two sorts of each folder.
pub(super) fn documents_order(
    folder: &FolderRows,
    language: ReaderLanguage,
    group: DocumentsGroup,
    sort: DocumentsSort,
) -> Vec<FolderOrder> {
    let rows: Vec<(&str, TreeRows<'_>)> = folders(folder).into_iter().collect();
    let order = TreeOrder {
        group: match group {
            DocumentsGroup::Folders => TreeGroup::FoldersFirst,
            DocumentsGroup::Docs => TreeGroup::NotesFirst,
        },
        sort: match sort {
            DocumentsSort::Name => TreeSort::Name,
            DocumentsSort::Recent => TreeSort::Recent,
        },
    };
    let entries = rows.iter().map(|(path, rows)| {
        let notes = rows.notes.iter().map(|note| TreeEntry {
            path: &note.slug,
            name: language.note_name(note),
            kind: TreeEntryKind::Note {
                modified_ms: note.mtime,
            },
        });
        let folders = rows.folders.iter().map(|&path| TreeEntry {
            path,
            name: tail(path),
            kind: TreeEntryKind::Folder,
        });
        (*path, folders.chain(notes).collect())
    });
    let tree = DocumentTree::new(order, language.names(), entries);
    rows.iter()
        .map(|&(path, _)| FolderOrder {
            path: path.into(),
            order: tree.shown(path).to_vec(),
        })
        .filter(|folder| folder.order.iter().zip(0..).any(|(&at, own)| at != own))
        .collect()
}

/// The rows of one folder, each kind in the app's order: the list the page holds is its folders,
/// then its notes.
#[derive(Debug, Default)]
struct TreeRows<'a> {
    folders: Vec<&'a str>,
    notes: Vec<&'a DocumentRow>,
}

/// The documents tree by the path of each folder. A note beside a folder of its name stands for
/// both, so that folder has rows and no row of its own.
fn folders(folder: &FolderRows) -> BTreeMap<&str, TreeRows<'_>> {
    let notes = folder.notes();
    let slugs: HashSet<&str> = notes.iter().map(|note| &*note.slug).collect();
    let mut folders: BTreeMap<&str, TreeRows<'_>> = BTreeMap::new();
    for note in notes {
        let mut path = parent(&note.slug);
        let mut is_new = !folders.contains_key(path);
        folders.entry(path).or_default().notes.push(note);
        while is_new && !path.is_empty() && !slugs.contains(path) {
            let above = parent(path);
            is_new = !folders.contains_key(above);
            folders.entry(above).or_default().folders.push(path);
            path = above;
        }
    }
    let app_order = ReaderLanguage::Ko.names();
    for rows in folders.values_mut() {
        rows.folders
            .sort_by(|left, right| app_order.compare_total(tail(left), tail(right)));
        rows.notes
            .sort_by(|left, right| app_order.compare_total(tail(&left.slug), tail(&right.slug)));
    }
    folders
}

fn parent(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(above, _)| above)
}

fn tail(path: &str) -> &str {
    path.rsplit_once('/').map_or(path, |(_, name)| name)
}

/// Every folder's rows by path, for the test that they are the ones the page was sent.
#[cfg(test)]
pub(super) fn own_order(folder: &FolderRows) -> std::collections::HashMap<String, Vec<String>> {
    let rows = folders(folder).into_iter();
    rows.map(|(path, rows)| {
        let notes = rows.notes.iter().map(|note| note.slug.to_string());
        let folders = rows.folders.iter().map(ToString::to_string);
        (path.to_string(), folders.chain(notes).collect())
    })
    .collect()
}
