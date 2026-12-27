//! Files of the folder that a scan does not look for: anything but Markdown. One is copied as a tool is about to
//! write it, and each scan of the turn looks at it from then on. One that may not be copied is watched by its
//! stamp alone, so its change is named and no undo reaches it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;
use std::sync::Arc;

use confined_files::{folded_name, names_hidden_or_credential_file, vault_walk_skips_folder};
use vault_index::{Stamp, Volume};

use super::UndoStore;
use super::state::VaultState;
use crate::conversation_record::{ConversationRecord, GroupFile, NOT_COPIED, id_of_a_doubt};
use crate::cut_short_turn::{MarkedStamp, OpenTurnMark};
use crate::told_turn::WhyCannotTell;
use crate::undo_error::UndoError;
use crate::vault_scan::{VaultScan, below_any, current_version};

/// The agent waits for the copy, and each look of the turn reads the file again, so one file costs a moment. The
/// file tools of an agent write text that a model wrote, which is far below it.
pub const MOST_OF_A_FILE: u64 = 8 * 1024 * 1024;
/// Of all copies a turn makes of such files. Sixteen turns that use it up fit into what the store keeps.
pub const MOST_OF_A_TURN: u64 = 64 * 1024 * 1024;

#[derive(Clone, Copy)]
pub(super) struct Bounds {
    pub(super) of_a_file: u64,
    pub(super) of_a_turn: u64,
}

impl Default for Bounds {
    fn default() -> Self {
        Self {
            of_a_file: MOST_OF_A_FILE,
            of_a_turn: MOST_OF_A_TURN,
        }
    }
}

/// Of the open turn.
#[derive(Default)]
pub(super) struct OtherFiles {
    /// With the stamp of the first copy, `None` for a file that was not there.
    pub(super) copied: BTreeMap<String, Option<MarkedStamp>>,
    copied_bytes: u64,
    not_copied: BTreeMap<String, NotCopied>,
}

struct NotCopied {
    stood: Option<MarkedStamp>,
    seen: Option<MarkedStamp>,
}

impl NotCopied {
    const fn new(stood: Option<MarkedStamp>) -> Self {
        Self { stood, seen: stood }
    }

    /// `None` where nothing changed, as far as its stamp tells.
    fn change(&self, path: &str) -> Option<GroupFile> {
        let side = |stamp: Option<MarkedStamp>| stamp.map(|_| NOT_COPIED.to_owned());
        (self.stood != self.seen).then(|| GroupFile {
            path: path.to_owned(),
            before: side(self.stood),
            after: side(self.seen),
            before_mode: None,
        })
    }
}

impl OtherFiles {
    pub(super) fn copies(&self, relative: &str) -> bool {
        self.copied.contains_key(relative)
    }

    pub(super) fn paths(&self) -> BTreeSet<String> {
        self.copied.keys().cloned().collect()
    }

    fn knows(&self, relative: &str) -> bool {
        let folded = folded_name(relative);
        let mut known = self.copied.keys().chain(self.not_copied.keys());
        known.any(|path| folded_name(path) == folded)
    }

    /// What a mark of an earlier launch names, so that a scan finds it.
    pub(super) fn of(mark: &OpenTurnMark) -> Self {
        Self {
            copied: mark.copied.clone(),
            ..Self::default()
        }
    }

    /// What scans copied of these files as well.
    pub(super) fn note_copies(&mut self, previous: &VaultScan, next: &VaultScan) {
        for path in self.copied.keys() {
            let now = next.files.get(path);
            let known = previous.files.get(path).map(|version| &version.hash);
            if let Some(now) = now.filter(|now| Some(&now.hash) != known) {
                self.copied_bytes += now.size();
            }
        }
    }

    /// Each that changed since the last look: its row then, and its row now.
    fn moved(&self, root: &Path) -> Vec<Moved> {
        let volume = Volume::of(root);
        let moved = self.not_copied.iter().filter_map(|(path, known)| {
            let seen = stamp_at(root, path, &volume).map(MarkedStamp::from);
            (seen != known.seen).then(|| {
                let now = NotCopied { seen, ..*known };
                Moved {
                    was: known.change(path),
                    is: now.change(path),
                    path: path.clone(),
                    seen,
                }
            })
        });
        moved.collect()
    }

    pub(super) fn look(&self, root: &Path) -> LookedAt {
        LookedAt(self.moved(root))
    }

    /// Once the record is written.
    pub(super) fn has_recorded(&mut self, looked: LookedAt) {
        for moved in looked.0 {
            if let Some(known) = self.not_copied.get_mut(&moved.path) {
                known.seen = moved.seen;
            }
        }
    }
}

struct Moved {
    path: String,
    was: Option<GroupFile>,
    is: Option<GroupFile>,
    seen: Option<MarkedStamp>,
}

pub(super) struct LookedAt(Vec<Moved>);

impl LookedAt {
    pub(super) const fn is_news(&self) -> bool {
        !self.0.is_empty()
    }

    pub(super) fn note_in(&self, record: &mut ConversationRecord, turn: u32, now: i64) {
        for moved in &self.0 {
            if let Some(was) = &moved.was {
                record.withdraw_doubt(&id_of_a_doubt(turn, was));
            }
            if let Some(is) = moved.is.clone() {
                let why = WhyCannotTell::ToolWithoutProof;
                record.note_not_told_yet(turn, is, why, now);
            }
        }
    }
}

/// The stamp of the regular file at `relative`, with no link on the way.
pub(crate) fn stamp_at(root: &Path, relative: &str, volume: &Volume) -> Option<Stamp> {
    let path = root.join(relative);
    let mut folders = path.ancestors().skip(1).take_while(|one| *one != root);
    let is_there = |folder: &Path| fs::symlink_metadata(folder).is_ok_and(|one| one.is_dir());
    folders.all(is_there).then(|| volume.stamp(&path)).flatten()
}

/// `false` for a link, a folder, or what cannot be looked at: none of them is a file that a tool makes.
fn is_nothing_there(root: &Path, relative: &str) -> bool {
    let path = root.join(relative);
    let mut ways = path.ancestors().take_while(|one| *one != root);
    let nearest = ways.find_map(|one| match fs::symlink_metadata(one) {
        Err(error) if error.kind() == ErrorKind::NotFound => None,
        there => Some(there.is_ok_and(|there| there.is_dir()) && *one != *path),
    });
    nearest.unwrap_or(true)
}

fn is_in_a_system_folder(relative: &str) -> bool {
    let folders = relative.rsplit_once('/').map_or("", |(folders, _)| folders);
    folders.split('/').any(vault_walk_skips_folder)
}

impl UndoStore {
    #[cfg(test)]
    pub(super) const fn with_bounds(mut self, of_a_file: u64, of_a_turn: u64) -> Self {
        self.bounds = Bounds {
            of_a_file,
            of_a_turn,
        };
        self
    }

    /// Copies each of `paths` (below the folder, `/` separated) that no scan looks for, before a call writes it.
    /// One that is too large, or that `withholds` or this store never copies, is watched by its stamp.
    pub fn copy_before_a_write(
        &self,
        conversation_id: &str,
        turn_id: &str,
        paths: &[String],
        withholds: impl Fn(&str) -> bool,
    ) -> Result<(), UndoError> {
        let others: Vec<&String> = paths.iter().filter(|path| !self.tracks(path)).collect();
        if others.is_empty() {
            return Ok(());
        }
        let cell = self.state();
        let volume = Volume::of(&self.root);
        for path in others {
            let mut state = cell.lock();
            Self::open_turn(&state, conversation_id, turn_id)?;
            if state.other_files.knows(path) {
                continue;
            }
            self.load_scan(&mut state);
            let is_below_unseen =
                (state.scan.as_ref()).is_some_and(|scan| below_any(path, &scan.unseen));
            let room = self
                .bounds
                .of_a_turn
                .saturating_sub(state.other_files.copied_bytes);
            let content = self.content(&mut state);
            drop(state);

            let stamp = stamp_at(&self.root, path, &volume);
            let size = stamp.map_or(0, |stamp| u64::try_from(stamp.size).unwrap_or(u64::MAX));
            let is_never_copied = is_below_unseen
                || names_hidden_or_credential_file(path)
                || is_in_a_system_folder(path)
                || withholds(path)
                || size > self.bounds.of_a_file.min(room)
                || room == 0;
            let copy = if is_never_copied {
                None
            } else if stamp.is_none() {
                is_nothing_there(&self.root, path).then_some(None)
            } else {
                // One that cannot be read is watched, and the write goes on.
                let read = current_version(&self.root, path).ok();
                read.filter(|read| {
                    let kept = read
                        .as_ref()
                        .map(|(version, bytes)| content.put(&version.hash, bytes));
                    kept.is_none_or(|kept| kept.is_ok())
                })
            };
            let mut state = cell.wait_until(cell.lock(), |state| !state.scanning);
            Self::open_turn(&state, conversation_id, turn_id)?;
            let marked = stamp.map(MarkedStamp::from);
            match copy {
                None => {
                    let watched = NotCopied::new(marked);
                    state.other_files.not_copied.insert(path.clone(), watched);
                }
                Some(version) => {
                    if let Some((version, _)) = version {
                        state.other_files.copied_bytes += version.size();
                        let scan = state.scan.get_or_insert_default();
                        Arc::make_mut(scan).files.insert(path.clone(), version);
                    }
                    state.other_files.copied.insert(path.clone(), marked);
                }
            }
        }
        self.write_mark(&cell.lock())
    }

    fn write_mark(&self, state: &VaultState) -> Result<(), UndoError> {
        let Some(open) = &state.open else {
            return Ok(());
        };
        let mut mark = OpenTurnMark::new(&open.conversation_id, open.turn);
        mark.copied.clone_from(&state.other_files.copied);
        let not_copied = state.other_files.not_copied.iter();
        mark.not_copied = not_copied
            .map(|(path, known)| (path.clone(), known.stood))
            .collect();
        mark.write(&self.dir)
    }

    /// Whether an undo of the open turn reaches the file.
    pub fn reaches(&self, relative: &str) -> bool {
        self.tracks(relative) || {
            let folded = folded_name(relative);
            let cell = self.state();
            let state = cell.lock();
            let mut copied = state.other_files.copied.keys();
            copied.any(|path| folded_name(path) == folded)
        }
    }

    /// A file that outgrew what may be copied, or a turn that copied all it may, is watched from here on. What
    /// was recorded of the file stays, and its question is asked by no later look.
    pub(super) fn stop_copying_past_the_bounds(&self, state: &mut VaultState) {
        let is_full = state.other_files.copied_bytes > self.bounds.of_a_turn;
        let volume = Volume::of(&self.root);
        let is_too_large = |path: &String| {
            let stamp = stamp_at(&self.root, path, &volume);
            stamp.is_some_and(|stamp| {
                u64::try_from(stamp.size).unwrap_or(u64::MAX) > self.bounds.of_a_file
            })
        };
        let past: Vec<String> = (state.other_files.copied.keys())
            .filter(|path| is_full || is_too_large(path))
            .cloned()
            .collect();
        for path in past {
            state.other_files.copied.remove(&path);
            state.open_questions.remove(&path);
            let known = state
                .scan
                .as_mut()
                .and_then(|scan| Arc::make_mut(scan).files.remove(&path));
            let stood = known.map(|version| MarkedStamp::from(version.stamp()));
            state
                .other_files
                .not_copied
                .insert(path, NotCopied::new(stood));
        }
    }
}
