use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::Turn;
use atlas_contract::wire;
use started_work::{Refusal, StartedWork};
use uuid::Uuid;

use super::failure::TaskFolderFailure;

/// Some paths by name, and how many more there are.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct NamedPaths {
    pub(crate) paths: Vec<String>,
    pub(crate) more: u32,
}

/// Why the folder is not cleared away: in it is something that would not come back.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum WhyItStays {
    /// An agent, another program or a shell that Atlas did not start works in it.
    Agent,
    Program,
    Terminal,
    /// Git was told to leave the worktree alone.
    Locked,
    /// A merge, a rebase or another act of Git is not finished.
    Unfinished,
    HoldsWorktree {
        named: NamedPaths,
    },
    Submodule,
    /// Git ignores these, and their names say that they hold a secret.
    Secret {
        named: NamedPaths,
    },
    /// Git ignores these, and the project's own folder does not have the same.
    OnlyHere {
        named: NamedPaths,
    },
    /// Git could not give these back as they are.
    CannotHold {
        named: NamedPaths,
    },
    /// Another program writes these now.
    BeingWritten {
        named: NamedPaths,
    },
    NoBranch,
    /// Git or the disk did not say.
    Untold,
}

/// The newest commit of a worktree, and what is in none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct InTheFolder {
    pub(crate) branch: String,
    pub(crate) head: String,
    pub(crate) files: Vec<String>,
}

pub(crate) struct ToClear<'a> {
    pub(crate) main: &'a Path,
    pub(crate) folder: &'a Path,
    pub(crate) seen: &'a InTheFolder,
    pub(crate) whose: &'a str,
    pub(crate) earlier: Option<&'a str>,
}

/// Where what was in the folder is held.
pub(crate) struct HeldAs<'a> {
    pub(crate) name: &'a str,
    pub(crate) changes: Option<&'a str>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ClearedAway {
    Gone,
    /// The worktree is gone, and the disk did not let the files in this folder go.
    Left(PathBuf),
    NotBegun,
    HoldsOthers,
    NotNoted,
}

/// A worktree whose folder is gone, and what is held of it.
pub(crate) struct ToMakeAgain<'a> {
    pub(crate) main: &'a Path,
    pub(crate) folder: &'a Path,
    pub(crate) branch: &'a str,
    pub(crate) head: &'a str,
    pub(crate) points_at: &'a str,
}

type ClearAway =
    fn(&Turn, &ToClear<'_>, &dyn Fn(&HeldAs<'_>) -> bool, &dyn Fn() -> bool) -> ClearedAway;

pub(crate) type Later = Box<dyn FnOnce() + Send>;

/// What others know and do. Each is described where it is written.
#[derive(Clone, Copy)]
pub(crate) struct Needs {
    /// What Git ignores there and goes for good, though the project's own folder has it too.
    pub(crate) what_goes: fn(&Path) -> Result<NamedPaths, WhyItStays>,
    pub(crate) in_the_folder: fn(&Path) -> Result<InTheFolder, WhyItStays>,
    pub(crate) clear_away: ClearAway,
    pub(crate) make_room: fn(&Turn, &ToMakeAgain<'_>) -> bool,
    /// Whether all is in the folder again, and nothing held any more.
    pub(crate) give_back: fn(&Turn, &Path, name: &str, commit: &str) -> bool,
    pub(crate) let_go: fn(&Turn, &Path, name: &str, commit: &str),
    /// Does it on a thread that nobody waits for.
    pub(crate) later: fn(Later),
}

#[derive(Clone)]
pub(crate) struct Reads {
    pub(super) work: StartedWork,
    pub(super) needs: Arc<Needs>,
}

impl Reads {
    pub(crate) fn of(work: StartedWork, needs: Needs) -> Self {
        Self {
            work,
            needs: Arc::new(needs),
        }
    }
}

pub(super) fn task_of(id: &str) -> Result<Uuid, TaskFolderFailure> {
    Uuid::parse_str(id).map_err(|_| TaskFolderFailure::NotThere)
}

pub(super) fn refused_as(why: &Refusal) -> TaskFolderFailure {
    match why {
        Refusal::Busy | Refusal::AgentRuns | Refusal::TerminalsRun | Refusal::Quitting => {
            TaskFolderFailure::InUse
        }
        Refusal::FolderMoved { .. } => TaskFolderFailure::BranchElsewhere,
        Refusal::BranchOpenHere { .. } => TaskFolderFailure::Stays,
        Refusal::NotSaved => TaskFolderFailure::NotSaved,
        Refusal::NotGranted => TaskFolderFailure::NotGranted,
        _ => TaskFolderFailure::NotThere,
    }
}
