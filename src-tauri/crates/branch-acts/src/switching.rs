//! A branch made, and a branch gone to. Everything that can be refused is asked first. The branch is made
//! before any file moves, since a name or a remote is what Git refuses most; then the changes are put
//! aside, where the person said so; then Git moves the files. Whatever stops it is taken back from there.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, Text, wire};
use confined_files::without_invisible_characters;
use git_calls::changed::Changed;
use git_calls::repo::valid_hash;
use git_calls::runner::run_git;
use git_calls::side_by_side::side_by_side;
use git_review::arriving::{ArrivesBy, Arriving, changed_on_disk};
use granted_vault::AskedVault;
use vault_document::nfc;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::{require_allowed, require_free};
use crate::git_answers::{
    change_and_said, commit_of, has_checkout_hook, is_made, require_unlocked,
};
use crate::here::{
    Here, LONGEST_NAME, Uncommitted, require_fetched, require_nothing_unfinished,
    require_unfiltered, taken_by_a_stash, top_of,
};
use crate::operations::{
    BranchCreate, BranchCreateInput, BranchStart, BranchSwitch, BranchSwitchInput, SwitchTo,
};
use crate::refusal::{
    BranchActOffer, BranchRefusal, Halted, NotStashable, Seen, seen, unless_empty,
};
use crate::stashes;
use crate::stashes::putting_aside::{Notes, PutAside, left, put_aside};
use crate::stashes::set_aside::Alone;

pub(crate) mod elsewhere;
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
        /// The commit that was checked out alone, where no branch, remote or tag has it: Git clears it
        /// away one day, with the work in it, unless a branch is made at it.
        left_commit: Option<String>,
        /// Files Git could not write, as in a folder it may not change: they still have the text of
        /// the branch before. `null` where the files could not be looked at after the switch.
        not_written: Option<Vec<String>>,
    },
    /// The branch was not left, and the changes are in `stash`.
    OnlyStashed {
        stash: String,
        /// What is uncommitted in the folder all the same, as another program wrote it meanwhile, and a file
        /// that could not be proved to be back, by where it lies now.
        left: Vec<String>,
        because: NotSwitched,
    },
    /// The changes are in `stash`, and which files are changed cannot be told.
    Unclear {
        stash: String,
        /// What is checked out after it; `null` where that cannot be read either.
        here: Option<Here>,
    },
    /// Nothing is changed.
    Refused { why: BranchRefusal },
}

/// What kept a switch from happening once the stash was made.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum NotSwitched {
    /// Another Git is writing here. The file is its lock, in full.
    Locked {
        file: String,
    },
    /// These stand where the branch has a file.
    InWay {
        files: Vec<String>,
    },
    /// Another program wrote these meanwhile.
    BeingWritten {
        files: Vec<String>,
    },
    /// The disk lets nobody write or move these; none is named where Git named none.
    Unwritable {
        files: Vec<String>,
    },
    DiskFull,
    /// Another branch or commit was checked out here meanwhile, or the branch gone to moved.
    Moved,
    NotKnown,
}

impl NotSwitched {
    /// Of what a second look found, and else of what Git wrote.
    fn of(why: Halted, said: &str) -> Self {
        match why {
            Halted::Refused(BranchRefusal::Locked { file }) => Self::Locked { file },
            Halted::Refused(BranchRefusal::BeingWritten { files }) => Self::BeingWritten { files },
            Halted::Refused(BranchRefusal::Unmovable { files }) => Self::Unwritable { files },
            Halted::Refused(BranchRefusal::InWay {
                changed,
                new,
                ignored,
            }) => Self::InWay {
                files: [changed, new, ignored].concat(),
            },
            Halted::Refused(BranchRefusal::Moved { .. })
            | Halted::Failed(BranchActFailure::Changed) => Self::Moved,
            _ if said.contains("No space left on device") => Self::DiskFull,
            _ if ["Permission denied", "Read-only file system"]
                .iter()
                .any(|it| said.contains(it)) =>
            {
                let files = said.lines().filter_map(unwritten).collect();
                Self::Unwritable { files }
            }
            _ => Self::NotKnown,
        }
    }
}

/// The file of a line like `error: unable to create file <name>: Permission denied`.
fn unwritten(line: &str) -> Option<String> {
    let (_, rest) = line.split_once("unable to ")?;
    let (rest, _) = rest.rsplit_once(": ")?;
    let quoted = rest
        .split_once('\'')
        .and_then(|(_, rest)| rest.rsplit_once('\''));
    let name = quoted
        .map(|(name, _)| name)
        .or_else(|| rest.strip_prefix("create file "))?;
    Some(without_invisible_characters(name).into_owned())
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
        let (nothing_unfinished, to) = side_by_side(
            || require_nothing_unfinished(&top),
            || self.goal(&top, &here),
        );
        nothing_unfinished?;
        let to = to?;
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
        let (unfiltered, arriving) = side_by_side(
            || require_unfiltered(top, &["HEAD", commit], &[]),
            || Arriving::between(top, "HEAD", commit, ArrivesBy::Switch),
        );
        unfiltered?;
        let arriving = arriving?;
        let (fetched, standing) = side_by_side(
            || require_fetched(top, &arriving),
            || arriving.standing(top),
        );
        fetched?;
        // Before the changes: a new file that is staged in between is then seen as one of them.
        let (mut new, ignored) = taken_by_a_stash(top, standing?)?;
        let mut changed = Vec::new();
        if self.changes == ChangesGo::Bring {
            changed = arriving.over_changes(top)?;
        } else {
            new.clear();
            let files = arriving.over_hidden_edits(top)?;
            let because = NotStashable::HiddenEdit;
            unless_empty(files, |files| BranchRefusal::NotStashable {
                files,
                because,
            })?;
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

    /// The branch to make, where it is a new one at a commit.
    fn new_branch<'a>(
        &'a self,
        top: &'a Path,
        to: Option<&'a str>,
    ) -> Result<Option<NewBranch<'a>>, String> {
        let (name, follows) = match &self.to {
            Goal::Branch(_) => return Ok(None),
            Goal::OfRemote { remote, branch } => (branch, Some(remote_ref(remote, branch))),
            Goal::NewHere(name) | Goal::NewAt { name, .. } => (name, None),
        };
        let Some(at) = to else { return Ok(None) };
        Ok(Some(NewBranch {
            top,
            name,
            at,
            follows,
            settings: branch_settings(top, name)?,
        }))
    }
}

pub(crate) fn remote_ref(remote: &str, branch: &str) -> String {
    format!("refs/remotes/{remote}/{branch}")
}

type Went = Became<BranchSwitched, BranchActFailure>;

/// Goes the way, once it was looked at.
pub(crate) fn go(turn: &Turn, way: &Way, ways: &Ways, notes: Notes<'_>) -> Went {
    let Ways { top, here, to } = ways;
    let branch = way.to.branch();
    let alone = match Alone::for_press(top) {
        Ok(alone) => alone,
        Err(failure) => return Became::NotDone(failure),
    };
    // Git moves the files first and finds the lock of `HEAD` after.
    if let Err(why) = require_unlocked(top) {
        return refused_for(why);
    }
    let new = match way.new_branch(top, to.as_deref()) {
        Ok(new) => new,
        Err(error) => return Became::NotDone(BranchActFailure::of(&error)),
    };
    if let Some(new) = &new {
        match new.is_made(turn) {
            Some(true) => {}
            Some(false) => return Became::NotDone(BranchActFailure::GitStopped),
            None => return Became::Unknown,
        }
    }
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
        ChangesGo::Stash => match put_aside(turn, &alone, here, None, notes) {
            PutAside::Done(stash) => Some(stash),
            PutAside::Nothing => None,
            PutAside::Halted(Halted::Refused(why)) => {
                return unmade(Became::Done(BranchSwitched::Refused { why }));
            }
            PutAside::Halted(Halted::Failed(failure)) => return unmade(Became::NotDone(failure)),
            PutAside::Kept { stash, left, why } => {
                let _ = unmade(Became::Unknown);
                let because = NotSwitched::of(why, "");
                return Became::Done(BranchSwitched::OnlyStashed {
                    stash,
                    left,
                    because,
                });
            }
            PutAside::Unclear(stash) => return unclear(top, stash),
        },
    };
    let cannot_tell = |stash: Option<String>| match stash {
        Some(stash) => unclear(top, stash),
        None => Became::Unknown,
    };
    let before = Uncommitted::to_compare(top);
    let is_there = |now: Option<Here>| now.is_some_and(|now| now.branch.as_deref() == Some(branch));
    let (went, said) = check_out(turn, ways, branch);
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
                    unmade(refused_for(why))
                } else {
                    Became::Unknown
                };
            };
            if !is_untouched {
                return cannot_tell(Some(stash));
            }
            if stashes::is_put_back(turn, top, &stash) {
                return unmade(refused_for(why));
            }
            let _ = unmade(Became::Unknown);
            let Ok(left) = left(top) else {
                return unclear(top, stash);
            };
            return Became::Done(BranchSwitched::OnlyStashed {
                stash,
                left,
                because: NotSwitched::of(why, &said),
            });
        }
    }
    went_there(ways, branch, stash, before)
}

/// What Git did not write, and the hook that a terminal would have started, once it is there.
fn went_there(
    ways: &Ways,
    branch: &str,
    stash: Option<String>,
    before: Result<Uncommitted, String>,
) -> Went {
    let Ways { top, here, to } = ways;
    let (not_written, is_hook_left_out) = side_by_side(
        || {
            if *to == here.head {
                return Some(Vec::new());
            }
            not_written(top, before)
        },
        || Ok::<_, String>(has_checkout_hook(top)),
    );
    Became::Done(BranchSwitched::Switched {
        branch: branch.to_string(),
        stash,
        is_hook_left_out: is_hook_left_out.unwrap_or_default(),
        left_commit: left_commit(top, here),
        not_written,
    })
}

/// Has Git go to the branch, with what it says of an error and where the folder stands if nobody can tell.
fn check_out(turn: &Turn, ways: &Ways, branch: &str) -> (Changed<Option<Here>>, String) {
    let Ways { top, here, to } = ways;
    let now = || Here::read(top).ok();
    if *to == here.head {
        // The same files, so none moves: only the name of what is checked out changes.
        let says = format!("checkout: moving from {} to {branch}", here.revision());
        let branch = format!("refs/heads/{branch}");
        let args = ["symbolic-ref", "-m", &says, "HEAD", &branch];
        return change_and_said(turn, top, &args, now);
    }
    let args = [
        "switch",
        "--quiet",
        "--no-guess",
        "--no-overwrite-ignore",
        branch,
    ];
    change_and_said(turn, top, &args, now)
}

/// The commit left behind that no ref but a stash's has. Where nobody can tell, it is told of.
fn left_commit(top: &Path, left: &Here) -> Option<String> {
    let commit = left.head.as_ref().filter(|_| left.branch.is_none())?;
    let having = ["for-each-ref", "--count=1", "--contains", commit];
    let refs = ["refs/heads", "refs/remotes", "refs/tags"];
    let found = run_git(top, &[&having[..], &refs].concat());
    let is_held = found.is_ok_and(|found| found.success && !found.stdout.trim().is_empty());
    (!is_held).then(|| commit.clone())
}

/// Git ends well also where it could not write a file, which then looks like a change of the person's.
pub(crate) fn not_written(top: &Path, before: Result<Uncommitted, String>) -> Option<Vec<String>> {
    let (before, mut changed) = (before.ok()?, changed_on_disk(top).ok()?);
    changed.retain(|name| !before.changed.contains(name));
    Some(changed)
}

/// What stopped Git, as a second look tells it.
fn why_not(way: &Way, top: &Path) -> Halted {
    let why = require_unlocked(top).and_then(|()| way.still_refused(top));
    why.err()
        .unwrap_or_else(|| BranchActFailure::GitStopped.into())
}

fn refused_for(why: Halted) -> Went {
    match why {
        Halted::Refused(why) => Became::Done(BranchSwitched::Refused { why }),
        Halted::Failed(failure) => Became::NotDone(failure),
    }
}

fn unclear(top: &Path, stash: String) -> Went {
    let here = Here::read(top).ok();
    Became::Done(BranchSwitched::Unclear { stash, here })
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

/// A branch this press makes, which nothing has been committed on.
struct NewBranch<'a> {
    top: &'a Path,
    name: &'a str,
    at: &'a str,
    /// The branch of a remote it follows, as a full ref.
    follows: Option<String>,
    /// What the repository says of a branch of this name already, as a description of an earlier one.
    settings: Vec<(String, String)>,
}

/// The settings of the branch `name`, in their order.
pub(crate) fn branch_settings(top: &Path, name: &str) -> Result<Vec<(String, String)>, String> {
    let section = format!("branch.{name}.");
    let all = run_git(top, &["config", "--local", "--null", "--list"])?;
    let lines = all.stdout.split('\0').filter_map(|it| it.split_once('\n'));
    // The last part of a key holds no dot, and the name may.
    let of_this = lines.filter(|(key, _)| {
        let rest = key.strip_prefix(&section);
        rest.is_some_and(|rest| !rest.contains('.'))
    });
    Ok(of_this
        .map(|(key, value)| (key.into(), value.into()))
        .collect())
}

impl NewBranch<'_> {
    /// Makes it, and has it follow in a second step: where that fails, the branch is known to be the
    /// one made here, and goes again.
    fn is_made(&self, turn: &Turn) -> Option<bool> {
        let make = ["branch", "--quiet", "--no-track", self.name, self.at];
        if !is_made(turn, self.top, &make)? {
            return Some(false);
        }
        let Some(follows) = &self.follows else {
            return Some(true);
        };
        let follows = format!("--set-upstream-to={follows}");
        let follow = ["branch", "--quiet", &follows, self.name];
        match is_made(turn, self.top, &follow) {
            Some(true) => Some(true),
            _ => self.is_unmade(turn).then_some(false),
        }
    }

    /// Takes it away with what it follows, and leaves what was said of its name before. Not so where a
    /// worktree is on it by now, or something was committed on it.
    fn is_unmade(&self, turn: &Turn) -> bool {
        if elsewhere::require_not_open(self.top, self.name).is_err() {
            return false;
        }
        let full = format!("refs/heads/{}", self.name);
        let gone = ["update-ref", "--no-deref", "-d", &full, self.at];
        is_made(turn, self.top, &gone) == Some(true) && self.are_settings_back(turn)
    }

    fn are_settings_back(&self, turn: &Turn) -> bool {
        let is_run = |args: &[&str]| {
            let args = [&["config", "--local"], args].concat();
            is_made(turn, self.top, &args) == Some(true)
        };
        let Ok(now) = branch_settings(self.top, self.name) else {
            return false;
        };
        if now == self.settings {
            return true;
        }
        let section = format!("branch.{}", self.name);
        (now.is_empty() || is_run(&["--remove-section", &section]))
            && self
                .settings
                .iter()
                .all(|(key, value)| is_run(&["--add", key, value]))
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
        | BranchSwitched::Unclear { stash, .. } => Record::default().name("stash", stash),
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
