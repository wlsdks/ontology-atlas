//! The names of branches deleted that the default branch has every commit of. Git changes them all in one
//! transaction or none, each only while it stands where it was judged; no file, index or `HEAD` changes.
//! The settings of a name stay, so that one made again follows what it followed.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::base_line::base_line;
use git_calls::branch_checkout::branches_in_use;
use git_calls::runner::{run_git, run_git_on_true_history, run_git_write_with_input};
use git_calls::worktree_places::common_dir;
use granted_vault::AskedVault;
use shown_changes::held_files::RefNames;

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
    /// The default branch itself, a name that stands for another ref or shares its file with another
    /// branch, or one Atlas could not make again at a commit that is here.
    Reserved,
    /// Git's own lock file is beside it: another program changes it, or stopped while it did.
    Locked,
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
    /// What the default branch was measured at.
    base: Option<Base>,
    goes: Vec<BranchTip>,
    left: Vec<LeftBranch>,
}

/// A full reference and the hash it stood at.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Base {
    reference: String,
    hash: String,
}

impl Branches {
    pub(crate) fn new(vault: AskedVault, asked: Vec<BranchTip>) -> Self {
        Self { vault, asked }
    }

    fn judge(&self) -> Result<Judged, Halted> {
        let top = top_of(&self.vault)?;
        let tips = Tip::all(&top)?;
        let compared = RefNames::of(&top);
        let in_use = in_use_by_form(&top, compared).map_err(|_| BranchActFailure::GitStopped)?;
        let mut sharing: HashMap<String, usize> = HashMap::new();
        for name in tips.keys() {
            *sharing.entry(compared.form(name)).or_default() += 1;
        }
        let default = base_line(&|args: &[&str]| {
            let out = run_git(&top, args).ok().filter(|out| out.success)?;
            Some(out.stdout)
        });
        let found = self.asked.iter().filter_map(|asked| tips.get(&asked.name));
        let commits = commits_among(&top, found.map(|tip| &*tip.hash))?;
        let default_form = (default.as_ref()).map(|default| compared.form(&default.branch));
        let base = default.and_then(|default| {
            Some(Base {
                hash: default.tip()?.to_string(),
                reference: default.reference,
            })
        });
        let unmerged = match &base {
            Some(base) => Some(not_in(&top, &base.hash, &commits)?),
            None => None,
        };
        let why_not = |asked: &BranchTip| {
            let Some(tip) = tips.get(&asked.name) else {
                return Some(NotDeleted::Gone);
            };
            let form = compared.form(&asked.name);
            let is_default = default_form.as_ref() == Some(&form);
            let shares_file = sharing.get(&form).is_some_and(|all| *all > 1);
            if let Some(folder) = in_use.get(&form) {
                let folder = folder.to_string_lossy().into_owned();
                Some(NotDeleted::OpenIn { folder })
            } else if is_default || shares_file || tip.is_alias || !is_allowed(&asked.name) {
                Some(NotDeleted::Reserved)
            } else if tip.hash != asked.hash {
                Some(NotDeleted::Moved)
            } else if !commits.contains(&tip.hash) {
                Some(NotDeleted::Reserved)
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
        Ok(Judged {
            top,
            base,
            goes,
            left,
        })
    }

    /// What moved since is judged again, and one that is locked stays while the others go.
    fn delete(&self, turn: &Turn, judged: &Judged) -> Became<BranchesDeleted, BranchActFailure> {
        let mut judged = judged.clone();
        for _ in 0..TRIES {
            match changed_at_once(
                turn,
                &judged.top,
                &judged.goes,
                Change::Delete(judged.base.as_ref()),
            ) {
                AtOnce::All => return Became::Done(judged.ended(turn)),
                AtOnce::Unknown => return Became::Unknown,
                AtOnce::Nothing => {}
            }
            match self.judge() {
                Ok(now) if now != judged => judged = now,
                Ok(now) => {
                    judged = now.without_locked();
                    if judged == now {
                        break;
                    }
                }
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
    fn without_locked(&self) -> Self {
        let mut judged = self.clone();
        let Some(common) = common_dir(&self.top) else {
            return judged;
        };
        let is_locked = |tip: &BranchTip| common.join(format!("{}.lock", tip.reference())).exists();
        let locked = judged.goes.extract_if(.., |tip| is_locked(tip));
        judged.left.extend(locked.map(|tip| LeftBranch {
            name: tip.name,
            because: NotDeleted::Locked,
        }));
        judged
    }

    /// Git itself asks no worktree before it deletes a ref: one that another program checked out
    /// meanwhile is made again.
    fn ended(self, turn: &Turn) -> BranchesDeleted {
        let Self {
            top,
            goes,
            mut left,
            ..
        } = self;
        let compared = RefNames::of(&top);
        let in_use = in_use_by_form(&top, compared).unwrap_or_default();
        let (taken, deleted): (Vec<_>, Vec<_>) =
            (goes.into_iter()).partition(|tip| in_use.contains_key(&compared.form(&tip.name)));
        if changed_at_once(turn, &top, &taken, Change::Create) != AtOnce::All {
            let deleted = [deleted, taken].concat();
            return BranchesDeleted::Deleted { deleted, left };
        }
        left.extend(taken.into_iter().filter_map(|tip| {
            let folder = in_use
                .get(&compared.form(&tip.name))?
                .to_string_lossy()
                .into_owned();
            Some(LeftBranch {
                name: tip.name,
                because: NotDeleted::OpenIn { folder },
            })
        }));
        BranchesDeleted::Deleted { deleted, left }
    }
}

fn in_use_by_form(top: &Path, compared: RefNames) -> Result<HashMap<String, PathBuf>, String> {
    let in_use = branches_in_use(top)?.into_iter();
    Ok(in_use
        .map(|(name, folder)| (compared.form(&name), folder))
        .collect())
}

/// How often the branches are judged again, because something moved in between.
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

/// Those of `hashes` that name a commit which is here. A branch can hold a tag's hash, or one that is gone.
fn commits_among<'a>(
    top: &Path,
    hashes: impl Iterator<Item = &'a str>,
) -> Result<HashSet<String>, Halted> {
    let asked: String = hashes.map(|hash| format!("{hash}\n")).collect();
    let args = ["cat-file", "--batch-check=%(objectname) %(objecttype)"];
    let told = run_git_on_true_history(top, &args, asked.as_bytes())?;
    if !told.success() {
        return Err(BranchActFailure::GitStopped.into());
    }
    let told = told.stdout_text();
    let commits = told.lines().filter_map(|row| row.strip_suffix(" commit"));
    Ok(commits.map(str::to_string).collect())
}

/// Of `tips` those that `base` does not reach, among other commits it lacks: Git prints each tip it walks
/// from, and walks from none that `base` has.
fn not_in(top: &Path, base: &str, tips: &HashSet<String>) -> Result<HashSet<String>, Halted> {
    let asked: String = std::iter::once(format!("^{base}\n"))
        .chain(tips.iter().map(|tip| format!("{tip}\n")))
        .collect();
    let out = run_git_on_true_history(top, &["rev-list", "--stdin"], asked.as_bytes())?;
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

#[derive(Debug, Clone, Copy)]
enum Change<'a> {
    /// Each tip has to stand at its hash, and the default branch where it was measured.
    Delete(Option<&'a Base>),
    /// No ref may have the name of one.
    Create,
}

/// Git makes all of these changes or none.
fn changed_at_once(turn: &Turn, top: &Path, tips: &[BranchTip], change: Change<'_>) -> AtOnce {
    if tips.is_empty() {
        return AtOnce::All;
    }
    let (verb, base) = match change {
        Change::Delete(base) => ("delete", base),
        Change::Create => ("create", None),
    };
    let stays = base.map(|base| format!("verify {}\0{}\0", base.reference, base.hash));
    let tip = |tip: &BranchTip| format!("{verb} {}\0{}\0", tip.reference(), tip.hash);
    let changes: String = stays.into_iter().chain(tips.iter().map(tip)).collect();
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
    let (before, after) = match change {
        Change::Delete(_) => (tips.len(), 0),
        Change::Create => (0, tips.len()),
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
