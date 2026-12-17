//! The documents tree in the order a sidebar asks for: folders or notes first, then by the name a
//! row shows or by time. A folder is as new as the newest note in it.

use std::cmp::{Ordering, Reverse};
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use crate::name_order::{NameOrder, place_all};
use crate::splice::{self, Splice};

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

/// What changes of one folder's list; the root's path is empty. A list left empty leaves the tree.
#[derive(Debug, Clone)]
pub struct FolderSplices<'a> {
    pub folder: &'a str,
    pub splices: Vec<Splice<TreeEntry<'a>>>,
}

#[derive(Debug)]
struct Entry {
    path: Arc<str>,
    name: Box<str>,
    is_folder: bool,
    /// Of the note, or of the newest note in the folder.
    modified_ms: i64,
    /// Its place in its folder's own order.
    position: u32,
    /// Out of `shown` until its folder is put in order: it left, arrived or got another time.
    is_moving: bool,
}

type EntryId = u32;

#[derive(Debug, Default)]
struct Folder {
    /// In the folder's own order.
    entries: Vec<EntryId>,
    /// The same entries in the order asked for.
    shown: Vec<EntryId>,
}

/// The tree held in one order. Asking for another order, or in another language, makes a new one.
#[derive(Debug)]
pub struct DocumentTree {
    order: TreeOrder,
    names: NameOrder,
    folders: HashMap<Arc<str>, Folder>,
    entries: Entries,
}

#[derive(Debug, Default)]
struct Entries {
    held: Vec<Entry>,
    free: Vec<EntryId>,
    at_path: HashMap<Arc<str>, EntryId>,
}

/// The folders a change still has to put in order, the deepest first, so a time is settled before
/// the folder above reads it; each with the entries that go back into its order.
#[derive(Default)]
struct Pending(BTreeMap<(Reverse<usize>, Arc<str>), Vec<EntryId>>);

impl Pending {
    fn folder(&mut self, path: &Arc<str>) -> &mut Vec<EntryId> {
        let depth = if path.is_empty() {
            0
        } else {
            path.split('/').count()
        };
        self.0
            .entry((Reverse(depth), Arc::clone(path)))
            .or_default()
    }
}

fn folder_above(path: &str) -> Option<&str> {
    if path.is_empty() {
        return None;
    }
    Some(path.rsplit_once('/').map_or("", |(above, _)| above))
}

impl DocumentTree {
    /// `folders` holds every folder's entries in the folder's own order. O(entries), and one sort
    /// of each list.
    pub fn new<'a>(
        order: TreeOrder,
        names: NameOrder,
        folders: impl IntoIterator<Item = (&'a str, Vec<TreeEntry<'a>>)>,
    ) -> Self {
        let mut tree = Self {
            order,
            names,
            folders: HashMap::new(),
            entries: Entries::default(),
        };
        let folders = folders.into_iter().map(|(folder, rows)| FolderSplices {
            folder,
            splices: vec![Splice {
                position: 0,
                removed: 0,
                rows,
            }],
        });
        tree.update(folders.collect());
        tree
    }

    /// Follows a change and answers the folders whose order may differ. O(entries of the folders
    /// named, and of the ones above them whose newest note changed).
    pub fn update(&mut self, changes: Vec<FolderSplices<'_>>) -> Vec<Arc<str>> {
        let mut pending = Pending::default();
        let mut switched: Vec<Arc<str>> = Vec::new();
        let mut gone: Vec<EntryId> = Vec::new();
        for change in changes {
            let path: Arc<str> = change.folder.into();
            let folder = self.folders.entry(Arc::clone(&path)).or_default();
            let arrived = pending.folder(&path);
            let splices = change.splices.into_iter().map(|splice| {
                splice.map(|entry| {
                    let (id, replaced) = self.entries.hold(entry);
                    if replaced.is_some_and(|was_folder| was_folder != self.entries.is_folder(id)) {
                        switched.push(entry.path.into());
                    }
                    arrived.push(id);
                    id
                })
            });
            let splices = splices.collect();
            let left = splice::apply(&mut folder.entries, splices);
            self.entries.leave(&left);
            gone.extend(left);
            self.entries.renumber(&folder.entries);
        }
        // A folder that became a note too, or the reverse, dates everything beneath it anew.
        for path in switched {
            for (beneath, folder) in &self.folders {
                let rest = beneath.strip_prefix(&*path);
                if rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('/')) {
                    *pending.folder(beneath) = self.entries.lift(&folder.entries);
                }
            }
        }

        let mut changed = Vec::new();
        while let Some(((_, path), arrived)) = pending.0.pop_first() {
            let is_dated = self.is_dated(&path);
            let Some(folder) = self.folders.get_mut(&path) else {
                continue;
            };
            self.entries
                .put_in_order(&mut folder.shown, arrived, self.order, self.names, is_dated);
            let newest = self.entries.newest_ms(&folder.entries);
            if folder.entries.is_empty() {
                self.folders.remove(&path);
            }
            if let Some(id) = self.entries.date_folder(&path, newest) {
                let above: Arc<str> = folder_above(&path).unwrap_or_default().into();
                let arrived = pending.folder(&above);
                if !self.entries.is_moving(id) {
                    self.entries.lift(&[id]);
                    arrived.push(id);
                }
            }
            changed.push(path);
        }
        self.entries.free.extend(gone);
        changed
    }

    /// Whether only folders lie above this list: beneath a note that is also a folder no row has a
    /// time, and all are in order of name.
    fn is_dated(&self, path: &str) -> bool {
        std::iter::successors(Some(path), |path| folder_above(path))
            .filter_map(|path| self.entries.at(path))
            .all(|entry| entry.is_folder)
    }

    /// A folder's entries in the order asked for, by their position in its own order.
    pub fn shown(&self, folder: &str) -> Vec<u32> {
        let shown = self.folders.get(folder).map(|folder| &folder.shown);
        let shown = shown.into_iter().flatten();
        shown
            .filter_map(|&id| self.entries.get(id).map(|entry| entry.position))
            .collect()
    }
}

impl Entries {
    fn get(&self, id: EntryId) -> Option<&Entry> {
        self.held.get(id as usize)
    }

    fn at(&self, path: &str) -> Option<&Entry> {
        self.at_path.get(path).and_then(|&id| self.get(id))
    }

    fn is_folder(&self, id: EntryId) -> bool {
        self.get(id).is_some_and(|entry| entry.is_folder)
    }

    fn is_moving(&self, id: EntryId) -> bool {
        self.get(id).is_some_and(|entry| entry.is_moving)
    }

    /// Holds an arriving entry, and answers whether the one it replaces at that path was a folder.
    fn hold(&mut self, entry: TreeEntry<'_>) -> (EntryId, Option<bool>) {
        let path: Arc<str> = entry.path.into();
        let held = self.at(&path);
        let replaced = held.map(|held| held.is_folder);
        let (is_folder, modified_ms) = match entry.kind {
            TreeEntryKind::Note { modified_ms } => (false, modified_ms),
            // Its list is dated again when it changes; until then the time it had still holds.
            TreeEntryKind::Folder => (true, held.map_or(0, |held| held.modified_ms)),
        };
        let entry = Entry {
            path: Arc::clone(&path),
            name: entry.name.into(),
            is_folder,
            modified_ms,
            position: 0,
            is_moving: true,
        };
        let id = match self.free.pop() {
            Some(id) => {
                if let Some(place) = self.held.get_mut(id as usize) {
                    *place = entry;
                }
                id
            }
            None => {
                self.held.push(entry);
                EntryId::try_from(self.held.len() - 1).unwrap_or(EntryId::MAX)
            }
        };
        self.at_path.insert(path, id);
        (id, replaced)
    }

    /// Entries that left their folder; the caller frees them once no order holds them.
    fn leave(&mut self, left: &[EntryId]) {
        for &id in left {
            if let Some(entry) = self.held.get_mut(id as usize) {
                entry.is_moving = true;
                if self.at_path.get(&entry.path) == Some(&id) {
                    self.at_path.remove(&entry.path);
                }
            }
        }
    }

    /// Takes entries out of their folder's order, to be put back.
    fn lift(&mut self, entries: &[EntryId]) -> Vec<EntryId> {
        for &id in entries {
            if let Some(entry) = self.held.get_mut(id as usize) {
                entry.is_moving = true;
            }
        }
        entries.to_vec()
    }

    fn renumber(&mut self, entries: &[EntryId]) {
        for (&id, position) in entries.iter().zip(0..) {
            if let Some(entry) = self.held.get_mut(id as usize) {
                entry.position = position;
            }
        }
    }

    fn newest_ms(&self, entries: &[EntryId]) -> i64 {
        let times = entries.iter().filter_map(|&id| self.get(id));
        times
            .map(|entry| entry.modified_ms)
            .max()
            .unwrap_or(0)
            .max(0)
    }

    /// Gives the folder at `path` the time of its newest note, and answers its entry if that moved
    /// it. A note that is also a folder keeps its own time.
    fn date_folder(&mut self, path: &str, newest_ms: i64) -> Option<EntryId> {
        let id = *self.at_path.get(path)?;
        let entry = self.held.get_mut(id as usize)?;
        if !entry.is_folder || entry.modified_ms == newest_ms {
            return None;
        }
        entry.modified_ms = newest_ms;
        Some(id)
    }

    /// Puts `arrived` into the order of their folder, where no moving entry stays.
    fn put_in_order(
        &mut self,
        shown: &mut Vec<EntryId>,
        arrived: Vec<EntryId>,
        order: TreeOrder,
        names: NameOrder,
        is_dated: bool,
    ) {
        shown.retain(|&id| !self.is_moving(id));
        let notes_first = order.group == TreeGroup::NotesFirst;
        let by_time = order.sort == TreeSort::Recent && is_dated;
        let before = |id: EntryId| {
            self.get(id).map(|entry| {
                let time = if by_time { entry.modified_ms } else { 0 };
                (entry.is_folder == notes_first, Reverse(time))
            })
        };
        let name = |id: EntryId| self.get(id).map_or("", |entry| &entry.name);
        let after = |id: EntryId| self.get(id).map(|entry| entry.position);
        let compare = |&left: &EntryId, &right: &EntryId| -> Ordering {
            before(left)
                .cmp(&before(right))
                .then_with(|| names.compare(name(left), name(right)))
                .then_with(|| after(left).cmp(&after(right)))
        };
        let placed = arrived.clone();
        place_all(shown, arrived, compare, |shown| {
            names.sort_between(shown, before, name, after);
        });
        for id in placed {
            if let Some(entry) = self.held.get_mut(id as usize) {
                entry.is_moving = false;
            }
        }
    }
}
