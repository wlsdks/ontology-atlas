//! One open of a folder: the messages it sends and the revision each belongs to. The caller runs
//! one call at a time and keeps the batches that come meanwhile for after it.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use confined_files::VaultRoot;
use name_match::wire::PreparedSnapshot;
use ontology_graph::CompiledGraph;

use crate::agent_graph::{AgentGraph, AgentGraphError};
use crate::changed_paths::PathBatch;
use crate::folder::{Folder, FolderError, Reading};
use crate::held_rows::HeldRows;
use crate::message::{FolderEvent, FolderFailure, FolderMessage, RowChanges};
use crate::names::Names;
use crate::parts::{parts_of, row_count};
use crate::rows::{
    ConceptRow, DocumentRow, FolderContents, ProjectRow, RelationRow, SourceFileRow,
};
use crate::rows_cache::RowStore;
use crate::splices::position;

/// Past one row in this many, a folder sent again costs the WebView no more than its changes.
const RESET_SHARE: usize = 8;
/// A change this small is always told as one, however small the folder.
const CHANGED_ROWS_ALWAYS_TOLD: usize = 2_000;
/// Progress goes out once in this many notes: a read tells of every step it takes.
const PROGRESS_NOTES: usize = 1_000;
/// Rows turned into values and kept in one write, so a folder's values are never all in memory.
const KEPT_TOGETHER: usize = 1_000;

/// Sets a read aside: the window opened another folder, reloaded or closed.
#[derive(Debug, Default)]
pub struct Cancellation(AtomicBool);

impl Cancellation {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}

/// Who an open tells. One that can hear no more cancels the open.
pub trait Receiver: Send {
    fn message(&mut self, message: FolderMessage);

    /// Every name of `revision`, prepared for the name searches; told before the message that moves
    /// the page to it, so a page never asks about a revision that has none.
    fn names(&mut self, _revision: u32, _names: &Arc<PreparedSnapshot>) {}
}

impl<F: FnMut(FolderMessage) + Send> Receiver for F {
    fn message(&mut self, message: FolderMessage) {
        self(message);
    }
}

pub struct OpenFolder {
    open_id: u32,
    revision: u32,
    root: VaultRoot,
    /// `None` until the first read ends, and after a failure.
    held: Option<Folder>,
    /// Of the folder held, at its revision.
    names: Option<Names>,
    agent_graph: AgentGraph,
    /// Where the rows of a read are kept for the next open; none keeps nothing.
    row_store: Option<Arc<dyn RowStore>>,
}

impl OpenFolder {
    /// Nothing is read yet. `open_id` is the caller's, new for every open of a window.
    pub fn new(root: VaultRoot, open_id: u32) -> Self {
        Self {
            open_id,
            revision: 1,
            root,
            held: None,
            names: None,
            agent_graph: AgentGraph::default(),
            row_store: None,
        }
    }

    /// Takes the rows `store` kept of this folder when it reads, and keeps the rows of each read
    /// there for the next open.
    #[must_use]
    pub fn with_row_store(mut self, store: Arc<dyn RowStore>) -> Self {
        self.row_store = Some(store);
        self
    }

    pub fn open_id(&self) -> u32 {
        self.open_id
    }

    /// The folder held, as it was opened.
    pub fn root_path(&self) -> &std::path::Path {
        self.root.path()
    }

    pub fn revision(&self) -> u32 {
        self.revision
    }

    /// The notes of the revision held, in the app's order; none before the first read ends or
    /// after a failure.
    pub fn notes(&self) -> &[Arc<DocumentRow>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.notes.as_slice())
    }

    /// The page's graph: a node for every note that is a concept and for every name a note uses that
    /// no note defines, whether or not the notes have a `uid`.
    pub fn concepts(&self) -> &[Arc<ConceptRow>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.graph.concepts.as_slice())
    }

    /// The relations between [`Self::concepts`], in the direction the page draws them.
    pub fn relations(&self) -> &[Arc<RelationRow>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.graph.relations.as_slice())
    }

    /// The projects of the revision held.
    pub fn projects(&self) -> &[Arc<ProjectRow>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.projects.as_slice())
    }

    /// The files that are neither notes nor images.
    pub fn sources(&self) -> &[Arc<SourceFileRow>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.sources.as_slice())
    }

    /// The images, by path.
    pub fn images(&self) -> &[Arc<str>] {
        self.held
            .as_ref()
            .map_or(&[], |folder| folder.rows.images.as_slice())
    }

    /// What the folder holds, counted; `None` before the first read.
    pub fn contents(&self) -> Option<&FolderContents> {
        self.held.as_ref().map(|folder| &folder.rows.contents)
    }

    /// The graph an agent is answered from, of exactly the revision held. It refuses a folder whose
    /// notes lack a `uid` and looks at every file again, so a screen asks [`Self::relations`].
    pub fn agent_graph(&mut self) -> Result<&CompiledGraph, AgentGraphError> {
        let folder = self.held.as_ref().ok_or(AgentGraphError::NotHeld)?;
        self.agent_graph.of(&self.root, &folder.rows.notes)
    }

    /// Reads the folder and sends its rows as they arrive, then `ready`. Runs on the threads of the
    /// rayon pool it is called in. O(bytes of the notes).
    pub fn open(&mut self, cancellation: &Cancellation, receiver: &mut dyn Receiver) {
        let (open_id, revision) = (self.open_id, self.revision);
        let message = |event| FolderMessage {
            open_id,
            revision,
            event,
        };
        let mut told = None;
        let store = self.row_store.clone();
        let read = Folder::read(
            self.root.clone(),
            store.as_deref(),
            &|| cancellation.is_cancelled(),
            &mut |reading| match reading {
                _ if cancellation.is_cancelled() => {}
                Reading::Progress { read, total } => {
                    let is_due = told.is_none_or(|told| {
                        read >= told + PROGRESS_NOTES || (read == total && read > told)
                    });
                    if is_due {
                        told = Some(read);
                        receiver.message(message(FolderEvent::Progress {
                            read: position(read),
                            total: position(total),
                        }));
                    }
                }
                Reading::Rows(changes) => {
                    for part in parts_of(*changes) {
                        if cancellation.is_cancelled() {
                            return;
                        }
                        receiver.message(message(FolderEvent::Rows(part)));
                    }
                }
            },
        );
        match read {
            Ok((folder, kept, last)) => {
                // The names are made before the last rows are sent, so what making them takes and
                // the rows the page has yet to take are never held at once.
                let names = Names::of(&folder.rows);
                for part in parts_of(*last) {
                    if cancellation.is_cancelled() {
                        break;
                    }
                    receiver.message(message(FolderEvent::Rows(part)));
                }
                if cancellation.is_cancelled() {
                    self.fail(FolderError::Cancelled, receiver);
                    return;
                }
                receiver.names(revision, &names.prepared);
                receiver.message(message(FolderEvent::Ready));
                if let (Some(store), Some(deletions)) = (&store, kept.deletions()) {
                    // After ready, so a reopen's page is not kept waiting for what it keeps; a
                    // part at a time, so the values of a whole folder are never in memory at once.
                    for notes in folder.rows.notes.chunks(KEPT_TOGETHER) {
                        let to_keep = kept.values_of(notes);
                        if !to_keep.is_empty() {
                            store.keep(to_keep, None, deletions);
                        }
                    }
                    let notice = &folder.rows.notice;
                    if !notice.walk_truncated && !folder.has_unlisted_folders {
                        let retain = folder
                            .rows
                            .notes
                            .iter()
                            .map(|row| row.path.to_string())
                            .chain(notice.unread_notes.iter().cloned())
                            .collect();
                        store.keep(Vec::new(), Some(retain), deletions);
                    }
                }
                self.names = Some(names);
                self.held = Some(folder);
            }
            Err(error) => self.fail(error, receiver),
        }
    }

    /// Reads what the batch names and sends one change under the next revision, or the whole
    /// folder when that is as cheap to take or the batch is a rescan, whose paths say nothing of
    /// how much changed. A batch that changes nothing sends nothing.
    pub fn apply(
        &mut self,
        batch: &PathBatch,
        cancellation: &Cancellation,
        receiver: &mut dyn Receiver,
    ) {
        self.apply_batch(batch, batch.rescan, cancellation, receiver);
    }

    /// Compares every file with the version held and sends what no batch told, as [`Self::apply`]
    /// sends a batch; nothing when the folder is as held. A folder out of reach for now is left as
    /// held. O(files) stamps and the bytes of the notes that changed.
    pub fn check(&mut self, cancellation: &Cancellation, receiver: &mut dyn Receiver) {
        if VaultRoot::open(self.root.path()).is_err() {
            return;
        }
        let every_file = PathBatch {
            rescan: true,
            ..PathBatch::default()
        };
        self.apply_batch(&every_file, false, cancellation, receiver);
    }

    fn apply_batch(
        &mut self,
        batch: &PathBatch,
        is_told_whole: bool,
        cancellation: &Cancellation,
        receiver: &mut dyn Receiver,
    ) {
        let Some(folder) = &mut self.held else {
            return;
        };
        let before: Vec<(&String, Option<Arc<DocumentRow>>)> = batch
            .own_writes
            .iter()
            .map(|path| (path, folder.held_note(path).cloned()))
            .collect();
        match folder.apply(batch, &|| cancellation.is_cancelled()) {
            Ok(None) => {}
            Ok(Some(mut changes)) => {
                // Only a version this revision brings: a mark for one already told would hide the
                // next change someone else makes to that note.
                let own_writes: Vec<Arc<str>> = before
                    .into_iter()
                    .filter_map(|(path, before)| {
                        let note = folder.held_note(path)?;
                        let is_as_held = before.is_some_and(|before| Arc::ptr_eq(&before, note));
                        (!is_as_held).then(|| note.slug.clone())
                    })
                    .collect();
                self.revision = self.revision.wrapping_add(1);
                self.names = self
                    .names
                    .as_ref()
                    .map(|names| names.after(&changes, &folder.rows));
                let row_changes = row_count(&changes);
                let is_too_large = is_told_whole
                    || row_changes > CHANGED_ROWS_ALWAYS_TOLD
                        && row_changes * RESET_SHARE > folder.rows.row_count();
                self.tell_names(receiver);
                if is_too_large {
                    self.send_whole(own_writes, cancellation, receiver);
                    return;
                }
                changes.own_writes = own_writes;
                for part in parts_of(changes) {
                    if cancellation.is_cancelled() {
                        return;
                    }
                    self.send(FolderEvent::Changed(part), receiver);
                }
            }
            Err(error) => self.fail(error, receiver),
        }
    }

    /// Sends the folder again under a new revision, for a page that missed a message. After a
    /// failure the folder is read again.
    pub fn resync(&mut self, cancellation: &Cancellation, receiver: &mut dyn Receiver) {
        self.revision = self.revision.wrapping_add(1);
        if self.held.is_some() {
            self.tell_names(receiver);
            self.send_whole(Vec::new(), cancellation, receiver);
        } else {
            self.send(FolderEvent::Reset, receiver);
            self.open(cancellation, receiver);
        }
    }

    /// Ends the open after a panic in one of its calls, whose rows may be half moved.
    pub fn give_up(&mut self, receiver: &mut dyn Receiver) {
        self.fail(FolderError::Failed(FolderFailure::ReadFailed), receiver);
    }

    fn tell_names(&self, receiver: &mut dyn Receiver) {
        if let Some(names) = &self.names {
            receiver.names(self.revision, &names.prepared);
        }
    }

    fn send(&self, event: FolderEvent, receiver: &mut dyn Receiver) {
        receiver.message(FolderMessage {
            open_id: self.open_id,
            revision: self.revision,
            event,
        });
    }

    fn send_whole(
        &self,
        own_writes: Vec<Arc<str>>,
        cancellation: &Cancellation,
        receiver: &mut dyn Receiver,
    ) {
        let mut rows = self
            .held
            .as_ref()
            .map_or_else(RowChanges::default, |folder| {
                folder.rows.changes_from(&HeldRows::default())
            });
        rows.own_writes = own_writes;
        self.send(FolderEvent::Reset, receiver);
        for part in parts_of(rows) {
            if cancellation.is_cancelled() {
                return;
            }
            self.send(FolderEvent::Rows(part), receiver);
        }
        self.send(FolderEvent::Ready, receiver);
    }

    fn fail(&mut self, error: FolderError, receiver: &mut dyn Receiver) {
        self.held = None;
        self.names = None;
        if let FolderError::Failed(error) = error {
            self.send(FolderEvent::Failed { error }, receiver);
        }
    }
}
