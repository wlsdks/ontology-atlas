//! The names of branches deleted that the default branch has every commit of. Git changes them all in one
//! transaction or none, each only while it stands where it was judged; no file, index or `HEAD` changes.
//! The settings of a name stay, so that one made again follows what it followed.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::base_line::base_line;
use git_calls::branch_checkout::branches_in_use;
use git_calls::runner::{run_git, run_git_with_input, run_git_write_with_input};
use granted_vault::AskedVault;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::is_allowed;
use crate::here::top_of;
use crate::operations::{BranchAsShown, BranchesDelete, BranchesDeleteInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen};
use crate::switching::claims_of;

pub(crate) mod restoring;
#[cfg(test)]
mod tests;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchesDeleted {
    /// `branches_restore` makes `deleted` again.
    Deleted {
        deleted: Vec<BranchTip>,
        left: Vec<LeftBranch>,
    },
    Refused {
        why: BranchRefusal,
    },
}

/// A local branch and the full hash of its newest commit.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchTip {
    pub(crate) name: String,
    pub(crate) hash: String,
}

impl BranchTip {
    fn of(shown: &BranchAsShown) -> Self {
        Self {
            name: shown.name.as_str().to_string(),
            hash: shown.hash.as_str().to_string(),
        }
    }

    fn reference(&self) -> String {
        format!("refs/heads/{}", self.name)
    }

    /// For the act log, which cuts a long text at its end.
    fn said(&self) -> String {
        format!("{} {}", self.hash, self.name)
    }
}

/// One that stands where it stood.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftBranch {
    name: String,
    because: NotDeleted,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum NotDeleted {
    /// It is not at the commit the person saw.
    Moved,
    /// A checkout has it, or a rebase there will give it back. `folder` is in full.
    OpenIn {
        folder: String,
    },
    /// The default branch lacks commits of it.
    NotMerged,
    /// The default branch itself, a name that stands for another ref, or one Atlas could not make again.
    Reserved,
    Gone,
}

/// Which ones, as the person ticked them.
pub(crate) struct Branches {
    vault: AskedVault,
    asked: Vec<BranchTip>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Judged {
    top: PathBuf,
    goes: Vec<BranchTip>,
    left: Vec<LeftBranch>,
}

impl Branches {
    pub(crate) fn new(vault: AskedVault, asked: Vec<BranchTip>) -> Self {
        Self { vault, asked }
    }

    fn judge(&self) -> Result<Judged, Halted> {
        let top = top_of(&self.vault)?;
        let tips = Tip::all(&top)?;
        let in_use = branches_in_use(&top).map_err(|_| BranchActFailure::GitStopped)?;
        let base = base_line(&|args: &[&str]| {
            let out = run_git(&top, args).ok().filter(|out| out.success)?;
            Some(out.stdout)
        });
        let found = self.asked.iter().filter_map(|asked| tips.get(&asked.name));
        let unmerged = match &base {
            Some(base) => Some(not_in(&top, &base.reference, found.map(|tip| &*tip.hash))?),
            None => None,
        };
        let why_not = |asked: &BranchTip| {
            let Some(tip) = tips.get(&asked.name) else {
                return Some(NotDeleted::Gone);
            };
            let is_base = base.as_ref().is_some_and(|base| base.branch == asked.name);
            if let Some(folder) = in_use.get(&asked.name) {
                let folder = folder.to_string_lossy().into_owned();
                Some(NotDeleted::OpenIn { folder })
            } else if is_base || tip.is_alias || !is_allowed(&asked.name) {
                Some(NotDeleted::Reserved)
            } else if tip.hash != asked.hash {
                Some(NotDeleted::Moved)
            } else if unmerged.as_ref().is_none_or(|not| not.contains(&tip.hash)) {
                Some(NotDeleted::NotMerged)
            } else {
                None
            }
        };
        let (mut goes, mut left) = (Vec::new(), Vec::new());
        for asked in &self.asked {
            match why_not(asked) {
                None => goes.push(asked.clone()),
                Some(because) => left.push(LeftBranch {
                    name: asked.name.clone(),
                    because,
                }),
            }
        }
        Ok(Judged { top, goes, left })
    }

    /// One that moved since is judged again, and the others go without it.
    fn delete(&self, turn: &Turn, judged: &Judged) -> Became<BranchesDeleted, BranchActFailure> {
        let mut judged = judged.clone();
        for _ in 0..TRIES {
            match changed_at_once(turn, &judged.top, &judged.goes, "delete") {
                AtOnce::All => return Became::Done(judged.ended(turn)),
                AtOnce::Unknown => return Became::Unknown,
                AtOnce::Nothing => {}
            }
            match self.judge() {
                Ok(now) if now != judged => judged = now,
                Ok(_) => break,
                Err(Halted::Refused(why)) => {
                    return Became::Done(BranchesDeleted::Refused { why });
                }
                Err(Halted::Failed(failure)) => return Became::NotDone(failure),
            }
        }
        Became::NotDone(BranchActFailure::GitStopped)
    }
}

impl Judged {
    /// Git itself asks no worktree before it deletes a ref: one that another program checked out
    /// meanwhile is made again.
    fn ended(self, turn: &Turn) -> BranchesDeleted {
        let Self {
            top,
            goes,
            mut left,
        } = self;
        let in_use = branches_in_use(&top).unwrap_or_default();
        let (taken, deleted): (Vec<_>, Vec<_>) =
            (goes.into_iter()).partition(|tip| in_use.contains_key(&tip.name));
        if changed_at_once(turn, &top, &taken, "create") != AtOnce::All {
            let deleted = [deleted, taken].concat();
            return BranchesDeleted::Deleted { deleted, left };
        }
        left.extend(taken.into_iter().filter_map(|tip| {
            let folder = in_use.get(&tip.name)?.to_string_lossy().into_owned();
            Some(LeftBranch {
                name: tip.name,
                because: NotDeleted::OpenIn { folder },
            })
        }));
        BranchesDeleted::Deleted { deleted, left }
    }
}

/// How often the branches are judged again, because one moved in between.
const TRIES: usize = 5;

struct Tip {
    hash: String,
    /// It stands for another ref.
    is_alias: bool,
}

impl Tip {
    /// Every local branch by its name. It asks for no object, so that one which is gone hides no other.
    fn all(top: &Path) -> Result<HashMap<String, Self>, Halted> {
        let format = "--format=%(objectname)%00%(symref)%00%(refname)";
        let listed = run_git(top, &["for-each-ref", format, "refs/heads/"])?;
        if !listed.success {
            return Err(BranchActFailure::GitStopped.into());
        }
        let tip = |line: &str| {
            let mut fields = line.split('\0');
            let tip = Self {
                hash: fields.next()?.to_string(),
                is_alias: !fields.next()?.is_empty(),
            };
            let name = fields.next()?.strip_prefix("refs/heads/")?;
            // A name in no UTF-8 would be another one in Git's hands.
            (!name.contains(char::REPLACEMENT_CHARACTER)).then(|| (name.to_string(), tip))
        };
        Ok(listed.stdout.lines().filter_map(tip).collect())
    }
}

/// Of `tips` those that `reference` does not reach, among other commits it lacks: Git prints each tip it
/// walks from, and walks from none that `reference` has.
fn not_in<'a>(
    top: &Path,
    reference: &str,
    tips: impl Iterator<Item = &'a str>,
) -> Result<HashSet<String>, Halted> {
    let asked: String = std::iter::once(format!("^{reference}\n"))
        .chain(tips.map(|tip| format!("{tip}\n")))
        .collect();
    let out = run_git_with_input(top, &["rev-list", "--stdin"], asked.as_bytes())?;
    if !out.success() {
        return Err(BranchActFailure::GitStopped.into());
    }
    Ok(out.stdout_text().lines().map(str::to_string).collect())
}

#[derive(Debug, PartialEq, Eq)]
enum AtOnce {
    All,
    Nothing,
    Unknown,
}

/// `verb` is `delete`, which each tip has to stand at its hash for, or `create`, which no ref may have the
/// name of one for. Git makes all of these changes or none.
fn changed_at_once(turn: &Turn, top: &Path, tips: &[BranchTip], verb: &str) -> AtOnce {
    if tips.is_empty() {
        return AtOnce::All;
    }
    let changes: String = tips
        .iter()
        .map(|tip| format!("{verb} {}\0{}\0", tip.reference(), tip.hash))
        .collect();
    let args = ["update-ref", "--no-deref", "-z", "--stdin"];
    match run_git_write_with_input(turn, top, &args, changes.as_bytes()) {
        Ok(out) if out.success() => return AtOnce::All,
        Ok(out) if out.code.is_some() => return AtOnce::Nothing,
        _ => {}
    }
    // It was ended on the way or never began.
    let Ok(now) = Tip::all(top) else {
        return AtOnce::Unknown;
    };
    let stands = |tip: &&BranchTip| now.get(&tip.name).is_some_and(|now| now.hash == tip.hash);
    let standing = tips.iter().filter(stands).count();
    let (before, after) = match verb {
        "delete" => (tips.len(), 0),
        _ => (0, tips.len()),
    };
    if standing == after {
        AtOnce::All
    } else if standing == before {
        AtOnce::Nothing
    } else {
        AtOnce::Unknown
    }
}

fn shown_as(branches: &[BranchAsShown]) -> Vec<BranchTip> {
    branches.iter().map(BranchTip::of).collect()
}

fn recorded_in(top: &Path, tips: &[BranchTip]) -> Record {
    let record = Record::default().in_repository(top);
    (tips.iter()).fold(record, |record, tip| record.name("branch", &tip.said()))
}

impl Performs<BranchesDelete> for BranchActs {
    type Target = Branches;
    type Seen = Seen<Judged>;

    fn offer(&self, input: BranchesDeleteInput, _: &Budget) -> OfferOf<BranchesDelete, Self> {
        let branches = Branches::new(input.vault_path, shown_as(input.branches.as_slice()));
        let looked = seen(branches.judge()).map_err(Halt::Refused)?;
        Ok(offered(branches, looked))
    }

    fn look(&self, branches: &Branches) -> Result<Self::Seen, BranchActFailure> {
        seen(branches.judge())
    }

    fn recorded(_: &Branches, judged: &Self::Seen) -> Record {
        judged
            .as_ref()
            .map_or_default(|judged| recorded_in(&judged.top, &judged.goes))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Branches, Self::Seen>,
    ) -> Became<BranchesDeleted, BranchActFailure> {
        match cleared.seen() {
            Ok(judged) => cleared.target().delete(cleared.turn(), judged),
            Err(why) => Became::Done(BranchesDeleted::Refused { why: why.clone() }),
        }
    }

    fn word(did: &BranchesDeleted) -> &'static str {
        match did {
            BranchesDeleted::Deleted { left, .. } if left.is_empty() => "done",
            BranchesDeleted::Deleted { .. } => "done-and-left",
            BranchesDeleted::Refused { .. } => "refused",
        }
    }

    fn recorded_after(did: &BranchesDeleted) -> Record {
        let BranchesDeleted::Deleted { left, .. } = did else {
            return Record::default();
        };
        (left.iter()).fold(Record::default(), |record, left| {
            record.name("left", &left.name)
        })
    }

    fn claims(targets: &[(Branches, Self::Seen)]) -> Vec<Claim> {
        let judged = targets.first().and_then(|(_, judged)| judged.as_ref().ok());
        claims_of(judged.map(|judged| judged.top.as_path()))
    }
}
