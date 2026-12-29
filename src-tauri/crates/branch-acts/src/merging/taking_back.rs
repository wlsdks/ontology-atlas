//! What a merge that was ended on the way has left, and the way back from it.
//!
//! Git writes the files and the index before the first hook runs, and notes that a merge is open only
//! after it. A merge that is ended in between leaves an index full of files nobody staged. Those go back
//! only where the index holds that merge and nothing else. The index is Git's own lock's from the
//! comparison to the end, so what an agent stages meanwhile is refused to it and never deleted. An index
//! with anything else in it stays as it is, and the merge is noted as open: to end that is the person's.

use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::Write as _;
use std::path::Path;
use std::time::{Duration, SystemTime};

use act_door::Turn;
use git_calls::index_lock::IndexLock;
use git_calls::runner::{file_names, run_git, run_git_on_index};
use git_review::arriving::{ArrivesBy, Arriving};
use git_review::brought::Brought;
use shown_changes::held_files::readable;

use super::looking::Plan;
use crate::here::{Here, Uncommitted, names};
use crate::stashes::putting_aside::between_steps;

/// Another Git that holds the index is waited for this long.
const LOCK_WAIT: Duration = Duration::from_secs(1);

/// What a merge can change, as it was before the press.
pub(super) struct AsBefore {
    pub(super) uncommitted: Uncommitted,
    index: BTreeSet<Vec<u8>>,
    stamps: BTreeMap<String, Option<Stamp>>,
}

type Stamp = (u64, SystemTime);

impl AsBefore {
    pub(super) fn read(top: &Path) -> Result<Self, String> {
        let uncommitted = Uncommitted::read(top)?;
        let all = uncommitted.names().into_iter();
        Ok(Self {
            stamps: all.map(|name| (name.clone(), stamp(top, &name))).collect(),
            index: rows(top)?,
            uncommitted,
        })
    }

    /// The files that are no more as they were, on disk or in the index. Ignored ones are not looked at.
    /// `are_edits_back`: the edits of tracked files are proved to be, by their texts.
    pub(super) fn differing(
        &self,
        top: &Path,
        are_edits_back: bool,
    ) -> Result<BTreeSet<String>, String> {
        let now = Self::read(top)?;
        let rows = self.index.symmetric_difference(&now.index);
        let mut found: BTreeSet<String> = rows.map(|row| name_in(row)).collect();
        found.extend(self.uncommitted.not_alike(&now.uncommitted));
        let is_new = |name: &String| self.uncommitted.new.contains(name);
        let stamped = self.stamps.iter().filter(|(name, before)| {
            (!are_edits_back || is_new(name)) && now.stamps.get(*name) != Some(*before)
        });
        found.extend(stamped.map(|(name, _)| name.clone()));
        Ok(found)
    }
}

fn stamp(top: &Path, name: &str) -> Option<Stamp> {
    let stands = fs::symlink_metadata(top.join(name)).ok()?;
    Some((stands.len(), stands.modified().ok()?))
}

/// Every entry of the index: its mark, mode, text and stage, a tab, and the name.
fn rows(top: &Path) -> Result<BTreeSet<Vec<u8>>, String> {
    let list = ["ls-files", "--stage", "-v", "-z", "--full-name"];
    Ok(file_names(top, &list)?.into_iter().collect())
}

fn name_in(row: &[u8]) -> String {
    readable(
        row.splitn(2, |byte| *byte == b'\t')
            .nth(1)
            .unwrap_or_default(),
    )
}

/// `<mode> <id>` by name. No id where the file is not there.
type Entries = BTreeMap<Vec<u8>, Vec<u8>>;

/// What of `differing` Git left, and what else is not as before.
pub(super) fn parted(
    plan: &Plan,
    differing: &BTreeSet<String>,
) -> Result<(Vec<String>, Vec<String>), String> {
    if differing.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }
    let left = brought_by(plan)?.left(&plan.top, |name| differing.contains(name))?;
    let changed = differing.difference(&left).cloned().collect();
    Ok((left.into_iter().collect(), changed))
}

fn brought_by(plan: &Plan) -> Result<Brought, String> {
    let head = plan.here.head.as_deref().unwrap_or("HEAD");
    Brought::of(&plan.top, head, &plan.tree)
}

/// What the index holds once Git ended without a merge.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum InIndex {
    /// The merge never got that far, or Git took it back itself.
    NoMerge,
    /// It was there and is taken back, with its files.
    TakenBack,
    /// It is there. It has something else in it as well, or could not be taken back.
    Merge,
}

pub(super) fn take_back(turn: &Turn, plan: &Plan) -> Result<InIndex, String> {
    let brought = brought_by(plan)?;
    if !is_there(plan, &brought)? {
        return Ok(InIndex::NoMerge);
    }
    match take_back_alone(turn, plan) {
        Ok(true) => return Ok(InIndex::TakenBack),
        Ok(false) => {}
        Err(error) => log::warn!("a merge that was ended stays in the index: {error}"),
    }
    let is_there = is_there(plan, &brought)?;
    Ok(if is_there {
        InIndex::Merge
    } else {
        InIndex::NoMerge
    })
}

/// Whether nothing of what the merge writes is in the index as the last commit has it. Git writes its
/// index at once; whoever stages one of these files later has another text of it, not the committed one.
/// A merge program may make the committed text of the files it decides.
fn is_there(plan: &Plan, brought: &Brought) -> Result<bool, String> {
    let head = plan.here.head.as_deref().unwrap_or("HEAD");
    let staged = names(
        &plan.top,
        &[
            "diff",
            "--cached",
            "--name-only",
            "-z",
            "--no-renames",
            head,
            "--",
        ],
    )?;
    let staged: BTreeSet<String> = staged.into_iter().collect();
    let all = brought.names();
    let mut foreseen = all.iter().filter(|name| !plan.may_stop_at.contains(name));
    Ok(!staged.is_disjoint(&all) && foreseen.all(|name| staged.contains(name)))
}

/// Takes the merge out of the index and the folder, where the index has nothing else. The answer is
/// whether it did. Git leaves the lot where one of the files has another text on disk.
fn take_back_alone(turn: &Turn, plan: &Plan) -> Result<bool, String> {
    let top = plan.top.as_path();
    let place = run_git(top, &["rev-parse", "--git-path", "index"])?;
    let index = top.join(place.stdout.trim_end_matches(['\r', '\n']));
    let lock = IndexLock::with_copy(&index, LOCK_WAIT).map_err(|error| error.to_string())?;
    // Whoever commits or goes to another branch needs that lock, so from here on this stands.
    let is_as_seen = Here::read(top)? == plan.here && git_calls::repo::unfinished(top)?.is_none();
    if !is_as_seen || entries_of(&lock, top)? != tree_of(top, &plan.tree)? {
        return Ok(false);
    }
    // Git would write over an ignored file where one of the last commit comes back, and says nothing.
    let head = plan.here.head.as_deref().unwrap_or("HEAD");
    let back = Arriving::between(top, &plan.tree, head, ArrivesBy::Merge)?;
    if !back.standing(top)?.is_empty() {
        return Ok(false);
    }
    if !between_steps(top) {
        return Ok(false);
    }
    // Git makes the new index in the place of the locked copy, and checks each file it takes away.
    let args = [
        "-c",
        "submodule.recurse=false",
        "reset",
        "--quiet",
        "--merge",
        "HEAD",
    ];
    let run = lock.change(turn, top, &args)?;
    between_steps(top);
    if !run.success() {
        return Ok(false);
    }
    lock.becomes_index().map_err(|error| error.to_string())?;
    Ok(true)
}

fn entries_of(lock: &IndexLock, top: &Path) -> Result<Entries, String> {
    let list = ["ls-files", "--stage", "-z", "--full-name"];
    let out = run_git_on_index(top, &list, &lock.file(), b"")?;
    if !out.success() {
        return Err(readable(&out.stderr));
    }
    let rows = out
        .stdout
        .split(|byte| *byte == 0)
        .filter(|row| !row.is_empty());
    let mut entries = Entries::new();
    for row in rows {
        // `<mode> <id> <stage>`, a tab, and the name. A file in conflict has other stages than 0.
        let mut parts = row.splitn(2, |byte| *byte == b'\t');
        let entry = parts.next().unwrap_or_default();
        let entry = entry.strip_suffix(b" 0").unwrap_or(entry);
        entries.insert(parts.next().unwrap_or_default().to_vec(), entry.to_vec());
    }
    Ok(entries)
}

fn tree_of(top: &Path, tree: &str) -> Result<Entries, String> {
    // `<mode> <kind> <id>`, a tab, and the name.
    let list = ["ls-tree", "-r", "-z", "--full-tree", tree];
    let rows = file_names(top, &list)?;
    let entries = rows.iter().filter_map(|row| {
        let mut parts = row.splitn(2, |byte| *byte == b'\t');
        let entry: Vec<&[u8]> = parts.next()?.split(|byte| *byte == b' ').collect();
        let [mode, _, id] = entry[..] else {
            return None;
        };
        Some((parts.next()?.to_vec(), [mode, b" ", id].concat()))
    });
    Ok(entries.collect())
}

/// Notes the merge that is in the index as an open one, in the three files in which Git does: a commit
/// then has both sides, and the merge can be aborted. The last one makes it open.
pub(super) fn note_open(plan: &Plan, message: &str) -> Result<(), String> {
    let top = plan.top.as_path();
    if Here::read(top)? != plan.here || git_calls::repo::unfinished(top)?.is_some() {
        return Err("something else is under way".into());
    }
    let commit = format!("{}\n", plan.commit);
    for (name, text) in [
        ("MERGE_MSG", message),
        ("MERGE_MODE", "no-ff"),
        ("MERGE_HEAD", &commit),
    ] {
        let place = run_git(top, &["rev-parse", "--git-path", name])?;
        let place = top.join(place.stdout.trim_end_matches(['\r', '\n']));
        // Another program's merge that began meanwhile has that last one, and keeps it.
        let is_last = name == "MERGE_HEAD";
        let opened = File::options()
            .write(true)
            .create(true)
            .truncate(!is_last)
            .create_new(is_last)
            .open(place);
        let written = opened.and_then(|mut file| file.write_all(text.as_bytes()));
        written.map_err(|error| format!("{name}: {error}"))?;
    }
    Ok(())
}
