//! A branch made, and a branch gone to. Everything that can be refused is asked first. The branch is made
//! before any file moves, since a name or a remote is what Git refuses most; then the changes are put
//! aside, where the person said so; then Git moves the files. Whatever stops it is taken back from there.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, Text, wire};
use git_calls::changed::Changed;
use git_calls::repo::valid_hash;
use git_review::arriving::{ArrivesBy, Arriving};
use granted_vault::AskedVault;
use vault_document::nfc;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::{require_allowed, require_free};
use crate::git_answers::{change, commit_of, has_checkout_hook, is_made, require_unlocked};
use crate::here::{
    Here, LONGEST_NAME, Uncommitted, require_fetched, require_nothing_unfinished,
    require_unfiltered, taken_by_a_stash, top_of,
};
use crate::operations::{
    BranchCreate, BranchCreateInput, BranchStart, BranchSwitch, BranchSwitchInput, SwitchTo,
};
use crate::refusal::{BranchActOffer, BranchRefusal, Halted, Seen, seen};
use crate::stashes;
use crate::stashes::putting_aside::{Notes, PutAside, left, put_aside};

mod elsewhere;
#[cfg(test)]
mod tests;

/// What becomes of uncommitted changes on the way to another commit.
#[wire(input)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum ChangesGo {
    Bring,
    /// They stay behind, in a stash.
    Stash,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchSwitched {
    Switched {
        branch: String,
        /// The commit of the stash the changes went into; `null` where none was made.
        stash: Option<String>,
        /// The repository has a `post-checkout` hook, and Atlas did not run it.
        is_hook_left_out: bool,
        /// Files Git could not write, as in a folder it may not change: they still have the text of
        /// the branch before.
        not_written: Vec<String>,
    },
    /// The branch was not left, and the changes are in `stash`.
    OnlyStashed {
        stash: String,
        /// What is uncommitted in the folder all the same: another program wrote it meanwhile.
        left: Vec<String>,
    },
    /// The changes are in `stash`, and what else is changed cannot be told.
    Unclear { stash: String },
    /// Nothing is changed.
    Refused { why: BranchRefusal },
}

/// Where to, as it was asked.
pub(crate) struct Way {
    pub(crate) vault: AskedVault,
    pub(crate) to: Goal,
    pub(crate) changes: ChangesGo,
    pub(crate) shown: Here,
}

pub(crate) enum Goal {
    Branch(String),
    OfRemote { remote: String, branch: String },
    NewHere(String),
    NewAt { name: String, commit: String },
}

impl Goal {
    fn branch(&self) -> &str {
        match self {
            Self::Branch(name)
            | Self::OfRemote { branch: name, .. }
            | Self::NewHere(name)
            | Self::NewAt { name, .. } => name,
        }
    }
}

/// What the choice rests on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Ways {
    pub(crate) top: PathBuf,
    here: Here,
    /// The commit gone to; `None` before the first one.
    to: Option<String>,
}

fn text(text: &Text<LONGEST_NAME>) -> String {
    text.as_str().to_string()
}

impl Way {
    pub(crate) fn of_new(input: BranchCreateInput) -> Self {
        // One spelling on every disk: a Mac takes a syllable composed and apart for one.
        let name = nfc(input.name.as_str()).into_owned();
        let (to, changes) = match input.start {
            BranchStart::Here {} => (Goal::NewHere(name), ChangesGo::Bring),
            BranchStart::At { commit, changes } => {
                let commit = commit.as_str().to_string();
                (Goal::NewAt { name, commit }, changes)
            }
        };
        Self {
            vault: input.vault_path,
            to,
            changes,
            shown: input.seen.into_here(),
        }
    }

    pub(crate) fn of_switch(input: BranchSwitchInput) -> Self {
        Self {
            vault: input.vault_path,
            to: match input.to {
                SwitchTo::Local { branch } => Goal::Branch(text(&branch)),
                SwitchTo::Remote { remote, branch } => Goal::OfRemote {
                    remote: text(&remote),
                    branch: text(&branch),
                },
            },
            changes: input.changes,
            shown: input.seen.into_here(),
        }
    }

    pub(crate) fn look(&self) -> Result<Seen<Ways>, BranchActFailure> {
        seen(self.ways())
    }

    fn ways(&self) -> Result<Ways, Halted> {
        let top = top_of(&self.vault)?;
        let here = Here::read(&top)?;
        if here != self.shown {
            return Err(BranchRefusal::Moved { now: here }.into());
        }
        require_nothing_unfinished(&top)?;
        let to = self.goal(&top, &here)?;
        if let Some(commit) = to.as_deref().filter(|_| to != here.head) {
            here.head.as_ref().ok_or(BranchRefusal::NoCommit)?;
            self.require_clear(&top, commit)?;
        }
        if self.changes == ChangesGo::Stash && Uncommitted::read(&top)?.is_any() {
            stashes::require_possible(&top, &here)?;
        }
        Ok(Ways { top, here, to })
    }

    /// The commit gone to, once its branch is there or can be made.
    fn goal(&self, top: &Path, here: &Here) -> Result<Option<String>, Halted> {
        let branch = self.to.branch();
        require_allowed(branch)?;
        let gone = || BranchRefusal::BranchGone {
            branch: branch.to_string(),
        };
        match &self.to {
            Goal::Branch(_) => {
                if here.branch.as_deref() == Some(branch) {
                    let branch = branch.to_string();
                    return Err(BranchRefusal::AlreadyHere { branch }.into());
                }
                let tip = commit_of(top, &format!("refs/heads/{branch}"))?.ok_or_else(gone)?;
                elsewhere::require_not_open(top, branch)?;
                Ok(Some(tip))
            }
            Goal::OfRemote { remote, .. } => {
                require_allowed(remote).map_err(|_| gone())?;
                require_free(top, branch)?;
                let followed = remote_ref(remote, branch);
                Ok(Some(commit_of(top, &followed)?.ok_or_else(gone)?))
            }
            Goal::NewHere(_) => {
                require_free(top, branch)?;
                Ok(here.head.clone())
            }
            Goal::NewAt { commit, .. } => {
                require_free(top, branch)?;
                let found = valid_hash(commit).then(|| commit_of(top, commit));
                let gone = || BranchRefusal::CommitGone {
                    commit: commit.clone(),
                };
                Ok(Some(found.transpose()?.flatten().ok_or_else(gone)?))
            }
        }
    }

    /// Refuses for whatever would be written over on the way to `commit`.
    fn require_clear(&self, top: &Path, commit: &str) -> Result<(), Halted> {
        require_unfiltered(top, &["HEAD", commit], &[])?;
        let arriving = Arriving::between(top, "HEAD", commit, ArrivesBy::Switch)?;
        require_fetched(top, &arriving)?;
        let (mut new, ignored) = taken_by_a_stash(top, arriving.standing(top)?)?;
        let mut changed = Vec::new();
        if self.changes == ChangesGo::Bring {
            changed = arriving.over_changes(top)?;
        } else {
            new.clear();
        }
        if changed.is_empty() && new.is_empty() && ignored.is_empty() {
            return Ok(());
        }
        Err(BranchRefusal::InWay {
            changed,
            new,
            ignored,
        }
        .into())
    }

    /// The arguments that make the branch, where it is a new one at a commit.
    fn making(&self, to: &str) -> Option<Vec<String>> {
        let args = |track: &str, name: &str, start: &str| {
            Some(
                ["branch", "--quiet", track, name, start]
                    .map(String::from)
                    .to_vec(),
            )
        };
        match &self.to {
            Goal::Branch(_) => None,
            Goal::OfRemote { remote, branch } => {
                args("--track", branch, &remote_ref(remote, branch))
            }
            Goal::NewHere(name) | Goal::NewAt { name, .. } => args("--no-track", name, to),
        }
    }
}

fn remote_ref(remote: &str, branch: &str) -> String {
    format!("refs/remotes/{remote}/{branch}")
}

type Went = Became<BranchSwitched, BranchActFailure>;

/// Goes the way, once it was looked at.
pub(crate) fn go(turn: &Turn, way: &Way, ways: &Ways, notes: Notes<'_>) -> Went {
    let Ways { top, here, to } = ways;
    let branch = way.to.branch();
    let new = match to.as_deref().and_then(|to| way.making(to)) {
        None => None,
        Some(making) => {
            let making: Vec<&str> = making.iter().map(String::as_str).collect();
            match is_made(turn, top, &making) {
                Some(true) => {}
                Some(false) => return Became::NotDone(BranchActFailure::GitStopped),
                None => return Became::Unknown,
            }
            Some(NewBranch {
                top,
                name: branch,
                at: to.as_deref(),
            })
        }
    };
    let unmade = |why: Went| match &new {
        Some(new) if !new.is_unmade(turn) => Became::Unknown,
        _ => why,
    };
    let is_as_seen = commit_of(top, &format!("refs/heads/{branch}")) == Ok(to.clone());
    if to.is_some() && !is_as_seen {
        return unmade(Became::NotDone(BranchActFailure::Changed));
    }
    let stash = match way.changes {
        ChangesGo::Bring => None,
        ChangesGo::Stash => match put_aside(turn, top, here, None, notes) {
            PutAside::Done(stash) => Some(stash),
            PutAside::Nothing => None,
            PutAside::Halted(Halted::Refused(why)) => {
                return unmade(Became::Done(BranchSwitched::Refused { why }));
            }
            PutAside::Halted(Halted::Failed(failure)) => return unmade(Became::NotDone(failure)),
            PutAside::Kept { stash, left } => {
                let _ = unmade(Became::Unknown);
                return Became::Done(BranchSwitched::OnlyStashed { stash, left });
            }
            PutAside::Unclear(stash) => {
                return Became::Done(BranchSwitched::Unclear { stash });
            }
        },
    };
    let cannot_tell = |stash: Option<String>| match stash {
        Some(stash) => Became::Done(BranchSwitched::Unclear { stash }),
        None => Became::Unknown,
    };
    let before = Uncommitted::read(top);
    let now = || Here::read(top).ok();
    let is_there = |now: Option<Here>| now.is_some_and(|now| now.branch.as_deref() == Some(branch));
    let went = if *to == here.head {
        // The same files, so none moves: only the name of what is checked out changes.
        let says = format!("checkout: moving from {} to {branch}", here.revision());
        let branch = format!("refs/heads/{branch}");
        let args = ["symbolic-ref", "-m", &says, "HEAD", &branch];
        change(turn, top, &args, now)
    } else {
        let args = [
            "switch",
            "--quiet",
            "--no-guess",
            "--no-overwrite-ignore",
            branch,
        ];
        change(turn, top, &args, now)
    };
    match went {
        Changed::Done => {}
        // It moves the files first and the branch last.
        Changed::CannotTell(now) if is_there(now.clone()) => {}
        Changed::CannotTell(_) => return cannot_tell(stash),
        Changed::NotDone => {
            // A folder it may not write in stops it half way.
            let is_untouched = before.is_ok() && before == Uncommitted::read(top);
            // Before the stash returns, or its files would be what stands in the way.
            let why = why_not(way, top);
            let Some(stash) = stash else {
                return if is_untouched {
                    unmade(why)
                } else {
                    Became::Unknown
                };
            };
            if !is_untouched {
                return cannot_tell(Some(stash));
            }
            if stashes::is_put_back(turn, top, &stash) {
                return unmade(why);
            }
            let _ = unmade(Became::Unknown);
            return Became::Done(match left(top) {
                Ok(left) => BranchSwitched::OnlyStashed { stash, left },
                Err(_) => BranchSwitched::Unclear { stash },
            });
        }
    }
    Became::Done(BranchSwitched::Switched {
        branch: branch.to_string(),
        stash,
        is_hook_left_out: has_checkout_hook(top),
        not_written: not_written(top, before),
    })
}

/// Git ends well also where it could not write a file, which then looks like a change of the person's.
fn not_written(top: &Path, before: Result<Uncommitted, String>) -> Vec<String> {
    let (Ok(before), Ok(now)) = (before, Uncommitted::read(top)) else {
        return Vec::new();
    };
    let is_brought = |name: &String| before.changed.contains(name);
    let changed = now.changed.into_iter();
    changed.filter(|name| !is_brought(name)).collect()
}

/// What stopped Git, as a second look tells it.
fn why_not(way: &Way, top: &Path) -> Went {
    let why = require_unlocked(top).and_then(|()| way.still_refused(top));
    match why {
        Err(Halted::Refused(why)) => Became::Done(BranchSwitched::Refused { why }),
        Err(Halted::Failed(failure)) => Became::NotDone(failure),
        Ok(()) => Became::NotDone(BranchActFailure::GitStopped),
    }
}

impl Way {
    /// The part of the look that does not ask whether the branch, made by now, is free.
    fn still_refused(&self, top: &Path) -> Result<(), Halted> {
        let now = Here::read(top)?;
        if now != self.shown {
            return Err(BranchRefusal::Moved { now }.into());
        }
        require_nothing_unfinished(top)?;
        let branch = self.to.branch();
        elsewhere::require_not_open(top, branch)?;
        match commit_of(top, &format!("refs/heads/{branch}"))? {
            Some(commit) if Some(&commit) != now.head.as_ref() => self.require_clear(top, &commit),
            _ => Ok(()),
        }
    }
}

/// A branch this press made, which nothing has been committed on.
struct NewBranch<'a> {
    top: &'a Path,
    name: &'a str,
    at: Option<&'a str>,
}

impl NewBranch<'_> {
    /// Takes it away with what it follows. Git refuses where a worktree is on it by now.
    fn is_unmade(&self, turn: &Turn) -> bool {
        let tip = commit_of(self.top, &format!("refs/heads/{}", self.name));
        let args = ["branch", "--quiet", "-D", self.name];
        tip.is_ok_and(|tip| tip.as_deref() == self.at)
            && is_made(turn, self.top, &args) == Some(true)
    }
}

fn offered(way: Way) -> Result<Offered<BranchActOffer, Way, Seen<Ways>>, Halt<BranchActFailure>> {
    let looked = way.look().map_err(Halt::Refused)?;
    Ok(crate::refusal::offered(way, looked))
}

fn recorded(way: &Way, ways: &Seen<Ways>) -> Record {
    let record = Record::default().name("branch", way.to.branch());
    match ways {
        Ok(ways) => {
            let record = record
                .in_repository(&ways.top)
                .name("from", ways.here.name());
            match &ways.here.head {
                Some(head) => record.name("head", head),
                None => record,
            }
        }
        Err(_) => record,
    }
}

fn word(did: &BranchSwitched) -> &'static str {
    match did {
        BranchSwitched::Switched { stash: None, .. } => "done",
        BranchSwitched::Switched { .. } => "done-and-stashed",
        BranchSwitched::OnlyStashed { .. } => "only-stashed",
        BranchSwitched::Unclear { .. } => "unclear-and-stashed",
        BranchSwitched::Refused { .. } => "refused",
    }
}

fn recorded_after(did: &BranchSwitched) -> Record {
    match did {
        BranchSwitched::Switched {
            stash: Some(stash), ..
        }
        | BranchSwitched::OnlyStashed { stash, .. }
        | BranchSwitched::Unclear { stash } => Record::default().name("stash", stash),
        _ => Record::default(),
    }
}

/// The files, the index, the branches and the stashes of all worktrees.
pub(crate) fn claims_of(top: Option<&Path>) -> Vec<Claim> {
    top.map(Claim::repository).into_iter().collect()
}

macro_rules! goes {
    ($act:ty, $way:expr) => {
        impl Performs<$act> for BranchActs {
            type Target = Way;
            type Seen = Seen<Ways>;

            fn offer(
                &self,
                input: <$act as atlas_contract::Act>::Input,
                _: &Budget,
            ) -> OfferOf<$act, Self> {
                offered($way(input))
            }

            fn look(&self, way: &Way) -> Result<Seen<Ways>, BranchActFailure> {
                way.look()
            }

            fn recorded(way: &Way, ways: &Seen<Ways>) -> Record {
                recorded(way, ways)
            }

            fn perform(&self, cleared: Cleared<'_, Way, Seen<Ways>>) -> Went {
                match cleared.seen() {
                    Ok(ways) => {
                        let notes = |stash: &str| stashes::is_noted(&cleared, stash);
                        go(cleared.turn(), cleared.target(), ways, &notes)
                    }
                    Err(why) => Became::Done(BranchSwitched::Refused { why: why.clone() }),
                }
            }

            fn word(did: &BranchSwitched) -> &'static str {
                word(did)
            }

            fn recorded_after(did: &BranchSwitched) -> Record {
                recorded_after(did)
            }

            fn claims(targets: &[(Way, Seen<Ways>)]) -> Vec<Claim> {
                let ways = targets.first().and_then(|(_, ways)| ways.as_ref().ok());
                claims_of(ways.map(|ways| ways.top.as_path()))
            }
        }
    };
}

goes!(BranchCreate, Way::of_new);
goes!(BranchSwitch, Way::of_switch);
