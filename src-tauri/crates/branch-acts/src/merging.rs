//! A branch merged into the checked-out one, as `git merge` does it under the person's settings, their
//! hooks and their signing included. What it would write over is looked for first and refused; where it
//! stops at a conflict it stays as Git left it, for the page of a stopped merge.

use std::path::Path;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record, Turn};
use atlas_contract::{Budget, Count, Halt, wire};
use git_calls::classify::git_error_text;
use git_calls::runner::{
    GitRun, StoppableRun, file_names, run_git_until_stopped, run_git_with_input,
};
use git_calls::running::{Doing, Part, Running};
use git_review::arriving::in_place_of_committed;
use git_review::seen_edits::{LeftBefore, SeenEdits, Settled, left_before};
use granted_vault::AskedVault;
use hardened_git::{OperationInProgress, as_persons_merge};
use shown_changes::held_files::readable;
use shown_changes::second_names::{KeptText, SecondNames};
use shown_changes::unseen_edits::unseen_texts;

use crate::BranchActs;
use crate::act_failure::BranchActFailure;
use crate::git_answers::{commit_of, require_unlocked};
use crate::here::{Here, Uncommitted, names, repository_around, top_of};
use crate::operations::{BranchMerge, BranchMergeInput};
use crate::refusal::{BranchActOffer, BranchRefusal, Halted, Seen, offered, seen, unless_empty};
use crate::stashes::is_noted;
use crate::stashes::putting_aside::{Notes, between_steps};
use crate::stashes::recovering::FoundAside;
use crate::stashes::set_aside::Alone;
use crate::switching::claims_of;
use landing::{Landing, Moves, not_written};
use looking::{AT_THE_PRESS, MergeFrom, Plan, Tried, require_no_edits_aside};
use taking_back::{AsBefore, InIndex, note_open, parted, take_back};

pub(crate) mod counting;
mod landing;
pub(crate) mod looking;
mod taking_back;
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
        /// Where the branch was as Git began, and where the merge brought it.
        before: String,
        commit: String,
        /// The branch it landed on, where another program had gone there since the press. `null`: the one
        /// the person saw.
        elsewhere: Option<Here>,
        /// How many files that changed. `null` where nobody could count them.
        files: Option<Count>,
        /// Files of the merge that Git could not write or take away, as in a folder it may not change.
        /// `null` where the files could not be looked at.
        not_written: Option<Vec<String>>,
        /// Texts of the person's that an earlier merge or Pull left in Git's folder when it was cut off.
        /// Each merge that ends well names them until somebody takes them away.
        kept: Vec<TextAside>,
    },
    /// The merge is under way as Git leaves one, and `git_stopped` tells of it.
    Stopped {
        because: MergeStopped,
        /// As in `merged`.
        elsewhere: Option<Here>,
    },
    /// The person stopped it, and all is as it was: the branch, the index and each file that Git does not
    /// ignore were compared.
    TakenBack,
    /// Git gave the merge up and could not return every change it had moved out of its way. All of them
    /// as they were before are in `stash`, on the list.
    OnlyStashed {
        stash: String,
        /// What is uncommitted in the folder.
        left: Vec<String>,
        /// Texts of files Git was told not to show or passes over, which no stash has: they lie in Git's
        /// folder.
        kept: Vec<TextAside>,
        /// The end of what Git wrote, which says why it gave up.
        said: Vec<String>,
    },
    /// Git gave the merge up, and every edit it can see is as before.
    GivenUp {
        /// Files Git left behind, uncommitted in the folder and no work of the person's.
        left: Vec<String>,
        /// Files Git took away and whose places could not be given back, since another program wrote
        /// there meanwhile or the disk refused. What stands there stays, and the text from before the
        /// merge lies in Git's folder.
        kept: Vec<TextAside>,
        /// Files that another program wrote or staged meanwhile, or of which nobody can say what Git did.
        /// They are as they were found, and may be somebody's work.
        changed: Vec<String>,
        /// The end of what Git wrote, which says why it gave up.
        said: Vec<String>,
    },
    /// Nothing is changed.
    Refused { why: BranchRefusal },
}

/// A text of the person's that is not at its place.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TextAside {
    /// Its file, from the top of the repository. Empty also where the list of names was lost.
    pub(crate) name: String,
    /// The file that holds it, in full.
    pub(crate) held_by: String,
    /// `held_by` holds no text: it is Atlas's note of where an earlier Pull or merge left edits, and it is
    /// cut short, cannot be read, or names a commit that is gone. `name` is empty.
    pub(crate) is_note: bool,
}

impl TextAside {
    fn all(kept: Vec<KeptText>) -> Vec<Self> {
        let aside = |it: KeptText| Self {
            name: it.name,
            held_by: it.held_by,
            is_note: it.is_note,
        };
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

    /// First what an earlier press left: a file in the way would hide it.
    pub(crate) fn look(&self) -> Result<Seen<Plan>, BranchActFailure> {
        let looked = || -> Result<_, Halted> {
            let top = top_of(&self.vault)?;
            require_no_edits_aside(&top)?;
            self.plan_at(&top)
        };
        seen(looked())
    }

    fn plan_at(&self, top: &Path) -> Result<Plan, Halted> {
        self.require_unmoved(top)?;
        let tried = Tried::new(top, self.shown.clone(), self.commit.clone(), AT_THE_PRESS)?;
        let plan = tried.plan(top, &self.from.name())?;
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

    pub(crate) fn merge(&self, turn: &Turn, plan: &Plan, notes: Notes<'_>) -> Ended {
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
            let earlier = what_is_left(turn, top)?;
            let message = if plan.forwards {
                String::new()
            } else {
                self.message(top)?
            };
            let before = AsBefore::read(top)?;
            let copy = if plan.forwards {
                None
            } else {
                SeenEdits::hold(turn, top).map_err(|error| {
                    let locked = require_unlocked(top).err();
                    locked.unwrap_or_else(|| Halted::from(error))
                })?
            };
            // Where Atlas ends as Git gives the merge up, only this says which commit has the edits.
            if copy.as_ref().is_some_and(|copy| !notes(copy.commit())) {
                return Err(BranchActFailure::NotRecorded.into());
            }
            let moves = Moves::so_far(top);
            self.require_unmoved(top)?;
            // The last step: whatever ends the press before it leaves nothing behind.
            let aside = Aside::before(plan, copy.as_ref())?;
            Ok((message, before, copy, earlier, moves, aside))
        };
        let (message, before, copy, mut kept, moves, aside) = match ready() {
            Ok(ready) => ready,
            Err(why) => return refused(why),
        };
        // A person ends it as they end a commit, whose hooks it has.
        let running = Running::start(Doing::Commit, Part::Work, top.to_path_buf());
        running.has_its_turn();
        let args = words(plan, &message);
        let is_stopped = || running.is_stopped();
        let args = as_persons_merge(&args);
        let run = if between_steps(top) {
            run_git_until_stopped(turn, top, &args, b"", &is_stopped)
        } else {
            Err("git-command-failed: ended before Git".to_string())
        };
        between_steps(top);
        // Merged, or open at a conflict, Git put nothing back.
        let went_well = Here::read(top).is_ok_and(|now| now != plan.here) || is_open(plan);
        let of_this = aside.put_back(went_well);
        let mut replaced = Vec::new();
        if !went_well {
            replaced = TextAside::all(of_this.clone());
        }
        kept.extend(of_this);
        let after = After {
            turn,
            plan,
            message: &message,
            before,
            copy: copy.as_ref(),
            kept: TextAside::all(kept),
            replaced,
            moves,
        };
        let ended = after.ended(&run);
        // Where nobody knows how it ended, the note stays for the next press.
        match &ended {
            Some(Became::Unknown) => {}
            Some(Became::Done(BranchMerged::GivenUp { left, .. })) if !left.is_empty() => {
                aside.names.close_but_brought();
            }
            Some(Became::Done(BranchMerged::OnlyStashed { .. })) => {
                aside.names.close_but_brought();
            }
            _ => aside.names.close(),
        }
        aside.moved.close();
        if let Some(ended) = ended {
            return ended;
        }
        // Nothing came of it: a second look tells why.
        let why = require_unlocked(top).and_then(|()| self.plan_at(top).map(drop));
        match (why, run) {
            (Err(why), _) => refused(why),
            (Ok(()), Err(error)) => refused(BranchActFailure::of(&error).into()),
            (Ok(()), Ok(run)) => Became::Done(BranchMerged::GivenUp {
                left: Vec::new(),
                kept: Vec::new(),
                changed: Vec::new(),
                said: said_by(&run),
            }),
        }
    }

    /// The whole press where a look found [`BranchRefusal::EditsAside`]: they go on the list of stashes,
    /// and nothing is merged.
    pub(crate) fn list_edits_aside(&self, turn: &Turn) -> Ended {
        let listed = || -> Result<_, Halted> {
            let top = repository_around(&self.vault)?;
            let _alone = Alone::for_press(&top)?;
            what_is_left(turn, &top)
        };
        match listed() {
            Err(Halted::Refused(why)) => Became::Done(BranchMerged::Refused { why }),
            Err(Halted::Failed(failure)) => Became::NotDone(failure),
            // Somebody saw to them since.
            Ok(_) => Became::NotDone(BranchActFailure::Changed),
        }
    }

    /// The words Git itself would give a merge of this branch. The merge is of the commit that was seen,
    /// whatever its branch is at by now, and Git would name that by its hash.
    fn message(&self, top: &Path) -> Result<String, Halted> {
        let kind = if self.from.is_of_a_remote() {
            "remote-tracking branch"
        } else {
            "branch"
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

/// The texts a press that was cut off left in Git's folder. Where it left edits in a commit alone, they go
/// on the list of stashes, and the person is told before anything else happens.
fn what_is_left(turn: &Turn, top: &Path) -> Result<Vec<KeptText>, Halted> {
    let LeftBefore {
        kept,
        stashes,
        commits,
    } = left_before(turn, top)?;
    if !commits.is_empty() {
        return Err(BranchActFailure::GitStopped.into());
    }
    if !stashes.is_empty() {
        let found = FoundAside {
            stashes,
            ..FoundAside::default()
        };
        return Err(BranchRefusal::FoundAside { found }.into());
    }
    Ok(kept)
}

/// The person's files that are held while Git runs, and what is noted for whoever comes after Atlas ended.
struct Aside<'a> {
    names: SecondNames<'a>,
    /// Ignored files with the text that arrives: out of the way, so that Git may be told to write over none.
    moved: SecondNames<'a>,
}

impl<'a> Aside<'a> {
    fn before(plan: &'a Plan, copy: Option<&SeenEdits>) -> Result<Self, Halted> {
        let top = plan.top.as_path();
        let mut names = if plan.forwards {
            SecondNames::of(top, Vec::new(), false)?.map_err(|_| BranchActFailure::GitStopped)?
        } else {
            second_names(top)?
        };
        let noted = copy.map_or(Ok(()), |copy| names.note_edits(copy.commit()));
        let noted = noted.and_then(|()| names.note_brought(&[&plan.tree, &plan.commit]));
        let there_already = plan
            .there_already
            .iter()
            .map(|name| name.clone().into_bytes());
        let moved = noted.and_then(|()| SecondNames::taking(top, there_already.collect()));
        let moved = match moved {
            Ok(moved) => moved,
            Err(error) => {
                names.put_back(false);
                names.close();
                return Err(error.into());
            }
        };
        let aside = Self { names, moved };
        // Once more, as near to Git as can be: somebody may have gone to another branch.
        match Here::read(top) {
            Ok(now) if now == plan.here => Ok(aside),
            now => {
                aside.put_back(false);
                aside.names.close();
                aside.moved.close();
                Err(match now {
                    Ok(now) => BranchRefusal::Moved { now }.into(),
                    Err(error) => error.into(),
                })
            }
        }
    }

    fn put_back(&self, went_well: bool) -> Vec<KeptText> {
        let names = self.names.put_back(went_well);
        [names, self.moved.put_back(went_well)].concat()
    }
}

fn is_open(plan: &Plan) -> bool {
    commit_of(&plan.top, "MERGE_HEAD") == Ok(Some(plan.commit.clone()))
}

/// Where Git gives the merge up it puts every tracked file back as committed, and the changes it can see
/// over them. What it cannot see gets a second name until it has ended.
fn second_names(top: &Path) -> Result<SecondNames<'_>, Halted> {
    let mut names = unseen_texts(top)?;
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

/// The repository once Git ended.
struct After<'a> {
    turn: &'a Turn,
    plan: &'a Plan,
    message: &'a str,
    before: AsBefore,
    copy: Option<&'a SeenEdits>,
    /// Texts in Git's folder, also of an earlier press.
    kept: Vec<TextAside>,
    /// Those that this merge left there.
    replaced: Vec<TextAside>,
    moves: Moves,
}

impl After<'_> {
    /// How the merge ended; `None` where all is as it was.
    fn ended(self, run: &Result<StoppableRun, String>) -> Option<Ended> {
        let top = self.plan.top.as_path();
        let Ok(now) = Here::read(top) else {
            return Some(Became::Unknown);
        };
        if now != self.plan.here {
            if let Some(landing) = self.moves.landing(self.plan, &now) {
                return Some(self.merged(landing));
            }
            if is_open(self.plan) {
                let elsewhere = (now.branch != self.plan.here.branch).then_some(now);
                return Some(self.stopped(run, elsewhere));
            }
            return Some(Became::Unknown);
        }
        match git_calls::repo::unfinished(top) {
            Ok(None) => {}
            Ok(Some(OperationInProgress::Merge)) => return Some(self.stopped(run, None)),
            _ => return Some(Became::Unknown),
        }
        self.given_up(run)
    }

    fn merged(self, landing: Landing) -> Ended {
        let top = self.plan.top.as_path();
        let Landing {
            before,
            commit,
            how,
            elsewhere,
        } = landing;
        let changed = ["diff-tree", "-r", "-z", "--name-only", &before, &commit];
        let files = file_names(top, &changed).ok();
        Became::Done(BranchMerged::Merged {
            how,
            files: files.map(|files| Count::of(files.len() as u64)),
            not_written: not_written(top, &self.before.uncommitted, &before, &commit),
            before,
            commit,
            elsewhere,
            kept: self.kept,
        })
    }

    /// Git keeps the merge under way, for the page of a stopped one.
    fn stopped(self, run: &Result<StoppableRun, String>, elsewhere: Option<Here>) -> Ended {
        let top = self.plan.top.as_path();
        if !is_open(self.plan) {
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
        Became::Done(BranchMerged::Stopped { because, elsewhere })
    }

    /// Git noted no merge: it never began, was ended in a hook before the commit, or gave up. `None`
    /// where nothing came of it and nobody stopped it.
    fn given_up(self, run: &Result<StoppableRun, String>) -> Option<Ended> {
        let top = self.plan.top.as_path();
        // A branch that only moves on is moved last, so its index is nobody's but the person's.
        let in_index = if self.plan.forwards {
            InIndex::NoMerge
        } else {
            match take_back(self.turn, self.plan) {
                Ok(in_index) => in_index,
                Err(_) => return Some(Became::Unknown),
            }
        };
        let copy = self.copy.map(|copy| (copy, copy.settle(self.turn, top)));
        let are_edits_back = matches!(copy, Some((_, Settled::Back)));
        if in_index == InIndex::Merge && (copy.is_none() || are_edits_back) {
            match note_open(self.plan, self.message) {
                Ok(()) => return Some(self.stopped(run, None)),
                Err(error) => log::warn!("a merge in the index is not noted as open: {error}"),
            }
        }
        let is_stopped = in_index == InIndex::TakenBack || matches!(run, Ok(StoppableRun::Stopped));
        let said = run.as_ref().map_or_default(said_by);
        match copy {
            Some((_, Settled::InCommit)) => return Some(Became::Unknown),
            Some((copy, Settled::Listed)) => {
                let Ok(now) = Uncommitted::read(top) else {
                    return Some(Became::Unknown);
                };
                return Some(Became::Done(BranchMerged::OnlyStashed {
                    stash: copy.commit().to_string(),
                    left: now.into_names(),
                    kept: self.kept,
                    said,
                }));
            }
            _ => {}
        }
        let differing = self.before.differing(top, are_edits_back);
        let Ok((left, changed)) = differing.and_then(|names| parted(self.plan, &names)) else {
            return Some(Became::Unknown);
        };
        if left.is_empty() && changed.is_empty() && self.replaced.is_empty() {
            return is_stopped.then_some(Became::Done(BranchMerged::TakenBack));
        }
        Some(Became::Done(BranchMerged::GivenUp {
            left,
            kept: self.replaced,
            changed,
            said,
        }))
    }
}

fn said_by(run: &StoppableRun) -> Vec<String> {
    match run {
        StoppableRun::Finished(run) => last_lines(run),
        StoppableRun::Stopped => Vec::new(),
    }
}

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
        if matches!(looked, Err(BranchRefusal::EditsAside { .. })) {
            return Ok(Offered {
                shown: BranchActOffer::Ready,
                targets: vec![(merge, looked)],
            });
        }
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
            Ok(plan) => {
                let notes = |copy: &str| is_noted(&cleared, copy);
                cleared.target().merge(cleared.turn(), plan, &notes)
            }
            Err(BranchRefusal::EditsAside { .. }) => {
                cleared.target().list_edits_aside(cleared.turn())
            }
            Err(why) => Became::Done(BranchMerged::Refused { why: why.clone() }),
        }
    }

    fn word(did: &BranchMerged) -> &'static str {
        match did {
            BranchMerged::Merged { .. } => "done",
            BranchMerged::Stopped { .. } => "stopped",
            BranchMerged::TakenBack => "taken-back",
            BranchMerged::OnlyStashed { .. } => "only-stashed",
            BranchMerged::GivenUp { .. } => "given-up",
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
        let top = targets.first().and_then(|(merge, plan)| match plan {
            Ok(plan) => Some(plan.top.clone()),
            Err(_) => repository_around(&merge.vault).ok(),
        });
        claims_of(top.as_deref())
    }
}
