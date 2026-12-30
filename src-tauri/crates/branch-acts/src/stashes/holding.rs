//! What a worktree has beside its commits, held in Git under a name of Atlas's own while its folder is
//! gone. It is made and proved as a stash is, and stands on no list a person or another program clears.

use std::collections::BTreeSet;
use std::fs::rename;
use std::path::{Path, PathBuf};

use act_door::Turn;
use confined_files::is_same_folder;
use git_calls::hidden_edits::edits_hidden_from_status;
use git_calls::repo::valid_hash;
use shown_changes::held_files::{HeldFiles, alike};

use super::file_bytes::{FileBytes, Stands};
use super::held_there::{MadeWay, has_all_of};
use super::making::{FLUSHED, make, staged_now};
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
    /// Files Git ignores, as the caller found them, held with the rest.
    pub ignored: Vec<String>,
}

impl Holdable {
    /// Of the worktree whose top is `top`, where all of it could be held, with no word of what Git
    /// ignores there. It changes nothing.
    pub fn read(top: &Path) -> Result<Self, NotHeld> {
        let seen = Self::read_on_any_head(top)?;
        if seen.branch.is_empty() {
            return Err(NotHeld::NoBranch);
        }
        Ok(seen)
    }

    /// The same, with no name for its branch where none is checked out.
    fn read_on_any_head(top: &Path) -> Result<Self, NotHeld> {
        let here = Here::read(top)?;
        let Some(head) = here.head.clone() else {
            return Err(NotHeld::NoBranch);
        };
        let branch = here.branch.clone().unwrap_or_default();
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
        // Marked with `--skip-worktree`, a file never shows as changed, and no stash takes it.
        let hidden = edits_hidden_from_status(top, &[], top)?;
        if !hidden.is_empty() {
            return Err(NotHeld::Files(hidden));
        }
        let files = Uncommitted::read(top)?.into_names();
        Ok(Self {
            branch,
            head,
            files,
            ignored: Vec::new(),
        })
    }

    /// Whether `top` has the same files by name, those Git ignores left out.
    fn is_read_again(&self, top: &Path) -> bool {
        Self::read_on_any_head(top).is_ok_and(|now| {
            (&now.branch, &now.head, &now.files) == (&self.branch, &self.head, &self.files)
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
    /// Holds `ignored`, files that Git ignores in `top`, where nothing else there is uncommitted, on a
    /// branch or none. `whose` as in [`Self::make`].
    pub fn of_ignored(
        turn: &Turn,
        top: &Path,
        ignored: &[String],
        whose: &str,
    ) -> Result<Self, NotHeld> {
        let mut seen = Holdable::read_on_any_head(top)?;
        if !seen.files.is_empty() {
            return Err(NotHeld::Files(seen.files));
        }
        seen.ignored = ignored.to_vec();
        Self::make(turn, top, &seen, whose)
    }

    /// Holds what `seen` says of `top`, for `whose`: letters, digits and `-` alone.
    fn make(turn: &Turn, top: &Path, seen: &Holdable, whose: &str) -> Result<Self, NotHeld> {
        if !seen.is_read_again(top) || !is_one_name(whose) {
            return Err(NotHeld::Stopped);
        }
        let here = Here {
            branch: Some(seen.branch.clone()).filter(|name| !name.is_empty()),
            head: Some(seen.head.clone()),
        };
        let (changes, places, staged) = if seen.files.is_empty() && seen.ignored.is_empty() {
            (None, Vec::new(), staged_now(top)?)
        } else {
            let made = make(turn, top, &here, None, &seen.ignored)?;
            let places = made.places.into_iter();
            let places: Vec<_> = places.map(|place| (place.name, place.mine)).collect();
            if !has_every_name(&places, &seen.ignored) {
                return Err(NotHeld::Stopped);
            }
            (Some(made.hash), places, made.staged)
        };
        let points_at = changes.clone().unwrap_or_else(|| seen.head.clone());
        // Named by its commit too, so nothing that is held already is ever written over.
        let name = format!("{NAMES}/{whose}/{points_at}");
        let names_it = ["update-ref", name.as_str(), points_at.as_str()];
        is_made(turn, top, &[&FLUSHED[..], &names_it].concat());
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
    pub fn is_all_of(&self, top: &Path) -> bool {
        let files = HeldFiles::of(top);
        let is_same = |(name, mine): &(Vec<u8>, Option<FileBytes>)| {
            let now = Stands::at(&files.path(name));
            match mine {
                Some(mine) => matches!(now, Ok(Stands::File(now)) if now == *mine),
                None => matches!(now, Ok(Stands::Nothing)),
            }
        };
        self.of.is_read_again(top)
            && staged_now(top).as_ref() == Ok(&self.staged)
            && self.places.iter().all(is_same)
    }

    /// The commit that has all of it: the changes, or the newest of the branch.
    pub fn points_at(&self) -> &str {
        &self.points_at
    }

    /// Lets go of it again, where the folder stays.
    pub fn let_go(&self, turn: &Turn, top: &Path) {
        let_go(turn, top, &self.name, &self.points_at);
    }
}

/// Git may spell a name apart that the disk has composed, or the other way round: a
/// syllable of Hangul is one letter there and three here.
fn has_every_name(places: &[(Vec<u8>, Option<FileBytes>)], ignored: &[String]) -> bool {
    let held: BTreeSet<_> = places.iter().map(|(name, _)| name.as_slice()).collect();
    let asked: BTreeSet<_> = ignored.iter().map(String::as_bytes).collect();
    let others: BTreeSet<_> = held.difference(&asked).map(|name| alike(name)).collect();
    let mut found = BTreeSet::new();
    asked.difference(&held).all(|name| {
        let name = alike(name);
        // Two names that are one by this rule need two files.
        others.contains(&name) && found.insert(name)
    })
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
    /// All of it is in the folder, or in its commits.
    Whole,
    /// It is still held: other changes stand in its way, or Git stopped.
    StillHeld,
}

/// The folder that held changes come back into.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Into {
    /// It stood there, and what is in it is somebody's.
    Standing,
    /// This press made it: what stands in the way is the work of the repository's own hook.
    New,
    /// An earlier press made it and was cut off. A person may have worked in it since.
    HalfMade,
}

/// Puts the changes `commit` back into the folder `top`. They are held still: once the caller has written
/// down that all are there it lets go of them.
pub fn give_back(turn: &Turn, top: &Path, name: &str, commit: &str, into: Into) -> GivenBack {
    if !is_own_name(name, commit) {
        return GivenBack::StillHeld;
    }
    // A press that was cut off may have let go of the name already. Git has the commit for weeks still.
    let Ok(Some(stash)) = Stash::read(top, commit) else {
        return GivenBack::StillHeld;
    };
    // A press that was cut off may have given all of it back already, and nothing is moved for that.
    if has_all_of(top, &stash) {
        return GivenBack::Whole;
    }
    let Ok(way) = MadeWay::make(top, &stash, into) else {
        return GivenBack::StillHeld;
    };
    let returnable = can_return(top.to_path_buf(), stash);
    if returnable.is_ok_and(|returnable| is_returned(turn, &returnable)) {
        way.settle();
        GivenBack::Whole
    } else {
        way.undo();
        GivenBack::StillHeld
    }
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
    /// The changes that an earlier press holds still.
    pub earlier: Option<&'a str>,
}

/// Holds what is in the folder and in no commit, has `is_noted` write down where, and takes the folder
/// away once `may_go` was asked of it, by the name it has right before it goes. Where it does not go,
/// `is_noted` is told `None`: all is as it was before.
pub fn clear_away(
    turn: &Turn,
    what: &ToClear<'_>,
    is_noted: &dyn Fn(Option<&Held>) -> bool,
    may_go: &dyn Fn(&Path) -> bool,
) -> Result<Removed, NotHeld> {
    let held = Held::make(turn, what.folder, what.seen, what.whose)?;
    let is_another = what.earlier.is_some() && what.earlier != held.changes.as_deref();
    let let_go = || {
        if what.earlier.is_none() || is_another {
            held.let_go(turn, what.main);
        }
    };
    if let Some(earlier) = what.earlier
        && is_another
        && !matches!(Stash::read(what.folder, earlier), Ok(Some(earlier)) if has_all_of(what.folder, &earlier))
    {
        let_go();
        return Err(NotHeld::HoldsOthers);
    }
    if !is_noted(Some(&held)) {
        let_go();
        return Err(NotHeld::NotNoted);
    }
    let removed = remove_folder(turn, what.main, what.folder, &held, may_go);
    if removed == Removed::NotBegun {
        // As long as a line names it, it is held.
        if is_noted(None) {
            let_go();
        }
    } else if let Some(earlier) = what.earlier.filter(|_| is_another) {
        let name = format!("{NAMES}/{}/{earlier}", what.whose);
        self::let_go(turn, what.main, &name, earlier);
    }
    Ok(removed)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Removed {
    Gone,
    /// The folder is not at its place any more, and files of it lie in this one still.
    Left(PathBuf),
    /// The folder is as it was.
    NotBegun,
}

/// Takes the folder of a worktree away, whose changes are held.
///
/// The folder takes another name first, so nobody ever finds half of one, and is compared once more under
/// that: who knows it by its name can write nothing into it from there on. Only what was compared, and
/// what Git has forgotten, takes the second name, and only a folder of the second name is ever deleted.
/// Git asks no question of its own, as `--force` lets it forget a worktree with changes. It never forgets
/// one that is locked.
fn remove_folder(
    turn: &Turn,
    main: &Path,
    folder: &Path,
    held: &Held,
    may_go: &dyn Fn(&Path) -> bool,
) -> Removed {
    let Some(Aside { moved, going }) = Aside::of(folder, &held.points_at) else {
        return Removed::NotBegun;
    };
    if is_same_folder(main, folder)
        || stands(&moved)
        || clear(&going).is_err()
        || rename(folder, &moved).is_err()
    {
        return Removed::NotBegun;
    }
    let is_compared = held.is_all_of(&moved) && may_go(&moved);
    let forgotten = if is_compared {
        forget(turn, main, folder, record_of(&moved).as_deref())
    } else {
        Some(false)
    };
    match forgotten {
        Some(true) => {}
        Some(false) if rename(&moved, folder).is_ok() => return Removed::NotBegun,
        // It is whole in `moved`, and `make_room` gives it its name back.
        Some(false) | None => return Removed::Left(moved),
    }
    if rename(&moved, &going).is_err() {
        return Removed::Left(moved);
    }
    match clear(&going) {
        Ok(()) => Removed::Gone,
        Err(_) => Removed::Left(going),
    }
}

/// Has Git forget the worktree at `folder`, where nothing is, whose `record` Git keeps. Whether it did;
/// `None` where nobody can tell.
fn forget(turn: &Turn, main: &Path, folder: &Path, record: Option<&Path>) -> Option<bool> {
    if stands(folder) {
        return Some(false);
    }
    let path = folder.to_string_lossy();
    let is_made = is_made(turn, main, &["worktree", "remove", "--force", &path]);
    if record.is_some_and(|record| !stands(record)) {
        return Some(true);
    }
    is_made
}

/// Where Git keeps what it knows of the worktree `folder`, by the file that leads there.
fn record_of(folder: &Path) -> Option<PathBuf> {
    let leads = std::fs::read_to_string(folder.join(".git")).ok()?;
    let to = leads.strip_prefix("gitdir:")?.trim();
    Some(folder.join(to))
}

/// Whether anything at all is at `place`.
fn stands(place: &Path) -> bool {
    std::fs::symlink_metadata(place).is_ok()
}

/// How the place of a folder that was cleared away was readied.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Room {
    /// A press was cut off before anything was lost: the folder has its name again, with all in it.
    Back,
    /// Nothing is there, and the branch stands.
    Free,
    No,
}

/// Readies the place of a folder that was cleared away for the worktree to stand there again, also where a
/// press was cut off, and where its branch was deleted since.
pub fn make_room(turn: &Turn, main: &Path, folder: &Path, back: &ToMakeAgain<'_>) -> Room {
    let Some(Aside { moved, going }) = Aside::of(folder, back.points_at) else {
        return Room::No;
    };
    // Git knows it still, so nobody said yet that all of it is held.
    if record_of(&moved).is_some_and(|record| stands(&record)) {
        return if !stands(folder) && rename(&moved, folder).is_ok() {
            Room::Back
        } else {
            Room::No
        };
    }
    let _ = clear(&going);
    // Git may list it still, and adds none where it does. Mostly it lists none, and says so.
    forget(turn, main, folder, None);
    if branch_stands(turn, main, back.branch, back.head) {
        Room::Free
    } else {
        Room::No
    }
}

/// Whether Atlas ended while it cleared `folder` away, before Git forgot the worktree: all of it stands
/// under another name still, and [`make_room`] gives it its own back.
pub fn was_cut_off(folder: &Path, points_at: &str) -> bool {
    let aside = Aside::of(folder, points_at);
    let record = aside.and_then(|aside| record_of(&aside.moved));
    record.is_some_and(|record| stands(&record))
}

/// What is known of a worktree whose folder is gone.
pub struct ToMakeAgain<'a> {
    pub branch: &'a str,
    /// The newest commit it had.
    pub head: &'a str,
    /// [`Held::points_at`].
    pub points_at: &'a str,
}

/// Two names of Atlas's own beside a folder, hidden, and on the same disk.
struct Aside {
    /// For a folder that is not compared yet.
    moved: PathBuf,
    /// For one of which nothing is lost.
    going: PathBuf,
}

impl Aside {
    fn of(folder: &Path, points_at: &str) -> Option<Self> {
        if !valid_hash(points_at) {
            return None;
        }
        let name = folder.file_name()?.to_string_lossy();
        let moved = format!(".{name}.tidied-{}", points_at.get(..12)?);
        Some(Self {
            going: folder.with_file_name(format!("{moved}.going")),
            moved: folder.with_file_name(moved),
        })
    }
}

/// Removes the folder `going`, and follows no link.
fn clear(going: &Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(going) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        cleared => cleared,
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "holding_tests.rs"]
mod tests;
