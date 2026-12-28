//! The way back from a merge that ended well, while it is the last thing that happened to the branch.
//!
//! The files go back as on the way to another branch: Git goes to the commit alone, which writes over
//! no uncommitted text, an ignored file's neither, also where one was written since the look. Only then
//! the branch moves, from the very commit the merge made, and is checked out again without a file
//! moving. `reset --keep` would write over an ignored file. Where Atlas ends in between, a commit is
//! checked out alone and no text is lost.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use git_calls::repo::valid_hash;
use git_calls::runner::run_git;
use git_review::arriving::{ArrivesBy, Arriving};
use granted_vault::AskedVault;
use shown_changes::second_names::SecondNames;

use super::landing::not_written;
use super::looking::require_clear;
use super::taking_back::AsBefore;
use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::require_allowed;
use crate::git_answers::{commit_of, is_made, require_unlocked};
use crate::here::{Here, require_fetched, require_nothing_unfinished, require_unfiltered, top_of};
use crate::operations::{MergeUndo, MergeUndoInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen};
use crate::stashes::putting_aside::between_steps;
use crate::stashes::set_aside::Alone;
use crate::switching::claims_of;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MergeUndone {
    /// The branch is as before the merge, and the files but for `not_written`.
    Undone {
        here: Here,
        /// Files of the merge that Git could not put back or take away, as in a folder it may not change.
        /// They have its text still. `null` where the files could not be looked at.
        not_written: Option<Vec<String>>,
    },
    /// The files are, but for `not_written`, and the branch could not follow: `here` is what is checked
    /// out, and the merge is still on the branch.
    OnlyFiles {
        here: Here,
        /// As in `undone`.
        not_written: Option<Vec<String>>,
    },
    /// Nothing is changed.
    Refused { why: BranchRefusal },
}

pub(crate) struct ToUndo {
    pub(crate) vault: AskedVault,
    pub(crate) branch: String,
    pub(crate) before: String,
    pub(crate) commit: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Undoable {
    top: PathBuf,
    here: Here,
}

/// Read from Git's own log of the branch, so it is the same after a restart.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct LastMerge {
    /// `null` where the last move of the checked-out branch was no merge, or was a Pull.
    pub(crate) merge: Option<MergeToUndo>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MergeToUndo {
    /// As the act that takes it back is asked.
    pub(crate) branch: String,
    pub(crate) before: String,
    pub(crate) commit: String,
    /// Why there is no way back now. `null`: there is one.
    pub(crate) against: Option<BranchRefusal>,
}

pub(crate) fn last_merge(vault: AskedVault) -> Result<LastMerge, BranchActFailure> {
    let read = || -> Result<_, Halted> {
        let top = top_of(&vault)?;
        let Here {
            branch: Some(branch),
            head: Some(commit),
        } = Here::read(&top)?
        else {
            return Ok(None);
        };
        let moves = last_moves(&top, &format!("refs/heads/{branch}"))?;
        Ok(match moves.as_slice() {
            [(now, how), (before, _)]
                if *now == commit
                    && how.starts_with("merge ")
                    && !is_a_pull(&top, &branch, &commit, how)? =>
            {
                Some((top, branch, before.clone(), commit))
            }
            _ => None,
        })
    };
    let found = match read() {
        Ok(found) => found,
        // There is no repository to speak of, or its branch is being changed.
        Err(Halted::Refused(_)) => None,
        Err(Halted::Failed(failure)) => return Err(failure),
    };
    let Some((top, branch, before, commit)) = found else {
        return Ok(LastMerge { merge: None });
    };
    let undo = ToUndo {
        vault,
        branch,
        before,
        commit,
    };
    let against = seen(undo.undoable_at(top))?.err();
    Ok(LastMerge {
        merge: Some(MergeToUndo {
            branch: undo.branch,
            before: undo.before,
            commit: undo.commit,
            against,
        }),
    })
}

/// Whether that merge brought what was fetched. Git's log tells a Pull of Atlas like any other merge of a
/// commit, so its words do: Git names the repository a fetched branch is of. One that only moved the
/// branch on has no words, and stands where the branch it follows does or did.
fn is_a_pull(top: &Path, branch: &str, commit: &str, how: &str) -> Result<bool, String> {
    if how.ends_with(": Fast-forward") {
        let follows = format!("{branch}@{{upstream}}");
        let is_in = ["merge-base", "--is-ancestor", commit, &follows];
        return Ok(run_git(top, &is_in)?.success);
    }
    let subject = run_git(top, &["log", "-1", "--no-walk", "--format=%s", commit])?;
    Ok(subject.stdout.starts_with("Merge ") && subject.stdout.contains("' of "))
}

/// Where the last two moves of the branch `full` went, and how; the last one first.
fn last_moves(top: &Path, full: &str) -> Result<Vec<(String, String)>, String> {
    let log = run_git(top, &["log", "-g", "-2", "--format=%H%x00%gs", full, "--"])?;
    if !log.success {
        return Err("git-command-failed: ".to_string() + log.stderr.trim());
    }
    let parted = log.stdout.lines().filter_map(|line| line.split_once('\0'));
    Ok(parted.map(|(to, how)| (to.into(), how.into())).collect())
}

type Ended = Became<MergeUndone, BranchActFailure>;

impl ToUndo {
    fn of(input: MergeUndoInput) -> Self {
        Self {
            vault: input.vault_path,
            branch: input.branch.as_str().to_string(),
            before: input.before.as_str().to_string(),
            commit: input.commit.as_str().to_string(),
        }
    }

    pub(crate) fn look(&self) -> Result<Seen<Undoable>, BranchActFailure> {
        seen(self.undoable())
    }

    fn undoable(&self) -> Result<Undoable, Halted> {
        self.undoable_at(top_of(&self.vault)?)
    }

    fn undoable_at(&self, top: PathBuf) -> Result<Undoable, Halted> {
        let here = Here::read(&top)?;
        let merged = Here {
            branch: Some(self.branch.clone()),
            head: Some(self.commit.clone()),
        };
        if here != merged {
            return Err(BranchRefusal::Moved { now: here }.into());
        }
        require_nothing_unfinished(&top)?;
        require_allowed(&self.branch)?;
        self.require_last(&top)?;
        self.require_unknown_to_remotes(&top)?;
        require_unfiltered(&top, &["HEAD", &self.before], &[])?;
        let arriving = Arriving::between(&top, "HEAD", &self.before, ArrivesBy::Switch)?;
        require_fetched(&top, &arriving)?;
        require_clear(&top, &arriving, &[])?;
        Ok(Undoable { top, here })
    }

    fn full_name(&self) -> String {
        format!("refs/heads/{}", self.branch)
    }

    /// Refuses unless the last move of the branch, by Git's own log of it, was a merge from `before`.
    fn require_last(&self, top: &Path) -> Result<(), Halted> {
        let is_last = match last_moves(top, &self.full_name())?.as_slice() {
            [(to, how), (earlier, _)] => {
                *to == self.commit && how.starts_with("merge ") && *earlier == self.before
            }
            _ => false,
        };
        let is_known = valid_hash(&self.before) && commit_of(top, &self.before)?.is_some();
        if is_last && is_known {
            return Ok(());
        }
        Err(BranchRefusal::NotTheLast.into())
    }

    /// Refuses where a remote has what the merge did, as far as this computer knows. A merge commit is
    /// new, so whichever branch of a remote holds it had it sent. A branch that only moved on got a
    /// commit others may hold: it counts where the remote's branch of the same name has it, or the one
    /// this follows.
    fn require_unknown_to_remotes(&self, top: &Path) -> Result<(), Halted> {
        let printed = |args: &[&str]| {
            let out = run_git(top, args)?;
            if out.success {
                Ok(out.stdout)
            } else {
                Err("git-command-failed: ".to_string() + out.stderr.trim())
            }
        };
        let having = ["for-each-ref", "--format=%(refname)", "--contains"];
        let holding = printed(&[&having[..], &[&self.commit, "refs/remotes"]].concat())?;
        let parents = printed(&["log", "-1", "--no-walk", "--format=%P", &self.commit])?;
        let is_new = parents.split_whitespace().next() == Some(&self.before)
            && parents.split_whitespace().count() > 1;
        let follows = [
            "for-each-ref",
            "--format=%(upstream)%00%(push)",
            &self.full_name(),
        ];
        let follows = printed(&follows)?;
        let own: Vec<&str> = follows.trim_end().split('\0').collect();
        let same_name = format!("/{}", self.branch);
        let holds_it = holding.lines().find_map(|name| {
            let short = name.strip_prefix("refs/remotes/")?;
            let counts = is_new || own.contains(&name) || short.ends_with(&same_name);
            counts.then(|| short.to_string())
        });
        match holds_it {
            Some(on) => Err(BranchRefusal::KnownOnRemote { on }.into()),
            None => Ok(()),
        }
    }

    pub(crate) fn undo(&self, turn: &Turn, undoable: &Undoable) -> Ended {
        let Undoable { top, here } = undoable;
        let refused = |why| match why {
            Halted::Refused(why) => Became::Done(MergeUndone::Refused { why }),
            Halted::Failed(failure) => Became::NotDone(failure),
        };
        let _alone = match Alone::for_press(top) {
            Ok(alone) => alone,
            Err(failure) => return Became::NotDone(failure),
        };
        if let Err(why) = require_unlocked(top) {
            return refused(why);
        }
        let before = match AsBefore::read(top) {
            Ok(before) => before,
            Err(error) => return Became::NotDone(BranchActFailure::of(&error)),
        };
        // For what Git cannot take away: the next look tells it from the person's work by it.
        let Ok(Ok(mut note)) = SecondNames::of(top, Vec::new(), false) else {
            return Became::NotDone(BranchActFailure::GitStopped);
        };
        if let Err(error) = note.note_brought(&[&self.commit]) {
            note.close();
            return Became::NotDone(BranchActFailure::of(&error));
        }
        let go = ["switch", "--quiet", "--detach", "--no-overwrite-ignore"];
        let went = is_made(turn, top, &[&go[..], &[&self.before]].concat());
        let there = Here {
            branch: None,
            head: Some(self.before.clone()),
        };
        let now = Here::read(top).ok();
        if now.as_ref() == Some(here) && went != Some(true) {
            let is_untouched = before.differing(top, false).is_ok_and(|it| it.is_empty());
            if !is_untouched {
                return Became::Unknown;
            }
            note.close();
            let why = require_unlocked(top).and_then(|()| self.undoable_at(top.clone()).map(drop));
            return refused(
                why.err()
                    .unwrap_or_else(|| BranchActFailure::GitStopped.into()),
            );
        }
        if now.as_ref() != Some(&there) {
            return Became::Unknown;
        }
        between_steps(top);
        // From the commit of the merge, and from no other.
        let full = self.full_name();
        let says = "reset: a merge taken back";
        let move_back = ["update-ref", "-m", says, &full, &self.before, &self.commit];
        let _ = is_made(turn, top, &move_back);
        between_steps(top);
        // Somebody may have gone on from there, and that is where they are.
        let is_still_there = Here::read(top).ok().as_ref() == Some(&there);
        if is_still_there && commit_of(top, &full) == Ok(Some(self.before.clone())) {
            let _ = is_made(turn, top, &["symbolic-ref", "-m", says, "HEAD", &full]);
        }
        let not_written = not_written(top, &before.uncommitted, &self.commit, &self.before);
        if not_written.as_ref().is_some_and(Vec::is_empty) {
            note.close();
        } else {
            note.close_but_brought();
        }
        match Here::read(top) {
            Ok(here) if here.branch.as_ref() == Some(&self.branch) => {
                Became::Done(MergeUndone::Undone { here, not_written })
            }
            Ok(here) => Became::Done(MergeUndone::OnlyFiles { here, not_written }),
            Err(_) => Became::Unknown,
        }
    }
}

impl Performs<MergeUndo> for BranchActs {
    type Target = ToUndo;
    type Seen = Seen<Undoable>;

    fn offer(&self, input: MergeUndoInput, _: &Budget) -> OfferOf<MergeUndo, Self> {
        let undo = ToUndo::of(input);
        let looked = undo.look().map_err(Halt::Refused)?;
        Ok(offered(undo, looked))
    }

    fn look(&self, undo: &ToUndo) -> Result<Seen<Undoable>, BranchActFailure> {
        undo.look()
    }

    fn recorded(undo: &ToUndo, undoable: &Seen<Undoable>) -> Record {
        let record = Record::default()
            .name("branch", &undo.branch)
            .name("commit", &undo.commit)
            .name("before", &undo.before);
        match undoable {
            Ok(undoable) => record.in_repository(&undoable.top),
            Err(_) => record,
        }
    }

    fn perform(&self, cleared: Cleared<'_, ToUndo, Seen<Undoable>>) -> Ended {
        match cleared.seen() {
            Ok(undoable) => cleared.target().undo(cleared.turn(), undoable),
            Err(why) => Became::Done(MergeUndone::Refused { why: why.clone() }),
        }
    }

    fn word(did: &MergeUndone) -> &'static str {
        match did {
            MergeUndone::Undone { .. } => "done",
            MergeUndone::OnlyFiles { .. } => "only-files",
            MergeUndone::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(ToUndo, Seen<Undoable>)]) -> Vec<Claim> {
        let undoable = targets
            .first()
            .and_then(|(_, undoable)| undoable.as_ref().ok());
        claims_of(undoable.map(|undoable| undoable.top.as_path()))
    }
}
