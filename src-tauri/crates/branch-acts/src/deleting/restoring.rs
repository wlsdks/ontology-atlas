//! Deleted branches made again at the commits they stood at.

use std::path::PathBuf;

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::repo::valid_hash;

use super::{
    AtOnce, BranchTip, Branches, Change, TRIES, changed_at_once, commits_among, recorded_in,
    shown_as,
};
use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::{TakenNames, is_allowed};
use crate::here::top_of;
use crate::operations::{BranchesRestore, BranchesRestoreInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen};
use crate::switching::claims_of;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchesRestored {
    Restored {
        /// Their names.
        restored: Vec<String>,
        left: Vec<NotBack>,
    },
    Refused {
        why: BranchRefusal,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NotBack {
    pub(super) name: String,
    pub(super) because: NotRestored,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotRestored {
    /// A branch has the name by now, or leaves no room for it.
    NameTaken,
    /// Git has thrown its commit away since.
    CommitGone,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Restorable {
    top: PathBuf,
    comes: Vec<BranchTip>,
    left: Vec<NotBack>,
}

impl Branches {
    pub(super) fn restorable(&self) -> Result<Restorable, Halted> {
        let top = top_of(&self.vault)?;
        let taken = TakenNames::read(&top)?;
        let hashes = self.asked.iter().map(|tip| &*tip.hash);
        let commits = commits_among(&top, hashes.filter(|hash| valid_hash(hash)))?;
        let (mut comes, mut left) = (Vec::new(), Vec::new());
        for tip in self.asked.iter().cloned() {
            let because = if !is_allowed(&tip.name) || taken.by(&tip.name).is_some() {
                NotRestored::NameTaken
            } else if !commits.contains(&tip.hash) {
                NotRestored::CommitGone
            } else {
                comes.push(tip);
                continue;
            };
            left.push(NotBack {
                name: tip.name,
                because,
            });
        }
        Ok(Restorable { top, comes, left })
    }

    pub(super) fn restore(
        &self,
        turn: &Turn,
        restorable: &Restorable,
    ) -> Became<BranchesRestored, BranchActFailure> {
        let mut restorable = restorable.clone();
        for _ in 0..TRIES {
            match changed_at_once(turn, &restorable.top, &restorable.comes, Change::Create) {
                AtOnce::All => {
                    let Restorable { comes, left, .. } = restorable;
                    let restored = comes.into_iter().map(|tip| tip.name).collect();
                    return Became::Done(BranchesRestored::Restored { restored, left });
                }
                AtOnce::Unknown => return Became::Unknown,
                AtOnce::Nothing => {}
            }
            match self.restorable() {
                Ok(now) if now != restorable => restorable = now,
                Ok(_) => break,
                Err(Halted::Refused(why)) => {
                    return Became::Done(BranchesRestored::Refused { why });
                }
                Err(Halted::Failed(failure)) => return Became::NotDone(failure),
            }
        }
        Became::NotDone(BranchActFailure::GitStopped)
    }
}

impl Performs<BranchesRestore> for BranchActs {
    type Target = Branches;
    type Seen = Seen<Restorable>;

    fn offer(&self, input: BranchesRestoreInput, _: &Budget) -> OfferOf<BranchesRestore, Self> {
        let branches = Branches::new(input.vault_path, shown_as(input.branches.as_slice()));
        let looked = seen(branches.restorable()).map_err(Halt::Refused)?;
        Ok(offered(branches, looked))
    }

    fn look(&self, branches: &Branches) -> Result<Self::Seen, BranchActFailure> {
        seen(branches.restorable())
    }

    fn recorded(_: &Branches, restorable: &Self::Seen) -> Record {
        restorable
            .as_ref()
            .map_or_default(|restorable| recorded_in(&restorable.top, &restorable.comes))
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Branches, Self::Seen>,
    ) -> Became<BranchesRestored, BranchActFailure> {
        match cleared.seen() {
            Ok(restorable) => cleared.target().restore(cleared.turn(), restorable),
            Err(why) => Became::Done(BranchesRestored::Refused { why: why.clone() }),
        }
    }

    fn word(did: &BranchesRestored) -> &'static str {
        match did {
            BranchesRestored::Restored { left, .. } if left.is_empty() => "done",
            BranchesRestored::Restored { .. } => "done-and-left",
            BranchesRestored::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(Branches, Self::Seen)]) -> Vec<Claim> {
        let restorable = targets.first().and_then(|(_, read)| read.as_ref().ok());
        claims_of(restorable.map(|restorable| restorable.top.as_path()))
    }
}
