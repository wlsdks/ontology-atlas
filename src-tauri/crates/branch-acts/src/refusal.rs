//! Why an act changed nothing, with the files or the branch it is about.

use act_door::Offered;
use atlas_contract::wire;
use hardened_git::OperationInProgress;

use crate::act_failure::BranchActFailure;
use crate::here::Here;
use crate::stashes::recovering::FoundAside;

/// Files are named from the top of the repository, all of them; one that ends in `/` is a folder.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchRefusal {
    /// The branch or the commit is not the one the person saw.
    Moved {
        now: Here,
    },
    AlreadyHere {
        branch: String,
    },
    /// It is checked out in another worktree, or an unfinished rebase there holds it.
    OpenElsewhere {
        branch: String,
        /// That worktree's folder, in full.
        folder: String,
    },
    InWay {
        /// Uncommitted changes that would be written over.
        changed: Vec<String>,
        /// Files in no commit. A stash takes them along.
        new: Vec<String>,
        /// Files Git ignores, or of a repository of their own: no stash holds them, and Git may write
        /// over them unasked.
        ignored: Vec<String>,
    },
    /// A merge that was cut off or given up left these: they have the very text it was to bring, are in no
    /// commit, and are nobody's work. They go before it is merged again. Files of the person's in the way are told first.
    LeftByMerge {
        files: Vec<String>,
    },
    /// Only a look tells it: a Pull or a merge that was cut off left edits that are not in the folder and
    /// in these commits alone. The act is offered all the same: its press merges nothing, puts them on the
    /// list of stashes and answers `found-aside`.
    EditsAside {
        commits: Vec<String>,
    },
    /// Committed text here and what the stash holds do not go together.
    Clash {
        files: Vec<String>,
    },
    /// `branch` has the name, or leaves no room for it, as `a` does for `a/b`.
    NameTaken {
        branch: String,
    },
    NameNotAllowed {
        name: String,
    },
    Unfinished {
        operation: UnfinishedAct,
    },
    /// Files left in conflict, with no act under way that would end it.
    Unsettled {
        files: Vec<String>,
    },
    /// Only the repository's own settings name the program these files pass through, and Atlas starts
    /// none of those.
    Filtered {
        files: Vec<String>,
    },
    /// Git's stash would lose these, or could not return them.
    NotStashable {
        files: Vec<String>,
        because: NotStashable,
    },
    /// Git keeps another text of these than they have, as a filter, `ident` or a rule for line ends
    /// makes it, and would not write theirs back.
    Converted {
        files: Vec<String>,
    },
    /// Another program wrote these while they were put aside. All of it is back in the folder.
    BeingWritten {
        files: Vec<String>,
    },
    /// Git was told to pass over these (`--assume-unchanged`, `--skip-worktree`), and would forget it.
    Marked {
        files: Vec<String>,
    },
    /// The disk lets nobody move these.
    Unmovable {
        files: Vec<String>,
    },
    /// A press that was cut off had set files aside, and this look put them back or kept them. The next
    /// press goes on.
    FoundAside {
        found: FoundAside,
    },
    /// The stash holds staged text and these files are staged here: Git would take the staging of one
    /// of the two away.
    StagedHere {
        files: Vec<String>,
    },
    /// The text of these files is not on this computer: the clone was made without all its content.
    NotFetched {
        files: Vec<String>,
    },
    BranchGone {
        branch: String,
    },
    /// The branch to merge in is not at the commit the person saw; `commit` is where it is.
    OtherMoved {
        branch: String,
        commit: String,
    },
    /// The checked-out branch has every commit of it.
    AlreadyIn {
        branch: String,
    },
    /// A commit is checked out alone, so a merge would be on no branch.
    OnNoBranch,
    /// The merge would stop at these, and the press was for one that does not.
    Conflicts {
        files: Vec<String>,
    },
    NotForeseen {
        because: NotForeseen,
    },
    /// The person's settings allow no merge commit here (`merge.ff = only`), and both sides have
    /// commits.
    OnlyForward,
    /// The two have no commit in common.
    Unrelated,
    /// Only the repository's own settings name the program that merges these files, and Atlas starts
    /// none of those.
    OwnMerge {
        files: Vec<String>,
    },
    /// No name or no email is set, and Git would make one up.
    NoIdentity,
    /// The last move of the branch was not that merge.
    NotTheLast,
    /// A branch of a remote has it, as this computer last saw the remote. That none does is no proof:
    /// nobody asked the remote.
    KnownOnRemote {
        /// `<remote>/<branch>`.
        on: String,
    },
    /// Git first notes in `file` where the branch stands, and that stands for `branch`, which it would
    /// write over.
    NotedOver {
        file: String,
        branch: String,
    },
    CommitGone {
        commit: String,
    },
    /// The list holds no such stash, or Git has cleared the dropped one away.
    StashGone {
        stash: String,
    },
    /// The repository has no commit yet.
    NoCommit,
    NothingToStash,
    /// Another Git is writing here. The file is its lock, in full.
    Locked {
        file: String,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NotStashable {
    /// Git was told to show no change of them (`--assume-unchanged`, `--skip-worktree`), so no stash
    /// has the edit.
    HiddenEdit,
    /// Git was told of the file and not of its text (`git add -N`).
    OnlyAnnounced,
    /// It stands where a committed file or folder was.
    InPlaceOfCommitted,
}

/// Why nobody can say what a merge would do.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum NotForeseen {
    /// A setting, as Git writes it.
    Setting {
        setting: String,
    },
    GitTooOld,
    TooLong,
    /// The text of these files is not on this computer: the clone was made without all its content.
    NotFetched {
        files: Vec<String>,
    },
    OnlyForward,
    Unrelated,
    NoCommit,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UnfinishedAct {
    Merge,
    CherryPick,
    Revert,
    Rebase,
    /// Mailed patches.
    Patches,
    Bisect,
}

impl From<OperationInProgress> for UnfinishedAct {
    fn from(operation: OperationInProgress) -> Self {
        match operation {
            OperationInProgress::Merge => Self::Merge,
            OperationInProgress::CherryPick => Self::CherryPick,
            OperationInProgress::Revert => Self::Revert,
            OperationInProgress::Rebase => Self::Rebase,
            OperationInProgress::Patches => Self::Patches,
            OperationInProgress::Bisect => Self::Bisect,
        }
    }
}

/// What a person is told before the press. Refused, there is nothing to press.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BranchActOffer {
    Ready,
    Refused { why: BranchRefusal },
}

/// Why a look ends early.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Halted {
    Refused(BranchRefusal),
    Failed(BranchActFailure),
}

impl From<BranchRefusal> for Halted {
    fn from(why: BranchRefusal) -> Self {
        Self::Refused(why)
    }
}

impl From<BranchActFailure> for Halted {
    fn from(failure: BranchActFailure) -> Self {
        Self::Failed(failure)
    }
}

impl From<String> for Halted {
    fn from(error: String) -> Self {
        Self::Failed(BranchActFailure::of(&error))
    }
}

/// What an act rests on, or why it is refused. The door compares it with what the offer read, so that a
/// reason that came up since stops the press too.
pub(crate) type Seen<Facts> = Result<Facts, BranchRefusal>;

pub(crate) fn seen<Facts>(read: Result<Facts, Halted>) -> Result<Seen<Facts>, BranchActFailure> {
    match read {
        Ok(facts) => Ok(Ok(facts)),
        Err(Halted::Refused(why)) => Ok(Err(why)),
        Err(Halted::Failed(failure)) => Err(failure),
    }
}

/// Refuses for `files`, when there are any.
pub(crate) fn unless_empty(
    files: Vec<String>,
    why: impl FnOnce(Vec<String>) -> BranchRefusal,
) -> Result<(), Halted> {
    if files.is_empty() {
        Ok(())
    } else {
        Err(why(files).into())
    }
}

/// The one target of an act, or the reason there is none.
pub(crate) fn offered<Target, Facts>(
    target: Target,
    looked: Seen<Facts>,
) -> Offered<BranchActOffer, Target, Seen<Facts>> {
    match looked {
        Ok(facts) => Offered {
            shown: BranchActOffer::Ready,
            targets: vec![(target, Ok(facts))],
        },
        Err(why) => Offered {
            shown: BranchActOffer::Refused { why },
            targets: Vec::new(),
        },
    }
}
