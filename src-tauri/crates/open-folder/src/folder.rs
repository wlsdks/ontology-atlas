//! A folder held in memory at its newest revision: its rows, and the version of each note they
//! were read from. Nothing here holds a note's text.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use confined_files::{ConfinedPath, FileStamp, VaultRoot};
use rayon::prelude::*;

use crate::changed_paths::{ChangedFile, HeldPaths, PathBatch, Plan, plan};
use crate::files::{
    Cancelled, HeldNote, NoteFile, NoteRead, UnlistedFolders, list, read_note, read_notes, source,
};
use crate::graph::Scope;
use crate::held_rows::{HeldRows, NextNotes};
use crate::message::{FolderFailure, RowChanges};
use crate::named_by::NoteEdit;
use crate::order;
use crate::rows::{DocumentRow, SourceFileRow, WalkNotice};
use crate::rows_cache::{KeptRows, RowStore};

/// Why a folder gave no rows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FolderError {
    Failed(FolderFailure),
    Cancelled,
}

impl From<Cancelled> for FolderError {
    fn from(Cancelled: Cancelled) -> Self {
        Self::Cancelled
    }
}

/// Node folders are read first, so a folder still being read shows its concepts before its prose.
const FIRST_FOLDERS: [&str; 4] = ["projects", "domains", "capabilities", "elements"];
/// A smaller folder is read before a partial list would help.
const ARRIVING_NOTES_MIN: usize = 400;
const FIRST_ROWS_AFTER: Duration = Duration::from_millis(200);
const NEXT_ROWS_AFTER: Duration = Duration::from_secs(1);

/// Notes stamped together on one thread, so neighbours share their folder's open handle.
const STAMPED_TOGETHER: usize = 256;

/// Each note's kept row while its file is at the stamp it was read at. O(files) stamps, spread
/// over the pool; none when nothing is kept.
fn taken_rows(notes: &[NoteFile], kept: &KeptRows) -> Vec<Option<HeldNote>> {
    if kept.is_empty() {
        return vec![None; notes.len()];
    }
    notes
        .par_chunks(STAMPED_TOGETHER)
        .flat_map_iter(|notes| {
            let files: Vec<ConfinedPath> = notes.iter().map(|note| note.file.clone()).collect();
            ConfinedPath::stamps(&files)
                .into_iter()
                .zip(notes)
                .map(|(stamp, note)| {
                    let stamp = stamp.ok().flatten()?;
                    let row = kept.row(&note.path, stamp)?;
                    Some(HeldNote { row, stamp })
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

fn read_tier(path: &str) -> usize {
    path.split_once('/').map_or(0, |(folder, _)| {
        FIRST_FOLDERS
            .iter()
            .position(|first| *first == folder)
            .map_or(FIRST_FOLDERS.len() + 1, |at| at + 1)
    })
}

/// What a read tells its caller while it goes on.
pub(crate) enum Reading {
    Progress { read: usize, total: usize },
    Rows(Box<RowChanges>),
}

#[derive(Debug)]
pub(crate) struct Folder {
    root: VaultRoot,
    pub rows: HeldRows,
    /// Of each note, in the order of `rows.notes`.
    stamps: Vec<FileStamp>,
    /// Whether the read met a folder it could not list whole, so notes may be there that no row names.
    pub has_unlisted_folders: bool,
}

impl Folder {
    /// Lists and reads the folder, handing on the rows as they arrive, and answers with the last
    /// of them, after which the caller holds every row. A note whose file is still the version `store` kept a row of is
    /// not read again; what the store answered comes back with the folder, to keep the rows read
    /// there. O(files + bytes of the notes read), and one assembly of every list for each time
    /// rows are handed on.
    pub fn read(
        root: VaultRoot,
        store: Option<&dyn RowStore>,
        is_cancelled: &(dyn Fn() -> bool + Sync),
        tell: &mut (dyn FnMut(Reading) + Send),
    ) -> Result<(Self, KeptRows, Box<RowChanges>), FolderError> {
        let started = Instant::now();
        // The store's rows are read and parsed while the folder is listed: neither needs the other.
        let (listing, kept) =
            rayon::join(|| list(&root), || store.map_or_default(KeptRows::of_store));
        let mut listing = listing.map_err(|_| FolderError::Failed(failure_of(&root)))?;
        listing.notes.sort_by_key(|note| read_tier(&note.path));
        let total = listing.notes.len();
        let (sources, images) = (Arc::new(listing.sources), Arc::new(listing.images));
        let notice = Arc::new(listing.notice.clone());
        tell(Reading::Progress { read: 0, total });

        let mut kept = kept;
        if let Some(store) = store {
            let paths: Vec<Arc<str>> = listing.notes.iter().map(|note| note.path.clone()).collect();
            kept.complete(store, &paths);
        }
        let taken = taken_rows(&listing.notes, &kept);
        let unread_notes: Vec<NoteFile> = listing
            .notes
            .iter()
            .zip(&taken)
            .filter(|(_, taken)| taken.is_none())
            .map(|(note, _)| note.clone())
            .collect();
        let taken_count = total - unread_notes.len();
        let mut sent = HeldRows::default();
        let mut sent_at: Option<Instant> = None;
        let read = read_notes(&unread_notes, is_cancelled, &mut |count, read| {
            tell(Reading::Progress {
                read: taken_count + count,
                total,
            });
            let is_due = match sent_at {
                None => started.elapsed() >= FIRST_ROWS_AFTER,
                Some(sent_at) => sent_at.elapsed() >= NEXT_ROWS_AFTER,
            };
            if total < ARRIVING_NOTES_MIN || !is_due || taken_count + count == total {
                return;
            }
            let notes = taken
                .iter()
                .flatten()
                .map(|note| note.row.clone())
                .chain(read.iter().flatten().filter_map(|read| match read {
                    NoteRead::Read(note) => Some(note.row.clone()),
                    _ => None,
                }))
                .collect();
            let (arriving, changes) = HeldRows::of_after(
                in_order(notes, |note| note),
                sources.clone(),
                images.clone(),
                notice.clone(),
                Scope::Arriving,
                std::mem::take(&mut sent),
            );
            tell(Reading::Rows(Box::new(changes)));
            sent = arriving;
            sent_at = Some(Instant::now());
        })?;
        let mut read = read.into_iter();
        let read: Vec<NoteRead> = taken
            .into_iter()
            .map(|taken| match taken {
                Some(note) => NoteRead::Read(note),
                None => read.next().unwrap_or(NoteRead::Gone),
            })
            .collect();
        tell(Reading::Progress { read: total, total });

        let mut unread = Vec::new();
        let mut notes: Vec<HeldNote> = Vec::with_capacity(read.len());
        for (file, read) in listing.notes.iter().zip(read) {
            match read {
                NoteRead::Read(note) => notes.push(note),
                NoteRead::Unread | NoteRead::Unstill => unread.push(file.path.to_string()),
                NoteRead::Gone => {}
            }
        }
        answer_format::utf16::sort(&mut unread);
        let notes = in_order(notes, |note| &note.row);
        let stamps = notes.iter().map(|note| note.stamp).collect();
        let (rows, last) = HeldRows::of_after(
            notes.into_iter().map(|note| note.row).collect(),
            sources,
            images,
            Arc::new(WalkNotice {
                unread_notes: unread,
                ..listing.notice
            }),
            Scope::Whole,
            sent,
        );
        let folder = Self {
            root,
            rows,
            stamps,
            has_unlisted_folders: !listing.unlisted.is_empty(),
        };
        Ok((folder, kept, Box::new(last)))
    }

    /// Reads what `batch` names and moves to the next revision. `None` when every file is the
    /// version already held.
    pub fn apply(
        &mut self,
        batch: &PathBatch,
        is_cancelled: &(dyn Fn() -> bool + Sync),
    ) -> Result<Option<RowChanges>, FolderError> {
        // Asked first: every path of a folder that is gone reads as a deleted note.
        VaultRoot::open(self.root.path())
            .map_err(|_| FolderError::Failed(FolderFailure::FolderGone))?;
        let update = match plan(&self.root, &self.rows, &self.rows.notice, batch) {
            Plan::Files(files) => self.update_of_files(files),
            Plan::ListAgain => self.update_of_listing(is_cancelled)?,
        };
        Ok(self.apply_update(update))
    }

    fn update_of_files(&self, files: Vec<ChangedFile>) -> Update {
        let mut update = Update::of(&self.rows);
        let mut notes: Vec<NoteFile> = Vec::new();
        for file in files {
            match file {
                ChangedFile::Note(note) => notes.push(note),
                ChangedFile::Source {
                    relative,
                    bytes,
                    mtime,
                } => {
                    let row = Arc::new(source(&relative, bytes, mtime));
                    put(&mut update.sources, row, |row| &row.path);
                }
                ChangedFile::Image(path) => put(&mut update.images, path.into(), |path| path),
                ChangedFile::Gone(path) => {
                    take(&mut update.sources, &path, |row| &row.path);
                    take(&mut update.images, &path, |image| image);
                    update.notes.push((path.into(), NoteRead::Gone));
                }
            }
        }
        update.notes.par_extend(
            notes
                .par_iter()
                .map(|note| (note.path.clone(), read_note(note))),
        );
        update
    }

    /// Lists the folder again and reads each note whose file is not the version held.
    fn update_of_listing(
        &self,
        is_cancelled: &(dyn Fn() -> bool + Sync),
    ) -> Result<Update, FolderError> {
        let listing = list(&self.root).map_err(|_| FolderError::Failed(failure_of(&self.root)))?;
        let held: HashMap<&str, FileStamp> = self
            .rows
            .notes
            .iter()
            .zip(&self.stamps)
            .map(|(note, stamp)| (&*note.path, *stamp))
            .collect();
        let files: Vec<ConfinedPath> = listing.notes.iter().map(|note| note.file.clone()).collect();
        let stamps = ConfinedPath::stamps(&files);
        let listed: HashSet<&str> = listing.notes.iter().map(|note| &*note.path).collect();
        let gone = held
            .keys()
            .copied()
            .chain(self.rows.notice.unread_notes.iter().map(String::as_str))
            .filter(|path| !listed.contains(path) && !listing.unlisted.may_hold(path))
            .map(|path| (Arc::from(path), NoteRead::Gone));
        let changed: Vec<NoteFile> = listing
            .notes
            .iter()
            .zip(stamps)
            .filter(|(note, stamp)| match (held.get(&*note.path), stamp) {
                (Some(held), Ok(Some(stamp))) => held != stamp,
                _ => true,
            })
            .map(|(note, _)| note.clone())
            .collect();
        let mut notes: Vec<(Arc<str>, NoteRead)> = gone.collect();
        let read = read_notes(&changed, is_cancelled, &mut |_, _| {})?;
        notes.extend(changed.iter().map(|note| note.path.clone()).zip(read));
        Ok(Update {
            notes,
            sources: kept_if_equal(
                &self.rows.sources,
                with_unlisted(
                    listing.sources,
                    &self.rows.sources,
                    &listing.unlisted,
                    |row| &row.path,
                ),
            ),
            images: kept_if_equal(
                &self.rows.images,
                with_unlisted(
                    listing.images,
                    &self.rows.images,
                    &listing.unlisted,
                    |path| path,
                ),
            ),
            notice: listing.notice,
        })
    }

    fn apply_update(&mut self, update: Update) -> Option<RowChanges> {
        let Update {
            notes: mut read,
            sources,
            images,
            mut notice,
        } = update;
        read.sort_by(|(left, _), (right, _)| left.cmp(right));
        read.dedup_by(|(left, _), (right, _)| left == right);

        let mut unread: Vec<String> = self.rows.notice.unread_notes.clone();
        unread.retain(|path| {
            read.binary_search_by(|(named, _)| (**named).cmp(path.as_str()))
                .is_err()
        });
        let mut leaves: HashSet<usize> = HashSet::new();
        let mut replaced: HashMap<usize, HeldNote> = HashMap::new();
        let mut arrives: Vec<HeldNote> = Vec::new();
        for (path, read) in read {
            let held = self.position_of(&path);
            match (read, held) {
                // It is still being written, and the watcher will say so again.
                (NoteRead::Unstill, Some(_)) => {}
                (NoteRead::Read(note), Some(at)) => {
                    replaced.insert(at, note);
                }
                (NoteRead::Read(note), None) => arrives.push(note),
                (NoteRead::Gone, held) => leaves.extend(held),
                (NoteRead::Unread | NoteRead::Unstill, held) => {
                    leaves.extend(held);
                    unread.push(path.to_string());
                }
            }
        }
        answer_format::utf16::sort(&mut unread);
        notice.unread_notes = unread;
        let notice = if notice == *self.rows.notice {
            self.rows.notice.clone()
        } else {
            Arc::new(notice)
        };
        let next = self.next_notes(&leaves, replaced, in_order(arrives, |note| &note.row));
        let is_unchanged = next.edits.is_empty()
            && next.saved.is_empty()
            && Arc::ptr_eq(&sources, &self.rows.sources)
            && Arc::ptr_eq(&images, &self.rows.images)
            && Arc::ptr_eq(&notice, &self.rows.notice);
        (!is_unchanged).then(|| self.rows.apply(next, sources, images, notice))
    }

    /// Merges the batch into the notes, O(notes) pointers. Also moves the stamps.
    fn next_notes(
        &mut self,
        leaves: &HashSet<usize>,
        mut replaced: HashMap<usize, HeldNote>,
        arrives: Vec<HeldNote>,
    ) -> NextNotes {
        let held = &self.rows.notes;
        let length = held.len() + arrives.len();
        let mut next = NextNotes {
            notes: Vec::with_capacity(length),
            edits: Vec::new(),
            saved: Vec::new(),
        };
        let mut stamps = Vec::with_capacity(length);
        let arrive = |note: HeldNote, next: &mut NextNotes, stamps: &mut Vec<FileStamp>| {
            next.edits.push((
                Some(next.notes.len()),
                NoteEdit {
                    before: None,
                    after: Some(note.row.clone()),
                },
            ));
            next.notes.push(note.row);
            stamps.push(note.stamp);
        };
        let mut arrives = arrives
            .into_iter()
            .map(|note| (self.insertion_point(&note.row.slug), note))
            .peekable();
        for (at, (row, stamp)) in held.iter().zip(&self.stamps).enumerate() {
            while let Some((_, note)) = arrives.next_if(|(before, _)| *before <= at) {
                arrive(note, &mut next, &mut stamps);
            }
            if leaves.contains(&at) {
                let edit = NoteEdit {
                    before: Some(row.clone()),
                    after: None,
                };
                next.edits.push((None, edit));
                continue;
            }
            let Some(note) = replaced.remove(&at) else {
                next.notes.push(row.clone());
                stamps.push(*stamp);
                continue;
            };
            stamps.push(note.stamp);
            if *note.row == **row {
                next.notes.push(row.clone());
                continue;
            }
            if note.row.says_the_same_as(row) {
                next.saved.push((next.notes.len(), row.clone()));
            } else {
                next.edits.push((
                    Some(next.notes.len()),
                    NoteEdit {
                        before: Some(row.clone()),
                        after: Some(note.row.clone()),
                    },
                ));
            }
            next.notes.push(note.row);
        }
        for (_, note) in arrives {
            arrive(note, &mut next, &mut stamps);
        }
        self.stamps = stamps;
        next
    }

    /// The note held at `path`: the same row, by pointer, until a read changes it.
    pub fn held_note(&self, path: &str) -> Option<&Arc<DocumentRow>> {
        self.rows.notes.get(self.position_of(path)?)
    }

    fn insertion_point(&self, slug: &str) -> usize {
        self.rows
            .notes
            .partition_point(|note| order::compare(&note.slug, slug).is_lt())
    }

    fn position_of(&self, path: &str) -> Option<usize> {
        self.rows.position_of(path)
    }
}

impl HeldRows {
    fn position_of(&self, path: &str) -> Option<usize> {
        let slug = path.strip_suffix(".md")?;
        self.notes
            .binary_search_by(|note| order::compare(&note.slug, slug))
            .ok()
    }
}

impl HeldPaths for HeldRows {
    fn holds(&self, path: &str) -> bool {
        self.position_of(path).is_some()
            || self
                .sources
                .binary_search_by(|source| order::compare(&source.path, path))
                .is_ok()
            || self
                .images
                .binary_search_by(|image| order::compare(image, path))
                .is_ok()
            || self.notice.unread_notes.iter().any(|unread| unread == path)
    }

    fn each_path(&self) -> Box<dyn Iterator<Item = &str> + '_> {
        Box::new(
            self.notes
                .iter()
                .map(|note| &*note.path)
                .chain(self.sources.iter().map(|source| &*source.path))
                .chain(self.images.iter().map(|image| &**image))
                .chain(self.notice.unread_notes.iter().map(String::as_str)),
        )
    }
}

/// What a batch came to on the disk.
struct Update {
    /// Each note the batch touched, by its NFC path.
    notes: Vec<(Arc<str>, NoteRead)>,
    sources: Arc<Vec<Arc<SourceFileRow>>>,
    images: Arc<Vec<Arc<str>>>,
    /// Its unread notes are the caller's to fill in.
    notice: WalkNotice,
}

impl Update {
    fn of(rows: &HeldRows) -> Self {
        Self {
            notes: Vec::new(),
            sources: rows.sources.clone(),
            images: rows.images.clone(),
            notice: (*rows.notice).clone(),
        }
    }
}

/// Puts `row` at its place in the sorted `list`, over the row of its name; an equal one stays.
fn put<Row: ?Sized + PartialEq>(
    list: &mut Arc<Vec<Arc<Row>>>,
    row: Arc<Row>,
    name_of: impl Fn(&Row) -> &str,
) {
    match list.binary_search_by(|held| order::compare(name_of(held), name_of(&row))) {
        Ok(at) if list.get(at).is_some_and(|held| *held == row) => {}
        Ok(at) => {
            if let Some(held) = Arc::make_mut(list).get_mut(at) {
                *held = row;
            }
        }
        Err(at) => Arc::make_mut(list).insert(at, row),
    }
}

fn take<Row: ?Sized>(list: &mut Arc<Vec<Arc<Row>>>, name: &str, name_of: impl Fn(&Row) -> &str) {
    if let Ok(at) = list.binary_search_by(|held| order::compare(name_of(held), name)) {
        Arc::make_mut(list).remove(at);
    }
}

/// The rows listed now, with each held one that may still be in a folder the system would not list.
fn with_unlisted<Row: ?Sized>(
    mut listed: Vec<Arc<Row>>,
    held: &[Arc<Row>],
    unlisted: &UnlistedFolders,
    path_of: impl Fn(&Row) -> &str,
) -> Vec<Arc<Row>> {
    if unlisted.is_empty() {
        return listed;
    }
    let named: HashSet<&str> = listed.iter().map(|row| path_of(row)).collect();
    let mut may_be_there: Vec<Arc<Row>> = held
        .iter()
        .filter(|row| unlisted.may_hold(path_of(row)) && !named.contains(path_of(row)))
        .cloned()
        .collect();
    listed.append(&mut may_be_there);
    order::sort_by_name(&mut listed, |row| path_of(row));
    listed
}

fn kept_if_equal<Row: ?Sized + PartialEq>(
    held: &Arc<Vec<Arc<Row>>>,
    next: Vec<Arc<Row>>,
) -> Arc<Vec<Arc<Row>>> {
    if **held == next {
        held.clone()
    } else {
        Arc::new(next)
    }
}

fn in_order<T: Send>(mut notes: Vec<T>, row_of: impl Fn(&T) -> &Arc<DocumentRow> + Sync) -> Vec<T> {
    notes.par_sort_by_cached_key(|note| order::Key::of(&row_of(note).slug));
    notes
}

fn failure_of(root: &VaultRoot) -> FolderFailure {
    match VaultRoot::open(root.path()) {
        Ok(_) => FolderFailure::ReadFailed,
        Err(_) => FolderFailure::FolderGone,
    }
}
