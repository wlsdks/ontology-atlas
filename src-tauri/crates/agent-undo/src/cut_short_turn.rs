//! A turn the app's end cut short. While a turn is open the store holds a mark of it on the disk; a
//! launch that finds one knows the turn never ended, so what it wrote after its last listed write is
//! in no group. Nobody can tell that from what a person or another program wrote while the app was
//! closed, so it is never recorded as the agent's: the files are named and nothing more.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use confined_files::fault_points::{Operation, perform};
use confined_files::written_by_newer_atlas;
use serde::{Deserialize, Serialize};

use crate::conversation_record::{ConversationRecord, GroupFile};
use crate::durable_write::write_durably;
use crate::vault_scan::VaultScan;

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
}

/// The mark an earlier launch left.
pub(crate) enum LeftMark {
    /// None, or one that cannot be read, which names no conversation to tell.
    Absent,
    Own(OpenTurnMark),
    Newer,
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
        }
    }

    pub(crate) fn write(&self, store: &Path) -> io::Result<()> {
        write_durably(&mark_path(store), &serde_json::to_vec(self)?)
    }

    pub(crate) fn left_in(store: &Path) -> LeftMark {
        let Ok(text) = fs::read_to_string(mark_path(store)) else {
            return LeftMark::Absent;
        };
        if written_by_newer_atlas(&text, "format", MARK_FORMAT) {
            return LeftMark::Newer;
        }
        serde_json::from_str(&text).map_or(LeftMark::Absent, LeftMark::Own)
    }

    /// Removes this build's mark; a newer Atlas's stays.
    pub(crate) fn remove(store: &Path) -> io::Result<()> {
        if matches!(Self::left_in(store), LeftMark::Newer) {
            return Ok(());
        }
        let path = mark_path(store);
        perform(Operation::Remove, &path, || match fs::remove_file(&path) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        })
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
        .flat_map(|record| &record.groups)
        .filter(|group| group.turn == turn)
        .flat_map(|group| &group.files)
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
