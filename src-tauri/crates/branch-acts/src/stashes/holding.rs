//! What a worktree has beside its commits, held in Git under a name of Atlas's own while its folder is
//! gone. It is made and proved as a stash is, and stands on no list a person or another program clears.

use std::fs::rename;
use std::path::{Path, PathBuf};

use act_door::Turn;
use confined_files::is_same_folder;
use git_calls::repo::valid_hash;
use git_calls::runner::run_git;
use shown_changes::held_files::HeldFiles;

use super::file_bytes::{FileBytes, Stands};
use super::making::{make, staged_now};
use super::returning::{can_return, is_returned};
use super::set_aside::is_any;
use super::{Stash, require_possible};
use crate::branch_names::require_allowed;
use crate::git_answers::{commit_of, is_made, require_unlocked};
use crate::here::{Here, Uncommitted, names, require_nothing_unfinished};
use crate::refusal::{BranchRefusal, Halted};

/// Git keeps what a name below this points at, and shows none of them as a branch, tag or stash.
const NAMES: &str = "refs/atlas/tidied";

/// Why nothing is held. The folder is as it was.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotHeld {
    /// Git could not give these back as they are, or takes no notice of them.
    Files(Vec<String>),
    /// Another program writes these now.
    BeingWritten(Vec<String>),
    /// A merge, a rebase or another act is not finished, or files are left in conflict.
    Unfinished,
    /// No branch is checked out, or it has no commit.
    NoBranch,
    /// Other changes of an earlier press are held still, and these are not the same.
    HoldsOthers,
    /// The caller could not write down what is held, so the folder stays.
    NotNoted,
    Stopped,
}

impl From<Halted> for NotHeld {
    fn from(why: Halted) -> Self {
        match why {
            Halted::Refused(why) => match why {
                BranchRefusal::NotStashable { files, .. }
                | BranchRefusal::Filtered { files }
                | BranchRefusal::Converted { files }
                | BranchRefusal::Marked { files }
                | BranchRefusal::NotFetched { files } => Self::Files(files),
                BranchRefusal::BeingWritten { files } => Self::BeingWritten(files),
                BranchRefusal::Unfinished { .. }
                | BranchRefusal::Unsettled { .. }
                | BranchRefusal::FoundAside { .. } => Self::Unfinished,
                BranchRefusal::NoCommit => Self::NoBranch,
                _ => Self::Stopped,
            },
            Halted::Failed(_) => Self::Stopped,
        }
    }
}

impl From<String> for NotHeld {
    fn from(error: String) -> Self {
        Halted::from(error).into()
    }
}

/// What a worktree has beside its commits, read and not yet held.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Holdable {
    pub branch: String,
    pub head: String,
    /// Changed and new files by name, each once.
    pub files: Vec<String>,
}

impl Holdable {
    /// Of the worktree whose top is `top`, where all of it could be held. It changes nothing.
    pub fn read(top: &Path) -> Result<Self, NotHeld> {
        let here = Here::read(top)?;
        let (Some(branch), Some(head)) = (here.branch.clone(), here.head.clone()) else {
            return Err(NotHeld::NoBranch);
        };
        if is_any(top) {
            return Err(NotHeld::Unfinished);
        }
        require_nothing_unfinished(top)?;
        require_unlocked(top)?;
        let own = repositories_inside(top)?;
        if !own.is_empty() {
            return Err(NotHeld::Files(own));
        }
        require_possible(top, &here)?;
        let files = Uncommitted::read(top)?.into_names();
        Ok(Self {
            branch,
            head,
            files,
        })
    }
}

/// Folders below `top` that are a repository of their own: Git lists each as one new name and takes
/// nothing of it along.
fn repositories_inside(top: &Path) -> Result<Vec<String>, String> {
    let mut own = names(top, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    own.retain(|name| name.ends_with('/'));
    Ok(own)
}

/// It is in Git, by [`Self::name`], and proved to be what the folder holds.
#[derive(Debug)]
pub struct Held {
    /// `None` where the branch alone has everything.
    pub changes: Option<String>,
    pub name: String,
    points_at: String,
    of: Holdable,
    places: Vec<(Vec<u8>, Option<FileBytes>)>,
    staged: Vec<u8>,
}

impl Held {
    /// Holds what `seen` says of `top`, for `whose`: letters, digits and `-` alone.
    fn make(turn: &Turn, top: &Path, seen: &Holdable, whose: &str) -> Result<Self, NotHeld> {
        if Holdable::read(top)? != *seen || !is_one_name(whose) {
            return Err(NotHeld::Stopped);
        }
        let here = Here {
            branch: Some(seen.branch.clone()),
            head: Some(seen.head.clone()),
        };
        let (changes, places, staged) = if seen.files.is_empty() {
            (None, Vec::new(), staged_now(top)?)
        } else {
            let made = make(turn, top, &here, None)?;
            let places = made
                .places
                .into_iter()
                .map(|place| (place.name, place.mine));
            (Some(made.hash), places.collect(), made.staged)
        };
        let points_at = changes.clone().unwrap_or_else(|| seen.head.clone());
        // Named by its commit too, so nothing that is held already is ever written over.
        let name = format!("{NAMES}/{whose}/{points_at}");
        let names_it = ["update-ref", name.as_str(), points_at.as_str()];
        is_made(turn, top, &names_it);
        if commit_of(top, &name)?.as_ref() != Some(&points_at) {
            return Err(NotHeld::Stopped);
        }
        Ok(Self {
            changes,
            name,
            points_at,
            of: seen.clone(),
            places,
            staged,
        })
    }

    /// Whether `top` holds this and nothing else, asked right before its folder goes.
    fn is_all_of(&self, top: &Path) -> bool {
        let files = HeldFiles::of(top);
        let is_same = |(name, mine): &(Vec<u8>, Option<FileBytes>)| {
            let now = Stands::at(&files.path(name));
            match mine {
                Some(mine) => matches!(now, Ok(Stands::File(now)) if now == *mine),
                None => matches!(now, Ok(Stands::Nothing)),
            }
        };
        Holdable::read(top).as_ref() == Ok(&self.of)
            && staged_now(top).as_ref() == Ok(&self.staged)
            && self.places.iter().all(is_same)
    }

    /// Whether an earlier press held the very same under `commit`.
    fn is_same_as(&self, top: &Path, commit: &str) -> bool {
        let own = self.changes.as_deref();
        own.is_some_and(|own| holds_the_same(top, own, commit))
    }

    /// The commit that has all of it: the changes, or the newest of the branch.
    pub fn points_at(&self) -> &str {
        &self.points_at
    }

    /// Lets go of it again, where the folder stays.
    fn let_go(&self, turn: &Turn, top: &Path) {
        let_go(turn, top, &self.name, &self.points_at);
    }
}

fn is_one_name(whose: &str) -> bool {
    !whose.is_empty()
        && whose
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

/// How giving held changes back ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GivenBack {
    /// All of it is in the folder, staged as it was. Nothing is held any more.
    Whole,
    /// It is still held: other changes stand in its way, or Git stopped.
    StillHeld,
}

/// Puts the changes `commit` back into the folder `top`, and lets go of them once all are there.
pub fn give_back(turn: &Turn, top: &Path, name: &str, commit: &str) -> GivenBack {
    if !is_own_name(name, commit) || commit_of(top, name) != Ok(Some(commit.to_string())) {
        return GivenBack::StillHeld;
    }
    let stash = Stash::read(top, commit).ok().flatten();
    let returnable = stash.and_then(|stash| can_return(top.to_path_buf(), stash).ok());
    let is_there = match returnable {
        Some(returnable) => is_returned(turn, &returnable),
        // A press that was cut off before the folder went left them where they were.
        None => is_in(turn, top, commit),
    };
    if !is_there {
        return GivenBack::StillHeld;
    }
    let_go(turn, top, name, commit);
    GivenBack::Whole
}

/// Whether what `top` has beside its commits is what `commit` holds, to the byte.
fn is_in(turn: &Turn, top: &Path, commit: &str) -> bool {
    let Ok(here) = Here::read(top) else {
        return false;
    };
    make(turn, top, &here, None).is_ok_and(|made| holds_the_same(top, &made.hash, commit))
}

/// Whether two stashes hold the same files, staged alike, on the same commit.
fn holds_the_same(top: &Path, one: &str, other: &str) -> bool {
    let (Ok(Some(one)), Ok(Some(other))) = (Stash::read(top, one), Stash::read(top, other)) else {
        return false;
    };
    let tree = |commit: &str| tree_of(top, commit);
    let new = |stash: &Stash| stash.new.as_deref().map(tree);
    let files = |stash: &Stash| (tree(&stash.hash), tree(&stash.index));
    let (own, others) = (files(&one), files(&other));
    one.base == other.base
        && own.0.is_some()
        && own.1.is_some()
        && own == others
        && new(&one) == new(&other)
        && new(&one) != Some(None)
}

fn tree_of(top: &Path, commit: &str) -> Option<String> {
    let tree = format!("{commit}^{{tree}}");
    let found = run_git(top, &["rev-parse", "--verify", "--quiet", &tree]).ok()?;
    found.success.then(|| found.stdout.trim().to_string())
}

/// Only one of [`NAMES`] that points at `commit`, and only while it does.
pub fn let_go(turn: &Turn, top: &Path, name: &str, commit: &str) {
    if is_own_name(name, commit) {
        is_made(turn, top, &["update-ref", "-d", name, commit]);
    }
}

/// `name` may come from a file on the disk.
fn is_own_name(name: &str, commit: &str) -> bool {
    let whose = name
        .strip_prefix(NAMES)
        .and_then(|rest| rest.strip_prefix('/'))
        .and_then(|rest| rest.strip_suffix(commit))
        .and_then(|rest| rest.strip_suffix('/'));
    valid_hash(commit) && whose.is_some_and(is_one_name)
}

/// Makes `branch` again at `head` where it is gone by now, as after its work was merged and cleared.
/// Whether it stands.
fn branch_stands(turn: &Turn, top: &Path, branch: &str, head: &str) -> bool {
    let reference = format!("refs/heads/{branch}");
    let stands = || commit_of(top, &reference).ok().flatten().is_some();
    if stands() {
        return true;
    }
    if !valid_hash(head) || require_allowed(branch).is_err() {
        return false;
    }
    // Git refuses where another program made it meanwhile.
    is_made(turn, top, &["update-ref", &reference, head, ""]);
    stands()
}

/// The folder of a worktree that a person has cleared away.
pub struct ToClear<'a> {
    pub main: &'a Path,
    pub folder: &'a Path,
    pub seen: &'a Holdable,
    /// See [`Held::make`].
    pub whose: &'a str,
    /// The changes that a press which was cut off held already.
    pub earlier: Option<&'a str>,
}

/// Holds what is in the folder and in no commit, has `is_noted` write down where, and takes the folder
/// away once `may_go` was asked last. Unless it is gone nothing is held that was not before.
pub fn clear_away(
    turn: &Turn,
    what: &ToClear<'_>,
    is_noted: &dyn Fn(&Held) -> bool,
    may_go: &dyn Fn() -> bool,
) -> Result<Removed, NotHeld> {
    let held = Held::make(turn, what.folder, what.seen, what.whose)?;
    let is_earlier = |commit: &str| held.changes.as_deref() == Some(commit);
    let let_go = || {
        if !what.earlier.is_some_and(is_earlier) {
            held.let_go(turn, what.main);
        }
    };
    if let Some(earlier) = what.earlier
        && !held.is_same_as(what.folder, earlier)
    {
        let_go();
        return Err(NotHeld::HoldsOthers);
    }
    if !is_noted(&held) {
        let_go();
        return Err(NotHeld::NotNoted);
    }
    let removed = if may_go() {
        remove_folder(turn, what.main, what.folder, &held)
    } else {
        Removed::NotBegun
    };
    if removed == Removed::NotBegun {
        let_go();
    }
    Ok(removed)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Removed {
    Gone,
    /// The worktree is gone, and the disk would not let all its files go. They lie in this folder.
    Left(PathBuf),
    /// The folder is as it was.
    NotBegun,
}

/// Takes the folder of a worktree away, whose changes are held.
///
/// The folder takes another name first, so nobody ever finds half of one, and is compared once more under
/// that: who knows it by its name can write nothing into it from there on. Git asks no such question, as
/// `--force` lets it forget a worktree with changes. It never forgets one that is locked.
fn remove_folder(turn: &Turn, main: &Path, folder: &Path, held: &Held) -> Removed {
    let Some(moved) = moved_place(folder, &held.points_at) else {
        return Removed::NotBegun;
    };
    if is_same_folder(main, folder) || clear(&moved).is_err() || rename(folder, &moved).is_err() {
        return Removed::NotBegun;
    }
    if !held.is_all_of(&moved) || !is_forgotten(turn, main, folder) {
        // Where even this fails the files are whole in `moved`, and held.
        return match rename(&moved, folder) {
            Ok(()) => Removed::NotBegun,
            Err(_) => Removed::Left(moved),
        };
    }
    match clear(&moved) {
        Ok(()) => Removed::Gone,
        Err(_) => Removed::Left(moved),
    }
}

/// Has Git forget the worktree at `folder`, where nothing is. Whether it lists none there.
fn is_forgotten(turn: &Turn, main: &Path, folder: &Path) -> bool {
    if std::fs::symlink_metadata(folder).is_ok() {
        return false;
    }
    let path = folder.to_string_lossy();
    is_made(turn, main, &["worktree", "remove", "--force", &path]) == Some(true)
}

/// Readies the place of a folder that was cleared away for the worktree to stand there again: its branch,
/// also where that was deleted since, and nothing left of a press that was cut off.
pub fn make_room(turn: &Turn, main: &Path, folder: &Path, back: &ToMakeAgain<'_>) -> bool {
    if let Some(moved) = moved_place(folder, back.points_at) {
        let _ = clear(&moved);
    }
    // Git may list it still, and adds none where it does. Mostly it lists none, and says so.
    is_forgotten(turn, main, folder);
    branch_stands(turn, main, back.branch, back.head)
}

/// What is known of a worktree whose folder is gone.
pub struct ToMakeAgain<'a> {
    pub branch: &'a str,
    /// The newest commit it had.
    pub head: &'a str,
    /// [`Held::points_at`].
    pub points_at: &'a str,
}

/// A name of Atlas's own beside `folder`, hidden, and on the same disk.
fn moved_place(folder: &Path, points_at: &str) -> Option<PathBuf> {
    if !valid_hash(points_at) {
        return None;
    }
    let name = folder.file_name()?.to_string_lossy();
    let short = points_at.get(..12)?;
    Some(folder.with_file_name(format!(".{name}.tidied-{short}")))
}

/// Removes the folder `moved`, and follows no link.
fn clear(moved: &Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(moved) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        cleared => cleared,
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "holding_tests.rs"]
mod tests;
