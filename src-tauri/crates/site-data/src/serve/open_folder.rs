//! The open folder of a faked app runtime, held by `open-folder` as the app holds it: the caller
//! sends each file once and then the files of each batch, and gets back the messages the app's
//! channel would carry. The files are held in memory until the program lets the open go, and are
//! read through the same confined walk the app reads a folder by.
//!
//! ```text
//! {"command":"open_vault_start","files":[{"relativePath":"domains/a.md","mtimeMs":…,"bytes":"…"}]}
//! {"command":"open_vault_changed","openId":1,"files":[{"relativePath":"domains/a.md","mtimeMs":…,"bytes":null}]}
//! {"command":"open_vault_resync","openId":1}
//! ```
//!
//! A file whose `bytes` is `null` was deleted, and a batch with `"own":true` is a save of the app's
//! own. Each answer is
//! `{"openId":…,"messages":[…],"snapshot":…}`: `snapshot` numbers the names of the newest revision
//! the messages make, which the name commands ask by (`name_search.rs`), as the app's searches read
//! the names its held folder tells; it is absent when no revision was made.

use std::collections::{HashSet, VecDeque};
use std::sync::Arc;

use folder_answers::evidence::EvidenceRows;
use name_match::wire::PreparedSnapshot;
use open_folder::{
    Cancellation, FolderMessage, OpenFolder, PathBatch, Receiver, SentFile, SentFolder,
};
use serde::{Deserialize, Serialize};

use super::evidence::{GitNow, SentHistory};
use crate::name_search::HeldSnapshots;

/// More than the folders one test's pages have open together.
const OPENS_HELD: usize = 8;

/// The open was never made here, or has been let go: the app's `stale-open`.
const STALE_OPEN: &str = "stale-open";
/// The folder moved past the revision asked about: the app's `stale-revision`.
const STALE_REVISION: &str = "stale-revision";

/// The open and revision a question is asked on, as the page stamps it.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct HeldAt {
    open_id: u32,
    revision: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Told {
    open_id: u32,
    messages: Vec<FolderMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    snapshot: Option<u32>,
}

struct Held {
    folder: OpenFolder,
    /// Removed when the open is let go.
    sent: SentFolder,
    history: Option<Arc<SentHistory>>,
}

/// The last [`OPENS_HELD`] opens, the newest last.
#[derive(Default)]
pub(super) struct HeldFolders {
    held: VecDeque<Held>,
    last_open_id: u32,
}

impl HeldFolders {
    /// Writes `files` to a new folder and reads it as the app's `open_vault_start` does. O(bytes).
    pub(super) fn start(
        &mut self,
        files: &[SentFile],
        names: &mut HeldSnapshots,
    ) -> Result<Told, &'static str> {
        let sent = SentFolder::new(files).map_err(code)?;
        self.last_open_id = self.last_open_id.checked_add(1).unwrap_or(1);
        let mut held = Held {
            folder: OpenFolder::new(sent.root().clone(), self.last_open_id),
            sent,
            history: None,
        };
        let open_id = self.last_open_id;
        let told = told(open_id, names, |receiver| {
            held.folder.open(&Cancellation::default(), receiver);
        });
        self.held.push_back(held);
        if self.held.len() > OPENS_HELD {
            self.held.pop_front();
        }
        Ok(told)
    }

    /// Writes the batch's files and applies it as the app's watcher hands one on. O(bytes of the
    /// batch), then the folder's own cost of a change.
    pub(super) fn changed(
        &mut self,
        open_id: u32,
        files: &[SentFile],
        is_own: bool,
        names: &mut HeldSnapshots,
    ) -> Result<Told, &'static str> {
        let held = self.held_as(open_id)?;
        held.sent.write(files).map_err(code)?;
        let paths: Vec<String> = files
            .iter()
            .map(|file| file.relative_path.clone())
            .collect();
        let batch = PathBatch {
            own_writes: if is_own { paths.clone() } else { Vec::new() },
            paths,
            rescan: false,
        };
        Ok(told(open_id, names, |receiver| {
            held.folder
                .apply(&batch, &Cancellation::default(), receiver);
        }))
    }

    pub(super) fn resync(
        &mut self,
        open_id: u32,
        names: &mut HeldSnapshots,
    ) -> Result<Told, &'static str> {
        let held = self.held_as(open_id)?;
        Ok(told(open_id, names, |receiver| {
            held.folder.resync(&Cancellation::default(), receiver);
        }))
    }

    /// Answers `question` from the folder held at `at`, as the app's `HeldFolders::ask` does.
    pub(super) fn ask<T>(
        &mut self,
        at: HeldAt,
        question: impl FnOnce(&mut OpenFolder) -> Result<T, &'static str>,
    ) -> Result<T, &'static str> {
        let held = self.held_as(at.open_id)?;
        if held.folder.revision() != at.revision {
            return Err(STALE_REVISION);
        }
        question(&mut held.folder)
    }

    /// What Git says of the open, for every question after it that carries no history.
    pub(super) fn keep_history(
        &mut self,
        open_id: u32,
        history: SentHistory,
    ) -> Result<(), &'static str> {
        self.held_as(open_id)?.history = Some(Arc::new(history));
        Ok(())
    }

    /// The rows the evidence questions read, and the history they are answered by: the line's own,
    /// else the open's.
    pub(super) fn ask_with_history(
        &mut self,
        at: HeldAt,
        history: Option<SentHistory>,
        uncommitted: Option<HashSet<String>>,
    ) -> Result<(EvidenceRows, Option<GitNow>), &'static str> {
        let rows = self.ask(at, |folder| Ok(EvidenceRows::of(folder)))?;
        let held = self.held_as(at.open_id)?.history.clone();
        let git = history.map(Arc::new).or(held).map(|history| GitNow {
            history,
            uncommitted,
        });
        Ok((rows, git))
    }

    fn held_as(&mut self, open_id: u32) -> Result<&mut Held, &'static str> {
        self.held
            .iter_mut()
            .find(|held| held.folder.open_id() == open_id)
            .ok_or(STALE_OPEN)
    }
}

/// What one call tells: its messages and the names of the newest revision it made.
#[derive(Default)]
struct Heard {
    messages: Vec<FolderMessage>,
    names: Option<Arc<PreparedSnapshot>>,
}

impl Receiver for Heard {
    fn message(&mut self, message: FolderMessage) {
        self.messages.push(message);
    }

    fn names(&mut self, _revision: u32, names: &Arc<PreparedSnapshot>) {
        self.names = Some(Arc::clone(names));
    }
}

fn told(open_id: u32, held: &mut HeldSnapshots, run: impl FnOnce(&mut dyn Receiver)) -> Told {
    let mut heard = Heard::default();
    run(&mut heard);
    Told {
        open_id,
        messages: heard.messages,
        snapshot: heard.names.map(|names| held.keep(names)),
    }
}

fn code(error: open_folder::SentError) -> &'static str {
    match error {
        open_folder::SentError::Malformed => "file-malformed",
    }
}
