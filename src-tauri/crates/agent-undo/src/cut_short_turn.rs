//! A turn the app's end cut short. While a turn is open the store holds a mark of it on the disk; a
//! launch that finds one knows the turn never ended, so what it wrote after its last listed write is
//! in no group. Nobody can tell that from what a person or another program wrote while the app was
//! closed, so it is never recorded as the agent's: the files are named and nothing more.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Operation, perform};
use confined_files::{StoredRecord, read_stored, replace_stored, set_aside};
use serde::{Deserialize, Serialize};
use vault_index::{Stamp, Volume};

use crate::conversation_record::{ConversationRecord, GroupFile};
use crate::undo_error::UndoError;
use crate::vault_scan::VaultScan;
use crate::vault_scan::{is_nothing_there, stamp_at};

const MARK_FILE: &str = "open-turn.json";
/// The mark's format; one that names none is of it.
const MARK_FORMAT: u32 = 1;

/// What a conversation's record keeps of a turn cut short, and the app is told.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CutShortTurn {
    /// The files that changed between the turn's last listed write and the next launch's first look,
    /// whoever changed them; empty when the folder could not be read then.
    pub changed: BTreeSet<String>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenTurnMark {
    #[serde(default)]
    format: u32,
    pub(crate) conversation_id: String,
    pub(crate) turn: u32,
    /// Files that no scan looks for, as they stood when the turn came to write them first.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(crate) copied: BTreeMap<String, Option<MarkedStamp>>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub(crate) not_copied: BTreeMap<String, Option<MarkedStamp>>,
}

/// Size, modified time and change time.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct MarkedStamp(i64, i64, i64);

impl From<Stamp> for MarkedStamp {
    fn from(stamp: Stamp) -> Self {
        Self(stamp.size, stamp.mtime_ns, stamp.ctime_ns)
    }
}

impl MarkedStamp {
    /// Something stands there that is no file, or that nobody may look at.
    const NO_FILE: Self = Self(-1, 0, 0);

    /// `None` where nothing is.
    pub(crate) fn at(root: &Path, relative: &str, volume: &Volume) -> Option<Self> {
        let stamp = stamp_at(root, relative, volume).map(Self::from);
        stamp.or_else(|| (!is_nothing_there(root, relative)).then_some(Self::NO_FILE))
    }
}

fn mark_path(store: &Path) -> PathBuf {
    store.join(MARK_FILE)
}

impl OpenTurnMark {
    pub(crate) fn new(conversation_id: &str, turn: u32) -> Self {
        Self {
            format: MARK_FORMAT,
            conversation_id: conversation_id.to_string(),
            turn,
            copied: BTreeMap::new(),
            not_copied: BTreeMap::new(),
        }
    }

    /// What a scan with nothing to compare them to found of the files that no scan looks for, by their stamps.
    pub(crate) fn without_unmoved(
        &self,
        changed: Vec<GroupFile>,
        now_at: impl Fn(&str) -> Option<MarkedStamp>,
    ) -> Vec<GroupFile> {
        let has_moved = |path: &str, stood: &Option<MarkedStamp>| now_at(path) != *stood;
        let mut changed = changed;
        changed.retain(|file| !self.copied.contains_key(&file.path));
        let others = self.copied.iter().chain(&self.not_copied);
        let moved = others.filter(|(path, stood)| has_moved(path, stood));
        changed.extend(moved.map(|(path, _)| GroupFile {
            path: path.clone(),
            before: None,
            after: None,
            before_mode: None,
        }));
        changed
    }

    /// The mark an earlier launch left, or this one's.
    pub(crate) fn read(store: &Path) -> io::Result<StoredRecord<Self>> {
        read_stored(&mark_path(store), "format", MARK_FORMAT, |bytes| {
            serde_json::from_slice(bytes)
        })
    }

    pub(crate) fn write(self, store: &Path) -> Result<(), UndoError> {
        let bytes = serde_json::to_vec(&self)?;
        let mut mark = Self::read(store)?.with(self)?;
        let _best_effort = replace_stored(&mark_path(store), &mut mark, &bytes)?;
        Ok(())
    }

    /// Removes this build's mark; a newer Atlas's stays.
    pub(crate) fn remove(store: &Path) -> io::Result<()> {
        let path = mark_path(store);
        match Self::read(store)? {
            StoredRecord::Absent | StoredRecord::Newer => Ok(()),
            StoredRecord::Own(_) => perform(Operation::Remove, &path, || fs::remove_file(&path)),
            StoredRecord::Damaged(_) => set_aside(&path).map(drop),
        }
    }
}

/// The files of `turn` no group of `record` lists as they are now: `changed` is what moved since the
/// turn's start and `now` the folder as it is.
pub(crate) fn unlisted_files(
    record: Option<&ConversationRecord>,
    turn: u32,
    changed: &[GroupFile],
    now: &VaultScan,
) -> BTreeSet<String> {
    let listed: BTreeMap<&String, Option<&String>> = record
        .into_iter()
        .flat_map(|record| record.groups.iter().chain(&record.cannot_tell))
        .filter(|group| group.turn == turn)
        .flat_map(|group| &group.files)
        .filter(|file| !file.is_not_copied())
        .map(|file| (&file.path, file.after.as_ref()))
        .collect();
    let never_listed = changed
        .iter()
        .map(|file| &file.path)
        .filter(|path| !listed.contains_key(path));
    let changed_again = listed
        .iter()
        .filter(|(path, after)| now.files.get(**path).map(|version| &version.hash) != **after)
        .map(|(path, _)| *path);
    never_listed.chain(changed_again).cloned().collect()
}
