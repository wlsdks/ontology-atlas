//! Uncommitted changes put aside, taken off the list, and stored again. A stash is known by the hash of
//! its commit: its place in the list moves whenever another worktree puts something aside.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::changed::Changed;
use git_calls::repo::valid_hash;
use git_calls::runner::{run_git, run_git_write};
use granted_vault::AskedVault;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::git_answers::{change, commit_of, is_made, require_unlocked};
use crate::here::{
    Here, Uncommitted, require_nothing_unfinished, require_stashable, require_unfiltered, top_of,
};
use crate::operations::{
    StashDrop, StashDropInput, StashMake, StashMakeInput, StashRestore, StashRestoreInput,
};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen};
use crate::switching::claims_of;

pub(crate) mod returning;
#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it makes and reads a repository with the plain Git"
)]
mod tests;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StashMade {
    Made {
        /// Its commit.
        stash: String,
    },
    Refused {
        why: BranchRefusal,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StashDropped {
    /// Until Git clears it away, `stash_restore` puts `stash` on the list again.
    Dropped {
        stash: String,
    },
    Refused {
        why: BranchRefusal,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StashRestored {
    Restored { stash: String },
    Refused { why: BranchRefusal },
}

/// One stash as its commit has it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Stash {
    pub(crate) hash: String,
    /// The commit it was made on.
    pub(crate) base: String,
    /// What was staged.
    pub(crate) index: String,
    /// The new files, where it took any.
    pub(crate) new: Option<String>,
}

impl Stash {
    /// `None` for a commit that is gone, or that no stash looks like.
    pub(crate) fn read(top: &Path, hash: &str) -> Result<Option<Self>, String> {
        if !valid_hash(hash) || commit_of(top, hash)?.is_none_or(|found| found != hash) {
            return Ok(None);
        }
        let printed = |args: &[&str]| {
            let out = run_git(top, args)?;
            Ok::<_, String>(out.success.then(|| out.stdout.trim().to_string()))
        };
        let parents = printed(&["log", "-1", "--no-walk", "--format=%P", hash])?;
        let parents: Vec<String> = parents
            .unwrap_or_default()
            .split_whitespace()
            .map(String::from)
            .collect();
        let (base, index, new) = match parents.as_slice() {
            [base, index] => (base, index, None),
            [base, index, new] => (base, index, Some(new.clone())),
            _ => return Ok(None),
        };
        let under = printed(&["log", "-1", "--no-walk", "--format=%P", index])?;
        Ok((under.as_deref() == Some(base)).then(|| Self {
            hash: hash.to_string(),
            base: base.clone(),
            index: index.clone(),
            new,
        }))
    }
}

/// The hashes on the list, the newest first.
pub(crate) fn listed(top: &Path) -> Result<Vec<String>, String> {
    if commit_of(top, "refs/stash")?.is_none() {
        return Ok(Vec::new());
    }
    let list = run_git(top, &["log", "-g", "--format=%H", "refs/stash", "--"])?;
    if !list.success {
        return Err("git-command-failed: ".to_string() + list.stderr.trim());
    }
    Ok(list.stdout.lines().map(String::from).collect())
}

/// Refuses for what stands against putting the changes of `here` aside.
pub(crate) fn require_possible(top: &Path, here: &Here) -> Result<(), Halted> {
    if here.head.is_none() {
        return Err(BranchRefusal::NoCommit.into());
    }
    let new = Uncommitted::read(top)?.new;
    require_unfiltered(top, &["HEAD"], &new)?;
    require_stashable(top)
}

/// How putting changes aside ended.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Pushed {
    Made(String),
    /// There was nothing to put aside.
    Nothing,
    /// Nothing is changed.
    NotMade,
    Unknown,
}

/// Puts the changed and new files of `here` aside. Git makes an empty stash where only another
/// repository's folder is new, so it is asked for one only when there is something.
pub(crate) fn push(turn: &Turn, top: &Path, here: &Here, message: Option<&str>) -> Pushed {
    let before = Uncommitted::read(top).and_then(|held| Ok((held.is_any(), listed(top)?)));
    let before = match before {
        Err(_) => return Pushed::NotMade,
        Ok((false, _)) => return Pushed::Nothing,
        Ok((true, before)) => before,
    };
    let message = message.map(|message| format!("--message={message}"));
    // Git takes the new files out of the folder with a `git clean -- :/` of its own, which removes none
    // while names are read as they are spelled. No name is handed over here.
    let mut args = vec!["--no-literal-pathspecs", "stash", "push"];
    args.extend(["--include-untracked", "--quiet"]);
    args.extend(message.as_deref());
    let made = || {
        let of_here = |hash: &String| {
            let stash = Stash::read(top, hash).ok().flatten();
            stash.is_some_and(|stash| Some(&stash.base) == here.head.as_ref())
        };
        let now = listed(top).ok()?;
        let is_new = |hash: &String| !before.contains(hash) && of_here(hash);
        Some(now.into_iter().filter(is_new).collect::<Vec<_>>())
    };
    let ended = change(turn, top, &args, || ());
    // Another program may have put something aside meanwhile, from the same commit.
    match (ended, made().as_deref()) {
        (Changed::Done, Some([stash])) => Pushed::Made(stash.clone()),
        (Changed::Done, Some([])) => Pushed::Nothing,
        (Changed::NotDone, Some([])) => Pushed::NotMade,
        _ => Pushed::Unknown,
    }
}

/// Puts the changes back that this press put aside, staged as they were, and takes the stash off the
/// list. Not so when it answers `false`: the stash is kept.
pub(crate) fn is_put_back(turn: &Turn, top: &Path, stash: &str) -> bool {
    let args = ["stash", "apply", "--index", "--quiet", stash];
    is_made(turn, top, &args) == Some(true) && drop_exactly(turn, top, stash) == TakenOff::Dropped
}

/// How taking one stash off the list ended.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TakenOff {
    Dropped,
    /// It was not on the list.
    Absent,
    NotDropped,
    Unknown,
}

/// How often the place of a stash is looked up again, because another one was put aside in between.
const TRIES: usize = 5;

/// Takes the stash with this hash off the list, and no other. Git drops by place alone and then says
/// which it was: a wrong one is stored again at once.
pub(crate) fn drop_exactly(turn: &Turn, top: &Path, hash: &str) -> TakenOff {
    for _ in 0..TRIES {
        let Ok(list) = listed(top) else {
            return TakenOff::NotDropped;
        };
        let Some(place) = list.iter().position(|listed| listed == hash) else {
            return TakenOff::Absent;
        };
        let place = format!("stash@{{{place}}}");
        let run = run_git_write(turn, top, &["stash", "drop", &place]);
        let Some(run) = run.ok().filter(|run| run.success) else {
            // Refused, never begun, or ended on the way.
            return match listed(top) {
                Ok(now) if now == list => TakenOff::NotDropped,
                Ok(now) if is_without(&now, &list, hash) => TakenOff::Dropped,
                _ => TakenOff::Unknown,
            };
        };
        match named_as_dropped(&run.stdout) {
            Some(dropped) if dropped == hash => return TakenOff::Dropped,
            Some(other) => {
                if !is_stored(turn, top, &other) {
                    return TakenOff::Unknown;
                }
            }
            None => return TakenOff::Unknown,
        }
    }
    TakenOff::NotDropped
}

fn is_without(now: &[String], before: &[String], hash: &str) -> bool {
    let rest: Vec<_> = before.iter().filter(|listed| *listed != hash).collect();
    now.iter().collect::<Vec<_>>() == rest
}

/// `Dropped stash@{0} (<hash>)`.
fn named_as_dropped(said: &str) -> Option<String> {
    let last = said.trim_end().rsplit_once('(')?.1.strip_suffix(')')?;
    valid_hash(last).then(|| last.to_string())
}

/// Puts `hash` on the list under the message of its own commit.
fn is_stored(turn: &Turn, top: &Path, hash: &str) -> bool {
    let said = run_git(top, &["log", "-1", "--no-walk", "--format=%B", hash]);
    let said = said.map_or_else(|_| String::new(), |out| one_line(&out.stdout));
    let message = format!("--message={said}");
    is_made(turn, top, &["stash", "store", "--quiet", &message, hash]) == Some(true)
}

/// A message is one line of the list, whatever was typed or a commit holds.
fn one_line(message: &str) -> String {
    let words = message.split(|letter: char| letter.is_whitespace() || letter.is_control());
    let words: Vec<_> = words.filter(|word| !word.is_empty()).collect();
    words.join(" ")
}

/// What stopped Git, or what the look before it did.
pub(crate) fn why_not<Did>(
    refused: impl FnOnce(BranchRefusal) -> Did,
    look: impl FnOnce() -> Result<(), Halted>,
    top: &Path,
) -> Became<Did, BranchActFailure> {
    match require_unlocked(top).and_then(|()| look()) {
        Err(Halted::Refused(why)) => Became::Done(refused(why)),
        Err(Halted::Failed(failure)) => Became::NotDone(failure),
        Ok(()) => Became::NotDone(BranchActFailure::GitStopped),
    }
}

/// The changes to put aside, under a name or none.
pub(crate) struct ToStash {
    pub(crate) vault: AskedVault,
    pub(crate) message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Stashable {
    top: PathBuf,
    here: Here,
}

impl ToStash {
    pub(crate) fn read(&self) -> Result<Stashable, Halted> {
        let top = top_of(&self.vault)?;
        let here = Here::read(&top)?;
        require_nothing_unfinished(&top)?;
        if here.head.is_some() && !Uncommitted::read(&top)?.is_any() {
            // An edit Git was told not to show is not nothing.
            require_stashable(&top)?;
            return Err(BranchRefusal::NothingToStash.into());
        }
        require_possible(&top, &here)?;
        Ok(Stashable { top, here })
    }

    pub(crate) fn make(
        &self,
        turn: &Turn,
        stashable: &Stashable,
    ) -> Became<StashMade, BranchActFailure> {
        let refused = |why| StashMade::Refused { why };
        let Stashable { top, here } = stashable;
        match push(turn, top, here, self.message.as_deref()) {
            Pushed::Made(stash) => Became::Done(StashMade::Made { stash }),
            Pushed::Nothing => Became::Done(refused(BranchRefusal::NothingToStash)),
            Pushed::NotMade => why_not(refused, || self.read().map(|_| ()), top),
            Pushed::Unknown => Became::Unknown,
        }
    }
}

impl Performs<StashMake> for BranchActs {
    type Target = ToStash;
    type Seen = Seen<Stashable>;

    fn offer(&self, input: StashMakeInput, _: &Budget) -> OfferOf<StashMake, Self> {
        let message = input.message.map(|message| one_line(message.as_str()));
        let asked = ToStash {
            vault: input.vault_path,
            message: message.filter(|message| !message.is_empty()),
        };
        let looked = seen(asked.read()).map_err(Halt::Refused)?;
        Ok(offered(asked, looked))
    }

    fn look(&self, asked: &ToStash) -> Result<Self::Seen, BranchActFailure> {
        seen(asked.read())
    }

    /// Without the message, which a person wrote.
    fn recorded(_: &ToStash, stashable: &Self::Seen) -> Record {
        let Ok(Stashable { top, here }) = stashable else {
            return Record::default();
        };
        let record = Record::default().in_repository(top);
        record.name("branch", here.name())
    }

    fn perform(
        &self,
        cleared: Cleared<'_, ToStash, Self::Seen>,
    ) -> Became<StashMade, BranchActFailure> {
        match cleared.seen() {
            Ok(stashable) => cleared.target().make(cleared.turn(), stashable),
            Err(why) => Became::Done(StashMade::Refused { why: why.clone() }),
        }
    }

    fn word(did: &StashMade) -> &'static str {
        match did {
            StashMade::Made { .. } => "done",
            StashMade::Refused { .. } => "refused",
        }
    }

    fn recorded_after(did: &StashMade) -> Record {
        match did {
            StashMade::Made { stash } => Record::default().name("stash", stash),
            StashMade::Refused { .. } => Record::default(),
        }
    }

    fn claims(targets: &[(ToStash, Self::Seen)]) -> Vec<Claim> {
        let read = targets.first().and_then(|(_, read)| read.as_ref().ok());
        claims_of(read.map(|read| read.top.as_path()))
    }
}

/// One stash, by its hash.
pub(crate) struct OneStash {
    vault: AskedVault,
    pub(crate) hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Kept {
    top: PathBuf,
    is_listed: bool,
}

impl OneStash {
    pub(crate) fn of(vault: AskedVault, hash: &str) -> Self {
        let hash = hash.to_string();
        Self { vault, hash }
    }

    pub(crate) fn top(&self) -> Result<PathBuf, BranchActFailure> {
        top_of(&self.vault)
    }

    pub(crate) fn gone(&self) -> BranchRefusal {
        BranchRefusal::StashGone {
            stash: self.hash.clone(),
        }
    }

    pub(crate) fn listed(&self) -> Result<Kept, Halted> {
        let top = self.top()?;
        if !listed(&top)?.contains(&self.hash) {
            return Err(self.gone().into());
        }
        Ok(Kept {
            top,
            is_listed: true,
        })
    }

    /// Whether or not it is on the list by now.
    pub(crate) fn storable(&self) -> Result<Kept, Halted> {
        let top = self.top()?;
        let stash = Stash::read(&top, &self.hash)?.ok_or_else(|| self.gone())?;
        let is_listed = listed(&top)?.contains(&stash.hash);
        Ok(Kept { top, is_listed })
    }

    pub(crate) fn drop_it(
        &self,
        turn: &Turn,
        kept: &Kept,
    ) -> Became<StashDropped, BranchActFailure> {
        let stash = self.hash.clone();
        match drop_exactly(turn, &kept.top, &self.hash) {
            TakenOff::Dropped => Became::Done(StashDropped::Dropped { stash }),
            TakenOff::Absent => Became::Done(StashDropped::Refused { why: self.gone() }),
            TakenOff::NotDropped => Became::NotDone(BranchActFailure::GitStopped),
            TakenOff::Unknown => Became::Unknown,
        }
    }

    pub(crate) fn restore(
        &self,
        turn: &Turn,
        kept: &Kept,
    ) -> Became<StashRestored, BranchActFailure> {
        let stash = self.hash.clone();
        if kept.is_listed || is_stored(turn, &kept.top, &self.hash) {
            return Became::Done(StashRestored::Restored { stash });
        }
        match listed(&kept.top) {
            Ok(list) if list.contains(&self.hash) => {
                Became::Done(StashRestored::Restored { stash })
            }
            Ok(_) => Became::NotDone(BranchActFailure::GitStopped),
            Err(_) => Became::Unknown,
        }
    }

    pub(crate) fn record(&self, top: Option<&Path>) -> Record {
        let record = Record::default().name("name", &self.hash);
        match top {
            Some(top) => record.in_repository(top),
            None => record,
        }
    }
}

impl Performs<StashDrop> for BranchActs {
    type Target = OneStash;
    type Seen = Seen<Kept>;

    fn offer(&self, input: StashDropInput, _: &Budget) -> OfferOf<StashDrop, Self> {
        let stash = OneStash::of(input.vault_path, input.stash.as_str());
        let looked = seen(stash.listed()).map_err(Halt::Refused)?;
        Ok(offered(stash, looked))
    }

    fn look(&self, stash: &OneStash) -> Result<Self::Seen, BranchActFailure> {
        seen(stash.listed())
    }

    fn recorded(stash: &OneStash, kept: &Self::Seen) -> Record {
        stash.record(kept.as_ref().ok().map(|kept| kept.top.as_path()))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, OneStash, Self::Seen>,
    ) -> Became<StashDropped, BranchActFailure> {
        match cleared.seen() {
            Ok(kept) => cleared.target().drop_it(cleared.turn(), kept),
            Err(why) => Became::Done(StashDropped::Refused { why: why.clone() }),
        }
    }

    fn word(did: &StashDropped) -> &'static str {
        match did {
            StashDropped::Dropped { .. } => "done",
            StashDropped::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(OneStash, Self::Seen)]) -> Vec<Claim> {
        claims_of_kept(targets)
    }
}

impl Performs<StashRestore> for BranchActs {
    type Target = OneStash;
    type Seen = Seen<Kept>;

    fn offer(&self, input: StashRestoreInput, _: &Budget) -> OfferOf<StashRestore, Self> {
        let stash = OneStash::of(input.vault_path, input.stash.as_str());
        let looked = seen(stash.storable()).map_err(Halt::Refused)?;
        Ok(offered(stash, looked))
    }

    fn look(&self, stash: &OneStash) -> Result<Self::Seen, BranchActFailure> {
        seen(stash.storable())
    }

    fn recorded(stash: &OneStash, kept: &Self::Seen) -> Record {
        stash.record(kept.as_ref().ok().map(|kept| kept.top.as_path()))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, OneStash, Self::Seen>,
    ) -> Became<StashRestored, BranchActFailure> {
        match cleared.seen() {
            Ok(kept) => cleared.target().restore(cleared.turn(), kept),
            Err(why) => Became::Done(StashRestored::Refused { why: why.clone() }),
        }
    }

    fn word(did: &StashRestored) -> &'static str {
        match did {
            StashRestored::Restored { .. } => "done",
            StashRestored::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(OneStash, Self::Seen)]) -> Vec<Claim> {
        claims_of_kept(targets)
    }
}

fn claims_of_kept(targets: &[(OneStash, Seen<Kept>)]) -> Vec<Claim> {
    let kept = targets.first().and_then(|(_, kept)| kept.as_ref().ok());
    claims_of(kept.map(|kept| kept.top.as_path()))
}
