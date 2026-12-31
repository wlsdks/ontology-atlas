//! What the page asks with and is told.

use act_door::Record;
use atlas_contract::{ByteSize, FailureClass, FailureCode, Moment, lists_codes, wire};
use build_output::Kept;

/// How much a press clears.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BuildOutputStep {
    /// `incremental` alone, in folders unused for 10 minutes: the next build is slower, once.
    Incremental,
    /// All that Cargo makes again, in folders unused for an hour: the next build starts over.
    WholeProfile,
}

/// The disk of the open repository and the Cargo build output of all its worktrees.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum BuildOutputRead {
    NotOffered {
        why: WhyNotOffered,
    },
    Offered {
        disk_bytes: ByteSize,
        free_bytes: ByteSize,
        /// Little is left, and no rule can help.
        is_low: bool,
        /// The last one read, with its time; `null` before the first and from the end of a clear until
        /// the next is read.
        figure: Option<Box<BuildOutputFigure>>,
        /// A figure is being read now: ask again in a second.
        is_measuring: bool,
        /// What the figure being read counted so far, for a page to draw and not to clear by; empty where none
        /// is read, or it is read without worktrees.
        counted: Vec<WorktreeCounted>,
        /// `null` while no clear is under way.
        clearing: Option<BuildOutputClearing>,
        /// The last clear since Atlas started, `null` before the first.
        last_clear: Option<LastBuildOutputClear>,
        /// `null` where what the person chose could not be read.
        rule: Option<BuildOutputRuleTold>,
    },
}

/// An amount of free space a person can have kept.
#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Amount {
    Gb25,
    Gb50,
    Gb100,
    Gb200,
    Gb300,
}

/// An [`Amount`], as the page is told it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AmountKept {
    Gb25,
    Gb50,
    Gb100,
    Gb200,
    Gb300,
}

impl From<Amount> for AmountKept {
    fn from(amount: Amount) -> Self {
        match amount {
            Amount::Gb25 => Self::Gb25,
            Amount::Gb50 => Self::Gb50,
            Amount::Gb100 => Self::Gb100,
            Amount::Gb200 => Self::Gb200,
            Amount::Gb300 => Self::Gb300,
        }
    }
}

/// Whether Atlas clears by itself in this repository, and how that goes.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BuildOutputRuleTold {
    /// Under how much free space it clears; `null` while the rule is off, as it is until a person sets it.
    pub(super) keeps_free: Option<AmountKept>,
    /// The amounts to choose from on this disk.
    pub(super) choices: Vec<AmountKept>,
    /// When the disk was last asked, about once a minute; `null` before the first time.
    pub(super) checked_at: Option<Moment>,
    /// Atlas can clear no more and less than half the amount is free, or was since the amount was free.
    pub(super) is_running_out: bool,
    /// Less than the amount is free, and the last try did not help: it was refused, nothing could be
    /// deleted, or free space did not grow.
    pub(super) has_failed: bool,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhyNotOffered {
    /// Build output is cleared on macOS alone.
    System,
    /// The repository is on a disk that cannot say how much a file holds alone.
    Volume,
    /// The folder is not granted or not there.
    Unread,
}

/// What a clear would give back: files nothing else holds, in folders that no build and no program
/// uses. A folder that would give back under 1 GB counts for nothing. Exact: the page rounds.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BuildOutputFigure {
    /// To hand back with a clear, which takes only what this reading counted.
    pub(super) reading_id: ReadingId,
    pub(super) incremental_bytes: ByteSize,
    /// `incremental` among it.
    pub(super) whole_profile_bytes: ByteSize,
    /// False where no worktree has a `target` Cargo built in; output that `CARGO_TARGET_DIR` puts
    /// elsewhere is not looked for.
    pub(super) has_output: bool,
    /// Each worktree Git lists whose folder is there, the main checkout first; `null` where the last reading
    /// was asked for build output alone.
    pub(super) worktrees: Option<Vec<WorktreeOnDisk>>,
    pub(super) read_at: Moment,
}

/// The name of one reading, good until Atlas quits or two later ones of its kind displaced it. Of its kind are
/// those with `worktrees`, or those without.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ReadingId(pub(super) String);

/// The name of one clear, from its offer on.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct ClearId(pub(super) String);

/// A worktree's id, as the list of worktrees gives it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorktreeId(pub(super) String);

/// What one worktree holds, without the worktrees that stand in it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorktreeOnDisk {
    pub(super) worktree_id: WorktreeId,
    /// The files nothing else holds; `null` where something in it could not be read, or where it lies on
    /// another disk than the repository.
    pub(super) held_bytes: Option<ByteSize>,
    /// Its part of `heldBytes` in every `node_modules` folder, one inside another counted once, without those
    /// in a `target` Cargo built in; 0 where there is none, `null` where `heldBytes` is. A file its package
    /// manager also keeps in a store outside, linked or cloned, is in neither.
    pub(super) node_modules_bytes: Option<ByteSize>,
    /// Its part of the figure's `wholeProfileBytes`.
    pub(super) whole_profile_bytes: ByteSize,
    /// The build output in the same kind of folders that stays now, whatever `outputStays` says of it: a part
    /// of `heldBytes` beside `wholeProfileBytes` and `nodeModulesBytes`. `null` where `heldBytes` is.
    pub(super) staying_output_bytes: Option<ByteSize>,
    /// Why other build output of it stays; the first of these that holds for a folder, `null` where none stays.
    pub(super) output_stays: Option<WhyOutputStays>,
}

/// How much of one worktree a reading that goes on has counted.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorktreeCounted {
    pub(super) worktree_id: WorktreeId,
    /// Only grows while the reading goes on, up to `heldBytes` of [`WorktreeOnDisk`].
    pub(super) held_bytes: ByteSize,
    /// It grows no more.
    pub(super) is_whole: bool,
}

/// The other repositories the person opened in Atlas, by name.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct BuildOutputElsewhere {
    pub(super) repositories: Vec<RepositoryElsewhere>,
    /// There are more than were told.
    pub(super) has_more: bool,
}

/// One repository whose build output can be read and cleared from here. Nothing of it was measured.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RepositoryElsewhere {
    /// To hand back as `repositoryPath`: the main checkout, or a worktree where that one is not granted.
    pub(super) path: String,
    /// The name of that folder.
    pub(super) name: String,
    /// `path` for a person to read, the home folder as `~`.
    pub(super) shown_path: String,
    /// It lies on the volume of the repository asked from, so what it gives back shows in the free space there.
    /// Another volume of the same physical disk is another one.
    pub(super) is_on_same_disk: bool,
}

/// The first is told where folders of one worktree stay for several.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum WhyOutputStays {
    /// A build or a program uses it now.
    InUse,
    /// Cargo compiled in it within the last hour, and it holds 1 GB or more.
    JustUsed,
    /// Whether anything uses it, or how much it holds, could not be told.
    Untold,
    /// It would give back under 1 GB, whenever it was used.
    TooSmall,
}

impl From<Kept> for WhyOutputStays {
    fn from(kept: Kept) -> Self {
        match kept {
            Kept::Building | Kept::ProgramRunning | Kept::CargoAtWork => Self::InUse,
            Kept::RecentlyUsed => Self::JustUsed,
            Kept::NoLockFile
            | Kept::Tracked
            | Kept::Link
            | Kept::OtherVolume
            | Kept::Unlisted
            | Kept::Untold => Self::Untold,
        }
    }
}

/// A clear under way.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BuildOutputClearing {
    /// To hand to `build_output_stop`.
    pub(super) clear_id: ClearId,
    pub(super) phase: ClearPhase,
    /// What was pressed, for a page that opened meanwhile.
    pub(super) step: ClearingStep,
}

/// A [`BuildOutputStep`], as the page is told it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ClearingStep {
    Incremental,
    WholeProfile,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ClearPhase {
    /// Folders go. `build_output_stop` ends it after the one that is going now.
    Clearing,
    /// Asked to stop, and the last folder still goes.
    Stopping,
    /// The last folder is gone and the disk does not show it yet: 30 seconds at most.
    AwaitingSpace,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LastBuildOutputClear {
    pub(super) ended_at: Moment,
    pub(super) ending: ClearEnding,
    /// Atlas began it, by the rule, and nobody pressed.
    pub(super) is_by_rule: bool,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ClearEnding {
    Cleared {
        /// How much the free space of the disk grew.
        gained_bytes: ByteSize,
    },
    /// Some went, and something could not be deleted.
    ClearedInPart {
        /// How much the free space of the disk grew, 0 included.
        gained_bytes: ByteSize,
    },
    /// Folders went, and free space grew by under a tenth of what they held.
    FreeSpaceDidNotGrow,
    /// Every folder was in use, just used or too small.
    NothingToClear,
    /// No folder went, and at least one could not be deleted.
    Failed,
}

/// What a press will clear.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BuildOutputToClear {
    /// To hand to `build_output_stop`, from now on: a clear stopped before its first folder takes none.
    pub(super) clear_id: ClearId,
    /// The worktree of each folder, by a step's `n`: one with several folders is named as often.
    pub(super) worktree_ids: Vec<WorktreeId>,
}

/// One folder that was cleared.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ClearedFolder {
    /// Free space right after it; `null` where the disk did not say.
    pub(super) free_bytes: Option<ByteSize>,
    pub(super) extent: ClearedExtent,
}

/// How much of a folder's build parts went. What is left is built upon.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ClearedExtent {
    Whole,
    /// Atlas quit before the rest.
    CutShort,
    /// Something in it could not be deleted.
    Partly,
}

impl ClearedFolder {
    /// The act log's word.
    pub(crate) fn word(&self) -> &'static str {
        match self.extent {
            ClearedExtent::Whole => "done",
            ClearedExtent::CutShort => "cut-short",
            ClearedExtent::Partly => "partly",
        }
    }

    pub(crate) fn recorded(&self) -> Record {
        let free = self.free_bytes.map(ByteSize::get);
        free.map_or_else(Record::default, |free| {
            Record::default().number("free-bytes", free)
        })
    }
}

/// What the rule of a repository is from now on.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct BuildOutputRuleSet {
    pub(super) keeps_free: Option<AmountKept>,
}

impl BuildOutputRuleSet {
    pub(crate) fn to(amount: Option<Amount>) -> Self {
        Self {
            keeps_free: amount.map(Amount::into),
        }
    }
}

/// Why the rule stays as it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RuleNotSet {
    /// The repository could not be read, or clearing is not offered for it.
    NotOffered,
    /// No amount this disk is offered.
    NoSuchAmount,
    /// The file that keeps it could not be read or written, or a newer Atlas wrote it.
    NotWritten,
}

#[lists_codes]
impl FailureCode for RuleNotSet {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOffered => "build-output-not-offered",
            Self::NoSuchAmount => "build-output-no-such-amount",
            Self::NotWritten => "build-output-rule-not-written",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOffered | Self::NotWritten => FailureClass::Outside,
            Self::NoSuchAmount => FailureClass::Invalid,
        }
    }
}

/// Why nothing, or one folder, was not cleared. A folder that stays never ends the press.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FolderNotCleared {
    /// The repository could not be read, or clearing is not offered for it.
    NotOffered,
    /// The reading it names is not known any more: measure again, and press by what that says.
    ReadingUnknown,
    /// No folder that the reading counted qualifies now.
    NothingToClear,
    /// A build or a program uses the folder, it was just used, it is too small, or it would return over a tenth
    /// more than the reading counted.
    Stays,
    /// The person stopped before its turn.
    Stopped,
    /// The folder could not be read, or nothing in it could be deleted.
    DeleteFailed,
}

#[lists_codes]
impl FailureCode for FolderNotCleared {
    fn code(&self) -> &'static str {
        match self {
            Self::NotOffered => "build-output-not-offered",
            Self::ReadingUnknown => "build-output-reading-unknown",
            Self::NothingToClear => "build-output-nothing-to-clear",
            Self::Stays => "build-output-stays",
            Self::Stopped => "build-output-stopped",
            Self::DeleteFailed => "build-output-delete-failed",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotOffered | Self::DeleteFailed => FailureClass::Outside,
            Self::ReadingUnknown => FailureClass::Changed,
            Self::NothingToClear | Self::Stays | Self::Stopped => FailureClass::NotNow,
        }
    }
}
