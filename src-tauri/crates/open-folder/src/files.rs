//! The files of a folder: what the vault walk lists, and each note read into its row. Every path is
//! listed, judged and opened through `confined-files`; no hidden name is read.

use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::UNIX_EPOCH;

use confined_files::{
    ConfinedPath, FileStamp, StableReadError, VAULT_NOTE_MAX_BYTES, VaultRoot, WalkedFile,
    WalkedKind, walk_vault_files,
};

use crate::named_by::nfc;
use crate::note::document_row;
use crate::order::sort_by_name;
use crate::rows::{DocumentRow, SourceFileRow, WalkNotice};

/// A note's path as every row names it, in NFC, and the file it was found at.
#[derive(Debug, Clone)]
pub(crate) struct NoteFile {
    pub path: Arc<str>,
    pub file: ConfinedPath,
}

/// What one walk of the folder found. No note is opened.
pub(crate) struct Listing {
    pub notes: Vec<NoteFile>,
    pub sources: Vec<Arc<SourceFileRow>>,
    pub images: Vec<Arc<str>>,
    pub notice: WalkNotice,
}

/// Lists the folder, O(files). An error is the folder itself refusing to be listed.
pub(crate) fn list(root: &VaultRoot) -> io::Result<Listing> {
    let mut sources = Vec::new();
    let mut images: Vec<Arc<str>> = Vec::new();
    let outcome = walk_vault_files(root.path(), &mut |found| match found.kind {
        WalkedKind::Note => {}
        WalkedKind::Image => images.push(nfc(found.relative).into()),
        WalkedKind::Source => sources.extend(source_row(&found).map(Arc::new)),
    })?;
    sort_by_name(&mut images, |path| path);
    sort_by_name(&mut sources, |source: &Arc<SourceFileRow>| &source.path);
    let mut notes: Vec<NoteFile> = root
        .markdown_files()
        .into_iter()
        .filter_map(|file| {
            let path = format!("{}.md", root.slug_of(&file)?).into();
            Some(NoteFile { path, file })
        })
        .collect();
    // Two spellings of one name, which only some file systems keep apart: the first is the note.
    let mut listed = std::collections::HashSet::with_capacity(notes.len());
    notes.retain(|note| listed.insert(note.path.clone()));

    let sorted = |mut names: Vec<String>| {
        answer_format::utf16::sort(&mut names);
        names
    };
    let composed = |names: Vec<String>| names.iter().map(|name| nfc(name).into_owned()).collect();
    Ok(Listing {
        notes,
        sources,
        images,
        notice: WalkNotice {
            walk_truncated: outcome.partial.is_some(),
            pruned_dirs: sorted(composed(outcome.pruned)),
            skipped_note_dirs: sorted(composed(outcome.skipped_with_notes)),
            unread_notes: Vec::new(),
        },
    })
}

/// `None` when the file went while the folder was listed.
fn source_row(found: &WalkedFile<'_>) -> Option<SourceFileRow> {
    let metadata = found.entry.metadata().ok()?;
    let modified = metadata.modified().ok()?;
    let mtime = match modified.duration_since(UNIX_EPOCH) {
        Ok(since) => i64::try_from(since.as_millis()).ok()?,
        Err(before) => -i64::try_from(before.duration().as_millis()).ok()?,
    };
    Some(source(found.relative, metadata.len(), mtime))
}

pub(crate) fn source(relative: &str, bytes: u64, mtime: i64) -> SourceFileRow {
    let path = nfc(relative);
    let name = crate::note::tail(&path);
    // The extension is the path's: `sources/v1.2/plan` has none its name shows, and the app says
    // `2/plan` of it all the same.
    let format = path
        .rsplit_once('.')
        .filter(|(before, _)| !before.is_empty())
        .map(|(_, extension)| extension.to_lowercase())
        .unwrap_or_default();
    SourceFileRow {
        name: name.into(),
        format: format.into(),
        path: path.into(),
        bytes,
        mtime,
    }
}

/// What reading one note came to.
#[derive(Debug, Clone)]
pub(crate) enum NoteRead {
    Read(HeldNote),
    /// Over the size a note may have, or refused by the operating system: named in the walk notice.
    Unread,
    /// It kept changing while it was read.
    Unstill,
    /// No file is there any more.
    Gone,
}

/// A note's row and the version of the file it was read from; its text is not held.
#[derive(Debug, Clone)]
pub(crate) struct HeldNote {
    pub row: Arc<DocumentRow>,
    pub stamp: FileStamp,
}

pub(crate) fn read_note(note: &NoteFile) -> NoteRead {
    match note.file.stamp() {
        Ok(Some(stamp)) if stamp.size() > VAULT_NOTE_MAX_BYTES => return NoteRead::Unread,
        Ok(Some(_)) => {}
        Ok(None) => return NoteRead::Gone,
        Err(_) => return NoteRead::Unread,
    }
    match note.file.read_snapshot() {
        Ok(Some(snapshot)) => {
            let mtime = i64::try_from(snapshot.stamp.modified_whole_milliseconds()).unwrap_or(0);
            NoteRead::Read(HeldNote {
                row: Arc::new(document_row(&note.path, snapshot.bytes, mtime)),
                stamp: snapshot.stamp,
            })
        }
        Ok(None) => NoteRead::Gone,
        Err(StableReadError::Unstable) => NoteRead::Unstill,
        Err(StableReadError::Io(_)) => NoteRead::Unread,
    }
}

/// Notes read between two looks at whether the read is still wanted.
const NOTES_PER_STEP: usize = 64;

/// The caller no longer wants the folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cancelled;

/// Reads `notes` on the threads of the pool this runs on, in order, and calls `on_step` on this
/// thread with how many are read and the notes themselves, after each step it read. O(bytes).
pub(crate) fn read_notes(
    notes: &[NoteFile],
    is_cancelled: &(dyn Fn() -> bool + Sync),
    on_step: &mut (dyn FnMut(usize, &[Option<NoteRead>]) + Send),
) -> Result<Vec<NoteRead>, Cancelled> {
    let next = AtomicUsize::new(0);
    let step = || {
        let at = next.fetch_add(NOTES_PER_STEP, Ordering::Relaxed);
        let step = notes.get(at..)?.chunks(NOTES_PER_STEP).next()?;
        if is_cancelled() {
            return None;
        }
        Some((at, step.iter().map(read_note).collect::<Vec<_>>()))
    };
    let mut read: Vec<Option<NoteRead>> = vec![None; notes.len()];
    let mut count = 0;
    let mut keep = |(at, step): (usize, Vec<NoteRead>), read: &mut Vec<Option<NoteRead>>| {
        count += step.len();
        for (slot, note) in read.iter_mut().skip(at).zip(step) {
            *slot = Some(note);
        }
        count
    };
    let (done, steps) = std::sync::mpsc::channel();
    rayon::in_place_scope(|scope| {
        for _ in 1..rayon::current_num_threads() {
            let done = done.clone();
            scope.spawn(|_| {
                // Owned here, so the channel closes with the last reader.
                let done = done;
                while let Some(step) = step() {
                    if done.send(step).is_err() {
                        break;
                    }
                }
            });
        }
        // This thread reads too, and never waits for the others: on a pool with one thread they
        // would never run.
        while let Some(own) = step() {
            let mut count = keep(own, &mut read);
            for other in steps.try_iter() {
                count = keep(other, &mut read);
            }
            on_step(count, &read);
        }
    });
    drop(done);
    for other in steps {
        keep(other, &mut read);
    }
    // A step not taken was cancelled.
    read.into_iter()
        .collect::<Option<Vec<_>>>()
        .ok_or(Cancelled)
}
