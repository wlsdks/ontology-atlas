//! Another name for a local branch. Git moves the ref with its log, its settings and the `HEAD` of this
//! checkout; no commit, file or index changes, and no remote hears of it.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Halt, wire};
use confined_files::is_same_folder;
use git_calls::branch_checkout::branches_in_use;
use git_calls::changed::Changed;
use git_calls::runner::run_git;
use granted_vault::AskedVault;
use vault_document::nfc;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::branch_names::{TakenNames, require_allowed};
use crate::git_answers::{change, commit_of, is_made, require_unlocked_settings};
use crate::here::{require_nothing_unfinished, top_of};
use crate::operations::{BranchRename, BranchRenameInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen};
use crate::switching::{branch_settings, claims_of};

#[cfg(test)]
mod tests;

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchRenamed {
    Renamed {
        branch: String,
        /// What it was called.
        before: String,
        /// The remote whose branch of the earlier name it no longer follows, as Push sends only to
        /// one of the same name.
        unfollowed: Option<String>,
    },
    Refused {
        why: BranchRefusal,
    },
}

pub(crate) struct ToRename {
    vault: AskedVault,
    branch: String,
    name: String,
    follow: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Renameable {
    top: PathBuf,
    /// The commit it stands at.
    tip: String,
    /// The two names differ in their letters' case alone, on a disk that takes them for one file.
    shares_its_file: bool,
    /// `HEAD` of this checkout names it as it was typed, which Git would not take along.
    here_in_other_letters: bool,
    /// The remote whose branch of this very name it follows.
    followed: Option<String>,
    /// Never an address the page named: one of the repository's own remotes.
    follow: Option<String>,
}

impl ToRename {
    fn new(vault: AskedVault, branch: &str, name: &str, follow: Option<&str>) -> Self {
        Self {
            vault,
            branch: branch.to_string(),
            // One spelling on every disk, as of a new branch.
            name: nfc(name).into_owned(),
            follow: follow.map(str::to_string),
        }
    }

    fn read(&self) -> Result<Renameable, Halted> {
        let top = top_of(&self.vault)?;
        let branch = || self.branch.clone();
        require_allowed(&self.branch)?;
        require_allowed(&self.name)?;
        let tip = commit_of(&top, &reference(&self.branch))?;
        let tip = tip.ok_or_else(|| BranchRefusal::BranchGone { branch: branch() })?;
        if self.name == self.branch {
            return Err(BranchRefusal::NameTaken { branch: branch() }.into());
        }
        let taken = TakenNames::read(&top)?;
        if let Some(other) = taken.by_another(&self.name, &self.branch) {
            let branch = other.to_string();
            return Err(BranchRefusal::NameTaken { branch }.into());
        }
        if let Some(other) = taken.in_folder_of_other_letters(&self.name, &self.branch) {
            let branch = other.to_string();
            return Err(BranchRefusal::NameTaken { branch }.into());
        }
        let here_as = self.name_here(&top, &taken)?;
        // An unfinished rebase here gives the branch back by the name it noted.
        if here_as.is_some() {
            require_nothing_unfinished(&top)?;
        }
        require_unlocked_settings(&top)?;
        Ok(Renameable {
            tip,
            followed: followed_by_name(&top, &self.branch)?,
            here_in_other_letters: here_as.is_some_and(|name| name != self.branch),
            follow: match &self.follow {
                Some(remote) if is_remote(&top, remote)? => Some(remote.clone()),
                _ => None,
            },
            shares_its_file: taken.is_one_file(&self.name, &self.branch),
            top,
        })
    }

    /// How `HEAD` of this checkout spells the branch, where it has it. Refused where another one has it.
    fn name_here(&self, top: &Path, taken: &TakenNames) -> Result<Option<String>, Halted> {
        let wanted = taken.form(&self.branch);
        let in_use = branches_in_use(top).map_err(|_| BranchActFailure::GitStopped)?;
        let having = in_use.into_iter();
        let mut having = having.filter(|(name, _)| taken.form(name) == wanted);
        let mut here = None;
        having.try_for_each(|(name, folder)| {
            if is_same_folder(&folder, top) {
                here = Some(name);
                return Ok(());
            }
            Err(BranchRefusal::OpenElsewhere {
                branch: self.branch.clone(),
                folder: folder.to_string_lossy().into_owned(),
            })
        })?;
        Ok(here)
    }

    fn rename(
        &self,
        turn: &Turn,
        renameable: &Renameable,
    ) -> Became<BranchRenamed, BranchActFailure> {
        let Renameable {
            top,
            shares_its_file,
            ..
        } = renameable;
        let Ok(left_behind) = branch_settings(top, &self.name) else {
            return Became::NotDone(BranchActFailure::GitStopped);
        };
        // An earlier branch of the new name left them, and Git would add to them.
        let section = format!("branch.{}", self.name);
        let clears = ["config", "--local", "--remove-section", &section];
        if !left_behind.is_empty() && !shares_its_file {
            match is_made(turn, top, &clears) {
                Some(true) => {}
                Some(false) => return Became::NotDone(BranchActFailure::GitStopped),
                None => return Became::Unknown,
            }
        }
        // The same branch still, so `HEAD` names no other one should this be cut off.
        let own = reference(&self.branch);
        let respells = ["symbolic-ref", "HEAD", &own];
        if renameable.here_in_other_letters && is_made(turn, top, &respells) != Some(true) {
            return Became::NotDone(BranchActFailure::GitStopped);
        }
        // Forced, Git writes over the file both names share, which no third branch can have.
        let way = if *shares_its_file { "-M" } else { "-m" };
        let args = ["branch", way, &self.branch, &self.name];
        if let Changed::Done = change(turn, top, &args, || ()) {
            // A folder left on the disk in other letters would have given it those.
            if !TakenNames::read(top).is_ok_and(|taken| taken.has(&self.name)) {
                return Became::Unknown;
            }
            return Became::Done(BranchRenamed::Renamed {
                branch: self.name.clone(),
                before: self.branch.clone(),
                unfollowed: self.follow_by_name(turn, renameable),
            });
        }
        if !self.is_as_it_was(renameable) {
            return Became::Unknown;
        }
        let is_back = left_behind.iter().all(|(key, value)| {
            let adds = ["config", "--local", "--add", key, value];
            *shares_its_file || is_made(turn, top, &adds) == Some(true)
        });
        match self.read() {
            _ if !is_back => Became::Unknown,
            Err(Halted::Refused(why)) => Became::Done(BranchRenamed::Refused { why }),
            Err(Halted::Failed(failure)) => Became::NotDone(failure),
            Ok(_) => Became::NotDone(BranchActFailure::GitStopped),
        }
    }

    /// Lets go of the remote branch of the earlier name, or follows one of the new name again. The branch
    /// has its name by now, so one of these that fails takes nothing back.
    fn follow_by_name(&self, turn: &Turn, renameable: &Renameable) -> Option<String> {
        let Renameable {
            top,
            followed,
            follow,
            ..
        } = renameable;
        let lets_go = ["branch", "--unset-upstream", &self.name];
        let unfollowed = followed
            .clone()
            .filter(|_| is_made(turn, top, &lets_go) == Some(true));
        let follows_another = || {
            let merge = format!("branch.{}.merge", self.name);
            let settings = branch_settings(top, &self.name);
            settings.map_or(true, |all| all.iter().any(|(key, _)| *key == merge))
        };
        if let Some(remote) = follow.as_ref().filter(|_| !follows_another()) {
            let key = |last: &str| format!("branch.{}.{last}", self.name);
            for (key, value) in [
                (key("remote"), remote.clone()),
                (key("merge"), reference(&self.name)),
            ] {
                if is_made(turn, top, &["config", "--local", &key, &value]) != Some(true) {
                    break;
                }
            }
        }
        unfollowed
    }

    /// Git moves the ref first, `HEAD` and the settings after it.
    fn is_as_it_was(&self, renameable: &Renameable) -> bool {
        let Ok(taken) = TakenNames::read(&renameable.top) else {
            return false;
        };
        taken.has(&self.branch) && !taken.has(&self.name)
    }
}

fn followed_by_name(top: &Path, branch: &str) -> Result<Option<String>, Halted> {
    let settings = branch_settings(top, branch)?;
    let last = |key: &str| {
        let key = format!("branch.{branch}.{key}");
        let set = settings.iter().rev().find(|(name, _)| *name == key);
        set.map(|(_, value)| value.as_str())
    };
    let remote = last("remote").filter(|remote| *remote != ".");
    Ok(remote
        .filter(|_| last("merge") == Some(reference(branch).as_str()))
        .map(str::to_string))
}

fn is_remote(top: &Path, name: &str) -> Result<bool, Halted> {
    let listed = run_git(top, &["remote"])?;
    Ok(listed.success && listed.stdout.lines().any(|remote| remote == name))
}

fn reference(branch: &str) -> String {
    format!("refs/heads/{branch}")
}

impl Performs<BranchRename> for BranchActs {
    type Target = ToRename;
    type Seen = Seen<Renameable>;

    fn offer(&self, input: BranchRenameInput, _: &Budget) -> OfferOf<BranchRename, Self> {
        let asked = ToRename::new(
            input.vault_path,
            input.branch.as_str(),
            input.name.as_str(),
            input.follow.as_ref().map(atlas_contract::Text::as_str),
        );
        let looked = seen(asked.read()).map_err(Halt::Refused)?;
        Ok(offered(asked, looked))
    }

    fn look(&self, asked: &ToRename) -> Result<Self::Seen, BranchActFailure> {
        seen(asked.read())
    }

    fn recorded(asked: &ToRename, renameable: &Self::Seen) -> Record {
        let record = Record::default()
            .name("branch", &asked.name)
            .name("from", &asked.branch);
        match renameable {
            Ok(it) => record.in_repository(&it.top).name("head", &it.tip),
            Err(_) => record,
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, ToRename, Self::Seen>,
    ) -> Became<BranchRenamed, BranchActFailure> {
        match cleared.seen() {
            Ok(renameable) => cleared.target().rename(cleared.turn(), renameable),
            Err(why) => Became::Done(BranchRenamed::Refused { why: why.clone() }),
        }
    }

    fn word(did: &BranchRenamed) -> &'static str {
        match did {
            BranchRenamed::Renamed { .. } => "done",
            BranchRenamed::Refused { .. } => "refused",
        }
    }

    fn claims(targets: &[(ToRename, Self::Seen)]) -> Vec<Claim> {
        let renameable = targets.first().and_then(|(_, read)| read.as_ref().ok());
        claims_of(renameable.map(|renameable| renameable.top.as_path()))
    }
}
