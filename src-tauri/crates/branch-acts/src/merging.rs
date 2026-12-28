//! A branch merged into the checked-out one, as `git merge` does it under the person's settings, their
//! hooks and their signing included. What it would write over is looked for first and refused; where it
//! stops at a conflict it stays as Git left it, for the page of a stopped merge.

use std::path::{Path, PathBuf};

use act_door::{Became, Claim, Cleared, OfferOf, Performs, Record, Turn};
use atlas_contract::{Budget, Count, Halt, wire};
use git_calls::classify::git_error_text;
use git_calls::runner::{
    GitRun, StoppableRun, file_names, run_git, run_git_until_stopped, run_git_with_input,
    run_git_write,
};
use git_calls::running::{Doing, Part, Running};
use git_review::arriving::in_place_of_committed;
use granted_vault::AskedVault;
use hardened_git::{OperationInProgress, as_persons_merge};
use shown_changes::held_files::readable;
use shown_changes::second_names::{KeptText, SecondNames};
use shown_changes::unseen_edits::unseen_edits;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::git_answers::{commit_of, is_made, require_unlocked};
use crate::here::{Here, Uncommitted, names, top_of};
use crate::operations::{BranchMerge, BranchMergeInput};
use crate::refusal::{BranchRefusal, Halted, Seen, offered, seen, unless_empty};
use crate::stashes::is_stored_as;
use crate::stashes::putting_aside::between_steps;
use crate::stashes::set_aside::Alone;
use crate::switching::{claims_of, not_written};
use looking::{AT_THE_PRESS, MergeFrom, Plan, Tried};

pub(crate) mod counting;
pub(crate) mod looking;
#[cfg(test)]
mod tests;
pub(crate) mod undoing;

/// What the press is for, where both sides changed the same lines.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AtConflict {
    /// It was shown as a merge without conflict, so one that would stop is refused.
    Refuse,
    /// The person saw the files, and settles them after.
    StopThere,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchMerged {
    Merged {
        how: MergeWay,
        /// Where the checked-out branch was, and where it is.
        before: String,
        commit: String,
        /// How many files that changed. `null` where nobody could count them.
        files: Option<Count>,
        /// Files Git could not write, as in a folder it may not change. `null` where the files could
        /// not be looked at.
        not_written: Option<Vec<String>>,
        /// Texts of the person's that an earlier merge or Pull left in Git's folder when it was cut off.
        /// Each merge of two sides names them until somebody takes them away.
        kept: Vec<TextAside>,
    },
    /// The merge is under way as Git leaves one, and `git_stopped` tells of it.
    Stopped { because: MergeStopped },
    /// The person stopped it, and all is as it was.
    TakenBack,
    /// Git gave the merge up and could not return every change it had moved out of its way. All of them
    /// as they were before are in `stash`, on the list.
    OnlyStashed {
        stash: String,
        /// What is uncommitted in the folder.
        left: Vec<String>,
    },
    /// Git gave the merge up, and another program wrote in the place of these meanwhile. That newer text
    /// stands there, and the one from before the merge lies in Git's folder.
    TextsKept { files: Vec<TextAside> },
    /// Nothing is changed.
    Refused { why: BranchRefusal },
}

/// A text of the person's that is not at its place.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TextAside {
    /// Its file, from the top of the repository.
    pub(crate) name: String,
    /// The file that holds it, in full.
    pub(crate) held_by: String,
}

impl TextAside {
    fn all(kept: Vec<KeptText>) -> Vec<Self> {
        let aside = |KeptText { name, held_by }| Self { name, held_by };
        kept.into_iter().map(aside).collect()
    }
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum MergeWay {
    Forward,
    Merge,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MergeStopped {
    Conflicts {
        files: Vec<String>,
    },
    /// All of it is merged and staged, and the commit alone is missing: a hook, the signing or a setting
    /// kept it back. `said` is the end of what Git and the hook wrote.
    NoCommit {
        said: Vec<String>,
    },
    /// The same, since the person stopped it.
    ByPerson,
}

pub(crate) struct ToMerge {
    pub(crate) vault: AskedVault,
    pub(crate) from: MergeFrom,
    pub(crate) commit: String,
    pub(crate) shown: Here,
    pub(crate) at_conflict: AtConflict,
}

type Ended = Became<BranchMerged, BranchActFailure>;

impl ToMerge {
    fn of(input: BranchMergeInput) -> Self {
        Self {
            vault: input.vault_path,
            from: input.from,
            commit: input.commit.as_str().to_string(),
            shown: input.seen.into_here(),
            at_conflict: input.at_conflict,
        }
    }

    pub(crate) fn look(&self) -> Result<Seen<Plan>, BranchActFailure> {
        seen(self.plan())
    }

    fn plan(&self) -> Result<Plan, Halted> {
        self.plan_at(top_of(&self.vault)?)
    }

    fn plan_at(&self, top: PathBuf) -> Result<Plan, Halted> {
        self.require_unmoved(&top)?;
        let tried = Tried::new(&top, self.shown.clone(), self.commit.clone(), AT_THE_PRESS)?;
        let plan = tried.plan(&top, &self.from.name())?;
        if self.at_conflict == AtConflict::Refuse {
            let files = plan.may_stop_at.clone();
            unless_empty(files, |files| BranchRefusal::Conflicts { files })?;
        }
        Ok(plan)
    }

    /// Refuses where either side is not at the commit the person saw.
    fn require_unmoved(&self, top: &Path) -> Result<(), Halted> {
        let now = Here::read(top)?;
        if now != self.shown {
            return Err(BranchRefusal::Moved { now }.into());
        }
        let commit = self.from.tip(top)?;
        if commit != self.commit {
            let branch = self.from.name();
            return Err(BranchRefusal::OtherMoved { branch, commit }.into());
        }
        Ok(())
    }

    pub(crate) fn merge(&self, turn: &Turn, plan: &Plan) -> Ended {
        let top = plan.top.as_path();
        let refused = |why| match why {
            Halted::Refused(why) => Became::Done(BranchMerged::Refused { why }),
            Halted::Failed(failure) => Became::NotDone(failure),
        };
        let _alone = match Alone::for_press(top) {
            Ok(alone) => alone,
            Err(failure) => return Became::NotDone(failure),
        };
        let ready = || -> Result<_, Halted> {
            require_unlocked(top)?;
            let message = match plan.forwards {
                true => String::new(),
                false => self.message(top)?,
            };
            let before = Uncommitted::read(top)?;
            let copy = match plan.forwards || before.changed.is_empty() {
                true => None,
                false => Some(copied(turn, top)?),
            };
            self.require_unmoved(top)?;
            // The last step: whatever ends the press before it leaves nothing behind.
            let second_names = match plan.forwards {
                true => None,
                false => Some(second_names(top)?),
            };
            Ok((message, before, copy, second_names))
        };
        let (message, before, copy, second_names) = match ready() {
            Ok(ready) => ready,
            Err(why) => return refused(why),
        };
        // A person ends it as they end a commit, whose hooks it has.
        let running = Running::start(Doing::Commit, Part::Work, top.to_path_buf());
        running.has_its_turn();
        let args = words(plan, &message);
        let is_stopped = || running.is_stopped();
        let args = as_persons_merge(&args);
        let run = match between_steps(top) {
            true => run_git_until_stopped(turn, top, &args, b"", &is_stopped),
            false => Err("git-command-failed: ended before Git".to_string()),
        };
        between_steps(top);
        let mut kept = Vec::new();
        if let Some(mut names) = second_names {
            kept = std::mem::take(&mut names.earlier);
            // Merged, or open at a conflict, Git put nothing back.
            let went_well = Here::read(top).is_ok_and(|now| now != plan.here)
                || matches!(git_calls::repo::unfinished(top), Ok(Some(_)));
            let of_this = names.put_back(went_well);
            if !went_well && !of_this.is_empty() {
                let files = TextAside::all(of_this);
                return Became::Done(BranchMerged::TextsKept { files });
            }
            kept.extend(of_this);
        }
        let after = After {
            turn,
            plan,
            before,
            copy: copy.as_deref(),
            kept: TextAside::all(kept),
        };
        if let Some(ended) = after.ended(&run) {
            return ended;
        }
        // Nothing came of it: a second look tells why.
        let why = require_unlocked(top).and_then(|()| self.plan_at(top.to_path_buf()).map(drop));
        refused(why.err().unwrap_or_else(|| {
            let failure = match run {
                Err(error) => BranchActFailure::of(&error),
                Ok(_) => BranchActFailure::GitStopped,
            };
            failure.into()
        }))
    }

    /// The words Git itself would give a merge of this branch. The merge is of the commit that was seen,
    /// whatever its branch is at by now, and Git would name that by its hash.
    fn message(&self, top: &Path) -> Result<String, Halted> {
        let kind = match self.from.is_of_a_remote() {
            true => "remote-tracking branch",
            false => "branch",
        };
        let line = format!("{}\t\t{kind} '{}' of .\n", self.commit, self.from.name());
        let written = run_git_with_input(top, &["fmt-merge-msg"], line.as_bytes())?;
        if !written.success() {
            return Err(BranchActFailure::GitStopped.into());
        }
        Ok(String::from_utf8_lossy(&written.stdout).into_owned())
    }
}

fn words<'a>(plan: &'a Plan, message: &'a str) -> Vec<&'a str> {
    let mut words = vec![
        "merge",
        "--quiet",
        "--no-edit",
        "--no-autostash",
        "--no-overwrite-ignore",
    ];
    if plan.forwards {
        words.push("--ff-only");
    } else {
        // The message has the log already, where a setting asks for one.
        words.extend(["--no-ff", "--no-log", "-m", message.trim_end()]);
    }
    words.push(&plan.commit);
    words
}

/// Where Git gives the merge up it puts every tracked file back as committed, and the changes it can see
/// over them. What it cannot see gets a second name until it has ended.
fn second_names(top: &Path) -> Result<SecondNames<'_>, Halted> {
    let mut names = unseen_edits(top, ".")?;
    let in_place = in_place_of_committed(top)?;
    names.extend(in_place.into_iter().map(String::into_bytes));
    // One that is gone has no text to lose.
    names.retain(|name| std::fs::symlink_metadata(top.join(&*readable(name))).is_ok());
    SecondNames::of(top, names, false)?.map_err(|without| {
        let changed = without.iter().map(|name| readable(name)).collect();
        let (new, ignored) = (Vec::new(), Vec::new());
        BranchRefusal::InWay {
            changed,
            new,
            ignored,
        }
        .into()
    })
}

/// The changes of tracked files as a commit nothing names, which changes nothing here.
fn copied(turn: &Turn, top: &Path) -> Result<String, Halted> {
    let made = run_git_write(turn, top, &["stash", "create"])?;
    let copy = made.stdout.trim().to_string();
    if !made.success || copy.is_empty() {
        return Err(BranchActFailure::GitStopped.into());
    }
    Ok(copy)
}

/// The repository once Git ended.
struct After<'a> {
    turn: &'a Turn,
    plan: &'a Plan,
    before: Uncommitted,
    copy: Option<&'a str>,
    kept: Vec<TextAside>,
}

impl After<'_> {
    /// How the merge ended; `None` where all is as it was.
    fn ended(self, run: &Result<StoppableRun, String>) -> Option<Ended> {
        let top = self.plan.top.as_path();
        let Ok(now) = Here::read(top) else {
            return Some(Became::Unknown);
        };
        if now != self.plan.here {
            return Some(self.moved(now));
        }
        match git_calls::repo::unfinished(top) {
            Ok(None) => {}
            Ok(Some(OperationInProgress::Merge)) => return Some(self.stopped(run)),
            _ => return Some(Became::Unknown),
        }
        match Uncommitted::read(top) {
            Ok(after) if after == self.before => {
                let is_stopped = matches!(run, Ok(StoppableRun::Stopped));
                is_stopped.then_some(Became::Done(BranchMerged::TakenBack))
            }
            Ok(after) => Some(self.halfway(&after)),
            Err(_) => Some(Became::Unknown),
        }
    }

    fn moved(self, now: Here) -> Ended {
        let top = self.plan.top.as_path();
        let is_merged = |commit: &str| {
            let args = ["merge-base", "--is-ancestor", &self.plan.commit, commit];
            run_git(top, &args).is_ok_and(|run| run.success)
        };
        let (Some(before), Some(commit)) = (self.plan.here.head.clone(), now.head) else {
            return Became::Unknown;
        };
        if now.branch != self.plan.here.branch || !is_merged(&commit) {
            return Became::Unknown;
        }
        let changed = ["diff-tree", "-r", "-z", "--name-only", &before, &commit];
        Became::Done(BranchMerged::Merged {
            how: match commit == self.plan.commit {
                true => MergeWay::Forward,
                false => MergeWay::Merge,
            },
            files: file_names(top, &changed)
                .ok()
                .map(|files| Count::of(files.len() as u64)),
            before,
            commit,
            not_written: not_written(top, Ok(self.before)),
            kept: self.kept,
        })
    }

    /// Git keeps the merge under way, for the page of a stopped one.
    fn stopped(self, run: &Result<StoppableRun, String>) -> Ended {
        let top = self.plan.top.as_path();
        if commit_of(top, "MERGE_HEAD") != Ok(Some(self.plan.commit.clone())) {
            return Became::Unknown;
        }
        let unmerged = ["diff", "--name-only", "-z", "--diff-filter=U", "--"];
        let because = match (names(top, &unmerged), run) {
            (Ok(files), _) if !files.is_empty() => MergeStopped::Conflicts { files },
            (Ok(_), Ok(StoppableRun::Finished(run))) => MergeStopped::NoCommit {
                said: last_lines(run),
            },
            (Ok(_), Ok(StoppableRun::Stopped)) => MergeStopped::ByPerson,
            _ => return Became::Unknown,
        };
        Became::Done(BranchMerged::Stopped { because })
    }

    /// Git moved files and noted no merge: it was ended in a hook before the commit, or gave up and could
    /// not put all of it back.
    fn halfway(self, after: &Uncommitted) -> Ended {
        let top = self.plan.top.as_path();
        // Puts back what is staged and leaves what is not. Nothing was staged before.
        if after.has_staged()
            && is_made(self.turn, top, &["reset", "--quiet", "--merge", "HEAD"]) == Some(true)
            && Uncommitted::read(top).as_ref() == Ok(&self.before)
        {
            return Became::Done(BranchMerged::TakenBack);
        }
        let (Some(copy), Ok(left)) = (self.copy, Uncommitted::read(top)) else {
            return Became::Unknown;
        };
        let has_all = left.has_all_changed_of(&self.before);
        if has_all || is_stored_as(self.turn, top, copy, STOPPED_MERGE) != Some(true) {
            return Became::Unknown;
        }
        Became::Done(BranchMerged::OnlyStashed {
            stash: copy.to_string(),
            left: left.into_names(),
        })
    }
}

/// The name of that stash on Git's list.
const STOPPED_MERGE: &str = "before a merge that stopped";

/// The end of the output is what a hook leaves its verdict in, and a hook may print a whole file.
fn last_lines(run: &GitRun) -> Vec<String> {
    let said = git_error_text(run);
    let lines: Vec<&str> = said.trim_end().lines().collect();
    let last = lines.iter().skip(lines.len().saturating_sub(12));
    last.map(|line| line.trim_end().chars().take(1_000).collect())
        .collect()
}

impl Performs<BranchMerge> for BranchActs {
    type Target = ToMerge;
    type Seen = Seen<Plan>;

    fn offer(&self, input: BranchMergeInput, _: &Budget) -> OfferOf<BranchMerge, Self> {
        let merge = ToMerge::of(input);
        let looked = merge.look().map_err(Halt::Refused)?;
        Ok(offered(merge, looked))
    }

    fn look(&self, merge: &ToMerge) -> Result<Seen<Plan>, BranchActFailure> {
        merge.look()
    }

    fn recorded(merge: &ToMerge, plan: &Seen<Plan>) -> Record {
        let record = Record::default()
            .name("branch", &merge.from.name())
            .name("commit", &merge.commit);
        let Ok(plan) = plan else { return record };
        let record = record
            .in_repository(&plan.top)
            .name("into", plan.here.name());
        match &plan.here.head {
            Some(head) => record.name("head", head),
            None => record,
        }
    }

    fn perform(&self, cleared: Cleared<'_, ToMerge, Seen<Plan>>) -> Ended {
        match cleared.seen() {
            Ok(plan) => cleared.target().merge(cleared.turn(), plan),
            Err(why) => Became::Done(BranchMerged::Refused { why: why.clone() }),
        }
    }

    fn word(did: &BranchMerged) -> &'static str {
        match did {
            BranchMerged::Merged { .. } => "done",
            BranchMerged::Stopped { .. } => "stopped",
            BranchMerged::TakenBack => "taken-back",
            BranchMerged::OnlyStashed { .. } => "only-stashed",
            BranchMerged::TextsKept { .. } => "texts-kept",
            BranchMerged::Refused { .. } => "refused",
        }
    }

    fn recorded_after(did: &BranchMerged) -> Record {
        match did {
            BranchMerged::Merged { commit, .. } => Record::default().name("now", commit),
            BranchMerged::OnlyStashed { stash, .. } => Record::default().name("stash", stash),
            _ => Record::default(),
        }
    }

    fn claims(targets: &[(ToMerge, Seen<Plan>)]) -> Vec<Claim> {
        let plan = targets.first().and_then(|(_, plan)| plan.as_ref().ok());
        claims_of(plan.map(|plan| plan.top.as_path()))
    }
}
