//! Changes put aside: the stash is made and proved, named in the act log and on Git's list, and only
//! then does the folder let go of what it holds.

use std::path::Path;
use std::time::{Duration, Instant};

use act_door::Turn;
use confined_files::fault_points::{Operation, perform};
use git_calls::runner::{run_git_write, run_git_write_with_input};
use shown_changes::held_files::readable;

use super::making::{Made, make, staged_now};
use super::set_aside::{Alone, SetAside, Trouble};
use super::{TakenOff, drop_exactly, is_stored_as, listed};
use crate::act_failure::BranchActFailure;
use crate::git_answers::require_unlocked;
use crate::here::{Here, Uncommitted};
use crate::refusal::{BranchRefusal, Halted};

/// How putting changes aside ended.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum PutAside {
    /// All of it is in the stash, and the folder is as the last commit has it.
    Done(String),
    /// There was nothing to put aside.
    Nothing,
    /// Nothing is changed.
    Halted(Halted),
    /// The stash is on the list, for `why`. `left` is what is uncommitted in the folder all the same, and
    /// what could not be proved to be back, by where it lies now.
    Kept {
        stash: String,
        left: Vec<String>,
        why: Halted,
    },
    /// The stash is made, and how the folder is now cannot be told.
    Unclear(String),
}

impl From<Halted> for Box<PutAside> {
    fn from(why: Halted) -> Self {
        Self::new(PutAside::Halted(why))
    }
}

impl From<BranchActFailure> for Box<PutAside> {
    fn from(why: BranchActFailure) -> Self {
        Self::new(PutAside::Halted(why.into()))
    }
}

impl From<String> for Box<PutAside> {
    fn from(error: String) -> Self {
        Self::new(PutAside::Halted(error.into()))
    }
}

/// Clearing the folder takes less than half as long as proving the stash did. Where that took longer than
/// this, nothing is begun: a page waits two minutes for the whole press.
const LONGEST_PROOF: Duration = Duration::from_mins(1);

/// How often a stash is made again that is on the list already, or stored again that is gone from it.
const MAKES: usize = 5;

/// Tells the act log of the stash before it is on any list, and answers whether the line is there.
pub(crate) type Notes<'a> = &'a dyn Fn(&str) -> bool;

/// Puts the changed and new files of `here` aside.
pub(crate) fn put_aside(
    turn: &Turn,
    alone: &Alone,
    here: &Here,
    message: Option<&str>,
    notes: Notes<'_>,
) -> PutAside {
    let top = alone.top();
    match prepared(turn, alone, here, message, notes) {
        Ok((made, aside)) => clear(turn, top, here, &made, aside),
        Err(why) => *why,
    }
}

/// The stash on the list, and the folder ready to be cleared. Else the answer of the press.
fn prepared(
    turn: &Turn,
    alone: &Alone,
    here: &Here,
    message: Option<&str>,
    notes: Notes<'_>,
) -> Result<(Made, SetAside), Box<PutAside>> {
    let top = alone.top();
    if !Uncommitted::read(top)?.is_any() {
        return Err(PutAside::Nothing.into());
    }
    require_unlocked(top)?;
    let begun = Instant::now();
    let mut made = made_anew(turn, top, here, message)?;
    if begun.elapsed() > LONGEST_PROOF {
        return Err(BranchActFailure::Late.into());
    }
    let places = std::mem::take(&mut made.places);
    let aside = SetAside::begin(alone, here, &made.hash, places).map_err(|error| {
        log::warn!("no folder for set-aside files: {}", error.kind());
        BranchActFailure::GitStopped
    })?;
    let is_stored = || is_stored_as(turn, top, &made.hash, &made.message);
    let why = if !notes(&made.hash) {
        BranchActFailure::NotRecorded.into()
    } else if !between_steps(top) {
        BranchActFailure::GitStopped.into()
    } else {
        match is_stored() {
            Some(true) => return Ok((made, aside)),
            Some(false) => BranchActFailure::GitStopped.into(),
            // It may be on the list, and nothing else has changed.
            None => PutAside::Unclear(made.hash.clone()).into(),
        }
    };
    aside.put_back();
    Err(why)
}

/// A stash that is not on the list yet. Two of the same changes in one second are one commit to Git, and
/// only what this press made itself may it take off the list again.
fn made_anew(turn: &Turn, top: &Path, here: &Here, message: Option<&str>) -> Result<Made, Halted> {
    for _ in 0..MAKES {
        let made = make(turn, top, here, message, &[])?;
        if !listed(top)?.contains(&made.hash) {
            return Ok(made);
        }
        // Git counts in seconds.
        std::thread::sleep(Duration::from_secs(1));
    }
    Err(BranchActFailure::Changed.into())
}

fn clear(turn: &Turn, top: &Path, here: &Here, made: &Made, mut aside: SetAside) -> PutAside {
    let stash = made.hash.clone();
    let cleared = match Here::read(top) {
        Ok(now) if now == *here => aside.take_all().map_err(|trouble| match trouble {
            Trouble::Written(name) => {
                let files = vec![readable(&name)];
                BranchRefusal::BeingWritten { files }.into()
            }
            Trouble::Unmovable(name) => {
                let files = vec![readable(&name)];
                BranchRefusal::Unmovable { files }.into()
            }
        }),
        Ok(_) => Err(BranchActFailure::Changed.into()),
        Err(error) => Err(error.into()),
    };
    let why = match cleared {
        Ok(()) if !between_steps(top) => BranchActFailure::GitStopped.into(),
        Ok(()) => match unstaged(turn, top, made) {
            Unstaged::Done => {
                // The files go now, and the stash is all there is of them then.
                if !is_kept_on_list(turn, top, made) {
                    aside.put_back();
                    return PutAside::Unclear(stash);
                }
                let elsewhere = match aside.delete() {
                    Ok(elsewhere) => elsewhere,
                    Err(aside) => {
                        // What was staged is staged no more, so the stash stays.
                        let unproved = aside.put_back();
                        let why = BranchActFailure::GitStopped.into();
                        return kept(turn, top, made, &unproved, why);
                    }
                };
                between_steps(top);
                // The committed files are new to Git, and each look would read them.
                let _ = run_git_write(turn, top, &["update-index", "-q", "--refresh"]);
                let left = left_with(top, &elsewhere);
                if !is_kept_on_list(turn, top, made) {
                    return PutAside::Unclear(stash);
                }
                return match left {
                    Ok(left) if left.is_empty() => PutAside::Done(stash),
                    Ok(left) => {
                        let files = left.clone();
                        let why = BranchRefusal::BeingWritten { files }.into();
                        PutAside::Kept { stash, left, why }
                    }
                    Err(_) => PutAside::Unclear(stash),
                };
            }
            Unstaged::Not(why) => require_unlocked(top).err().unwrap_or_else(|| why.into()),
            Unstaged::CannotTell => {
                let unproved = aside.put_back();
                if unproved.is_empty() {
                    return PutAside::Unclear(stash);
                }
                return kept(
                    turn,
                    top,
                    made,
                    &unproved,
                    BranchActFailure::GitStopped.into(),
                );
            }
        },
        Err(why) => why,
    };
    let unproved = aside.put_back();
    // Another program may have written the index too.
    let is_as_before = || unproved.is_empty() && staged_now(top).as_ref() == Ok(&made.staged);
    let is_off = |how| matches!(how, TakenOff::Dropped | TakenOff::Absent);
    if is_as_before() && is_off(drop_exactly(turn, top, &stash)) {
        return PutAside::Halted(why);
    }
    kept(turn, top, made, &unproved, why)
}

fn kept(turn: &Turn, top: &Path, made: &Made, unproved: &[Vec<u8>], why: Halted) -> PutAside {
    let stash = made.hash.clone();
    match left_with(top, unproved) {
        Ok(left) if is_kept_on_list(turn, top, made) => PutAside::Kept { stash, left, why },
        _ => PutAside::Unclear(stash),
    }
}

/// Whether the list has the stash of this press. Another program may have dropped it, or all of them, and
/// then it is stored again: nobody was told of it yet.
fn is_kept_on_list(turn: &Turn, top: &Path, made: &Made) -> bool {
    for _ in 0..MAKES {
        match listed(top) {
            Ok(list) if list.contains(&made.hash) => return true,
            Ok(_) => {
                let _ = is_stored_as(turn, top, &made.hash, &made.message);
            }
            Err(_) => return false,
        }
    }
    false
}

/// What is uncommitted in the folder, and `more`, which Git may pass over or not be able to look at.
fn left_with(top: &Path, more: &[Vec<u8>]) -> Result<Vec<String>, String> {
    let mut all = match left(top) {
        Err(why) if more.is_empty() => return Err(why),
        left => left.unwrap_or_default(),
    };
    for name in more.iter().map(|name| readable(name)) {
        if !all.contains(&name) {
            all.push(name);
        }
    }
    Ok(all)
}

/// A point at which a test ends the press or lets another program write: Git runs next.
pub(crate) fn between_steps(top: &Path) -> bool {
    perform(Operation::Answer, top, || Ok(())).is_ok()
}

/// What became of the index.
enum Unstaged {
    Done,
    /// It is as it was before.
    Not(BranchActFailure),
    CannotTell,
}

/// Gives what was staged back what the last commit has, if it still is what the stash took.
fn unstaged(turn: &Turn, top: &Path, made: &Made) -> Unstaged {
    match staged_now(top) {
        Ok(now) if now == made.staged => {}
        Ok(_) => return Unstaged::Not(BranchActFailure::Changed),
        Err(error) => return Unstaged::Not(BranchActFailure::of(&error)),
    }
    if made.unstaged.is_empty() {
        return Unstaged::Done;
    }
    let args = ["update-index", "--replace", "-z", "--index-info"];
    let run = run_git_write_with_input(turn, top, &args, &made.unstaged);
    if run.is_ok_and(|run| run.success()) {
        return Unstaged::Done;
    }
    // It writes the index at once or not at all.
    match staged_now(top) {
        Ok(now) if now == made.staged => Unstaged::Not(BranchActFailure::GitStopped),
        Ok(now) if now.is_empty() => Unstaged::Done,
        _ => Unstaged::CannotTell,
    }
}

/// What is uncommitted in the folder, each file once.
pub(crate) fn left(top: &Path) -> Result<Vec<String>, String> {
    Ok(Uncommitted::read(top)?.into_names())
}
