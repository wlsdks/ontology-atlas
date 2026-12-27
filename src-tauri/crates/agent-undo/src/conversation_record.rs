//! What one conversation's turns changed, kept as the write groups an undo puts back whole.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};

use crate::content_store::content_hash;
use crate::cut_short_turn::CutShortTurn;
use crate::told_turn::WhyCannotTell;
use crate::vault_scan::{VaultScan, below_any};

const DOUBT_HEX: usize = 16;
/// Stands for the hash of a file whose text was never read. No text has it, so an undo, one of an earlier Atlas
/// too, finds that the file holds something else and leaves it.
pub(crate) const NOT_COPIED: &str = "not-copied";

/// One file of a write group: its hash before the group and after it, `None` where the file did
/// not exist.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GroupFile {
    pub(crate) path: String,
    pub(crate) before: Option<String>,
    pub(crate) after: Option<String>,
    /// The permission bits the file had before, put back with its bytes.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) before_mode: Option<u32>,
}

impl GroupFile {
    pub(crate) fn is_not_copied(&self) -> bool {
        [&self.before, &self.after].contains(&&Some(NOT_COPIED.to_owned()))
    }
}

/// The files one write changed together. A rename rewrites its referrers in the same write, so
/// putting back one file of a group puts back all of them, or none.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WriteGroup {
    pub(crate) id: String,
    pub(crate) turn: u32,
    pub(crate) closed_at_ms: i64,
    pub(crate) undone_at_ms: Option<i64>,
    /// When an undo began to put this group back, until it has finished: in between, each file holds
    /// either side of the group.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) undo_began_at_ms: Option<i64>,
    /// The agent was at work long enough that a save another program made meanwhile may be in here.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) may_hold_others: bool,
    /// Of a doubt alone. One that an earlier build recorded says nothing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) why: Option<WhyCannotTell>,
    pub(crate) files: Vec<GroupFile>,
}

/// Where a change stands in the record.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Place {
    Group(usize),
    CannotTell(usize),
}

impl WriteGroup {
    /// An undo of this group began and did not finish.
    pub(crate) fn is_half_undone(&self) -> bool {
        self.undo_began_at_ms.is_some() && self.undone_at_ms.is_none()
    }

    fn stands_in(&self, turn: u32) -> bool {
        self.turn == turn && self.undone_at_ms.is_none() && self.undo_began_at_ms.is_none()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConversationRecord {
    pub(crate) conversation_id: String,
    pub(crate) updated_at_ms: i64,
    /// The number of the latest turn that recorded a group.
    pub(crate) turns: u32,
    pub(crate) groups: Vec<WriteGroup>,
    /// The latest turn the app's end cut short with writes no group lists.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) cut_short: Option<CutShortTurn>,
    /// Each turn some scan of which could not list a folder whole, with those folders.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) not_seen: Vec<NotSeen>,
    /// Files that changed during a turn while no tool of it was writing.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) changed_by_others: Vec<ChangedByOthers>,
    /// What changed during a turn and may be the agent's or somebody else's, one file each. Its undo is asked
    /// for by name and never comes with that of the turn.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) cannot_tell: Vec<WriteGroup>,
    /// Keys this build does not know, written back as found.
    #[serde(flatten)]
    kept: serde_json::Map<String, serde_json::Value>,
}

/// Folders (below the vault's root, `/` separated) one of a turn's scans could not list whole.
/// For the rest of that turn nothing below them is recorded, so its undo leaves them as they are.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotSeen {
    pub turn: u32,
    pub folders: Vec<String>,
}

/// Files someone other than the agent changed during `turn`: in no group, so an undo leaves them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedByOthers {
    pub turn: u32,
    pub files: BTreeSet<String>,
}

impl ConversationRecord {
    pub(crate) fn new(conversation_id: &str) -> Self {
        Self {
            conversation_id: conversation_id.to_string(),
            updated_at_ms: 0,
            turns: 0,
            groups: Vec::new(),
            cut_short: None,
            not_seen: Vec::new(),
            changed_by_others: Vec::new(),
            cannot_tell: Vec::new(),
            kept: serde_json::Map::new(),
        }
    }

    /// The folders `turn`'s scans could not list whole so far.
    pub(crate) fn not_seen_in(&self, turn: u32) -> BTreeSet<String> {
        self.not_seen
            .iter()
            .filter(|not_seen| not_seen.turn == turn)
            .flat_map(|not_seen| not_seen.folders.iter().cloned())
            .collect()
    }

    /// Adds `folders` to what `turn` could not see; whether one was not named yet.
    pub(crate) fn note_not_seen(&mut self, turn: u32, folders: &BTreeSet<String>) -> bool {
        let known = self.not_seen_in(turn);
        if folders.is_subset(&known) {
            return false;
        }
        let all: Vec<String> = known.union(folders).cloned().collect();
        match self
            .not_seen
            .iter_mut()
            .find(|not_seen| not_seen.turn == turn)
        {
            Some(not_seen) => not_seen.folders = all,
            None => self.not_seen.push(NotSeen { turn, folders: all }),
        }
        true
    }

    pub(crate) fn note_changed_by_others(&mut self, turn: u32, files: BTreeSet<String>) {
        if files.is_empty() {
            return;
        }
        match self
            .changed_by_others
            .iter_mut()
            .find(|changed| changed.turn == turn)
        {
            Some(changed) => changed.files.extend(files),
            None => self.changed_by_others.push(ChangedByOthers { turn, files }),
        }
    }

    pub(crate) fn at(&self, place: Place) -> Option<&WriteGroup> {
        match place {
            Place::Group(index) => self.groups.get(index),
            Place::CannotTell(index) => self.cannot_tell.get(index),
        }
    }

    pub(crate) fn at_mut(&mut self, place: Place) -> Option<&mut WriteGroup> {
        match place {
            Place::Group(index) => self.groups.get_mut(index),
            Place::CannotTell(index) => self.cannot_tell.get_mut(index),
        }
    }

    pub(crate) fn place_of(&self, id: &str) -> Option<Place> {
        let is_it = |group: &WriteGroup| group.id == id;
        let group = self.groups.iter().position(is_it).map(Place::Group);
        group.or_else(|| {
            let doubt = self.cannot_tell.iter().position(is_it);
            doubt.map(Place::CannotTell)
        })
    }

    /// Whether `turn` has a change of the file already, whoever made it.
    pub(crate) fn touched_in(&self, turn: u32, path: &str) -> bool {
        self.groups
            .iter()
            .chain(&self.cannot_tell)
            .filter(|group| group.turn == turn && group.undone_at_ms.is_none())
            .any(|group| group.files.iter().any(|file| file.path == path))
    }

    /// As a look found it. The text it replaced was found by a look too, so it may be somebody's, and it is told by
    /// itself: joined to the change before it, that text would stand in no list.
    pub(crate) fn note_cannot_tell(
        &mut self,
        turn: u32,
        file: GroupFile,
        why: WhyCannotTell,
        now_ms: i64,
    ) {
        let takes_back = |known: &GroupFile| {
            known.path == file.path && known.before == file.after && known.after == file.before
        };
        let mut is_taken_back = false;
        // What a command changes back and forth is told once at most.
        self.cannot_tell.retain(|doubt| {
            let mut files = doubt.files.iter().filter(|_| doubt.stands_in(turn));
            let is_it_taken_back = files.clone().any(takes_back);
            is_taken_back |= is_it_taken_back;
            let is_told_already = files.any(|known| {
                known.path == file.path && known.before == file.before && known.after == file.after
            });
            !(is_it_taken_back || is_told_already)
        });
        // A file that came and went leaves nothing to decide on.
        let is_gone_again = is_taken_back && file.after.is_none();
        if !is_gone_again || why == WhyCannotTell::OverTheAgents {
            self.note_not_told_yet(turn, file, why, now_ms);
        }
    }

    /// As the person pressed undo on what stood before it, so what they see is one change back to that.
    pub(crate) fn note_in_the_way(
        &mut self,
        turn: u32,
        file: GroupFile,
        why: WhyCannotTell,
        now_ms: i64,
    ) {
        let goes_on = |standing: &WriteGroup| {
            standing.stands_in(turn)
                && (standing.files.iter())
                    .any(|known| known.path == file.path && known.after == file.before)
        };
        let earlier = self.cannot_tell.iter().rposition(goes_on);
        let earlier = earlier.map(|place| self.cannot_tell.remove(place));
        let earlier = earlier.map_or_default(|standing| standing.files);
        let path = file.path.clone();
        let one_change = joined(&earlier, vec![file]);
        if one_change.is_empty() {
            // The text of before is back, and what stood in between is gone, whoever wrote it.
            self.note_changed_by_others(turn, BTreeSet::from([path]));
        }
        for file in one_change {
            self.note_not_told_yet(turn, file, why, now_ms);
        }
    }

    /// A doubt by itself, which [`Self::withdraw_doubt`] takes out again by [`id_of_a_doubt`].
    pub(crate) fn note_not_told_yet(
        &mut self,
        turn: u32,
        file: GroupFile,
        why: WhyCannotTell,
        now_ms: i64,
    ) {
        self.cannot_tell.push(WriteGroup {
            id: id_of_a_doubt(turn, &file),
            turn,
            closed_at_ms: now_ms,
            undone_at_ms: None,
            undo_began_at_ms: None,
            may_hold_others: false,
            why: Some(why),
            files: vec![file],
        });
    }

    pub(crate) fn withdraw_doubt(&mut self, id: &str) {
        let last = self.cannot_tell.iter().rposition(|doubt| doubt.id == id);
        if let Some(place) = last {
            self.cannot_tell.remove(place);
        }
    }

    /// Adds `files` as a new group of `turn`, or, with `join_latest`, into the turn's latest group
    /// still standing: a write that began while the last group was being scanned may have landed
    /// partly in it.
    pub(crate) fn record(
        &mut self,
        turn: u32,
        files: Vec<GroupFile>,
        join_latest: bool,
        may_hold_others: bool,
        now_ms: i64,
    ) {
        if files.is_empty() {
            return;
        }
        let latest = self
            .groups
            .last_mut()
            .filter(|group| join_latest && group.turn == turn && group.undone_at_ms.is_none());
        if let Some(group) = latest {
            group.files = joined(&group.files, files);
            group.closed_at_ms = now_ms;
            group.may_hold_others |= may_hold_others;
            return;
        }
        self.groups.push(WriteGroup {
            id: format!("{turn}-{}", self.groups.len() + 1),
            turn,
            closed_at_ms: now_ms,
            undone_at_ms: None,
            undo_began_at_ms: None,
            may_hold_others,
            why: None,
            files,
        });
    }

    /// Drops what every other turn recorded. Answers whether anything is left.
    pub(crate) fn keep_only(&mut self, turn: u32) -> bool {
        self.groups.retain(|group| group.turn == turn);
        self.not_seen.retain(|not_seen| not_seen.turn == turn);
        self.changed_by_others
            .retain(|changed| changed.turn == turn);
        self.cannot_tell.retain(|doubt| doubt.turn == turn);
        self.cut_short = None;
        !(self.groups.is_empty() && self.not_seen.is_empty() && self.cannot_tell.is_empty())
    }

    /// Every hash a group still refers to, so the store keeps its copy.
    pub(crate) fn hashes(&self) -> impl Iterator<Item = &str> {
        self.groups
            .iter()
            .chain(&self.cannot_tell)
            .flat_map(|group| group.files.iter())
            .flat_map(|file| [file.before.as_deref(), file.after.as_deref()])
            .flatten()
    }
}

/// It names the two texts, so a press that saw others finds nothing.
pub(crate) fn id_of_a_doubt(turn: u32, file: &GroupFile) -> String {
    let side = |hash: &Option<String>| hash.clone().unwrap_or_default();
    let (before, after) = (side(&file.before), side(&file.after));
    let named = format!("{}\n{before}\n{after}", file.path);
    let mut hash = content_hash(named.as_bytes());
    hash.truncate(DOUBT_HEX);
    format!("{turn}-cannot-tell-{hash}")
}

/// The files whose hash differs between two scans, in path order, leaving out every file below a
/// folder in `unseen`: one of the scans knows nothing of what is there.
pub(crate) fn changed_files(
    before: &VaultScan,
    after: &VaultScan,
    unseen: &BTreeSet<String>,
) -> Vec<GroupFile> {
    let mut changed = changes_between(before, after);
    changed.retain(|file| !below_any(&file.path, unseen));
    changed
}

fn changes_between(before: &VaultScan, after: &VaultScan) -> Vec<GroupFile> {
    let mut changed = Vec::new();
    for (path, version) in &before.files {
        let now = after.files.get(path).map(|version| version.hash.as_str());
        if now != Some(version.hash.as_str()) {
            changed.push(GroupFile {
                path: path.clone(),
                before: Some(version.hash.clone()),
                after: now.map(str::to_string),
                before_mode: version.mode,
            });
        }
    }
    for (path, version) in &after.files {
        if !before.files.contains_key(path) {
            changed.push(GroupFile {
                path: path.clone(),
                before: None,
                after: Some(version.hash.clone()),
                before_mode: None,
            });
        }
    }
    changed.sort_by(|left, right| left.path.cmp(&right.path));
    changed
}

/// One group from two in a row: each file keeps its first `before` and its last `after`, and a
/// file the two put back where it began is no change at all. Where someone else changed the file
/// between the two, it goes back to what they left.
pub(crate) fn joined(earlier: &[GroupFile], later: Vec<GroupFile>) -> Vec<GroupFile> {
    let mut by_path: BTreeMap<String, GroupFile> = earlier
        .iter()
        .map(|file| (file.path.clone(), file.clone()))
        .collect();
    for file in later {
        match by_path.get_mut(&file.path) {
            Some(known) => {
                if known.after != file.before {
                    known.before = file.before;
                    known.before_mode = file.before_mode;
                }
                known.after = file.after;
            }
            None => {
                by_path.insert(file.path.clone(), file);
            }
        }
    }
    by_path
        .into_values()
        .filter(|file| file.before != file.after)
        .collect()
}
