use std::path::{Path, PathBuf};
use std::sync::Arc;

use act_door::Turn;
use atlas_contract::wire;
use started_work::{Refusal, StartedWork, Tidied};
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
    /// Git ignores these, and they are more than is held.
    TooMuch {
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
    /// It is on Atlas's list of folders itself.
    Opened,
    /// Git or the disk did not say.
    Untold,
}

/// The newest commit of a worktree, and what is in none.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct InTheFolder {
    pub(crate) branch: String,
    pub(crate) head: String,
    pub(crate) files: Vec<String>,
    /// Files Git ignores, without what a package manager or a build makes again.
    pub(crate) ignored: Vec<String>,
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

/// A branch as it stands, and what goes with it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchStands {
    pub(crate) at: String,
    /// Commits that no other branch and no tag has.
    pub(crate) only_here: usize,
    pub(crate) is_base: bool,
    pub(crate) open_in: Option<PathBuf>,
}

/// Told where all is held, or `None` where nothing is any more. Whether that is written down.
pub(crate) type IsNoted<'a> = &'a dyn Fn(Option<&HeldAs<'_>>) -> bool;

type ClearAway = fn(&Turn, &ToClear<'_>, IsNoted<'_>, &dyn Fn(&Path) -> bool) -> ClearedAway;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Room {
    /// The folder has its name again, with all in it.
    Back,
    Free,
    No,
}

/// The folder that held files come back into.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Into {
    Standing,
    /// This press made it.
    New,
    /// An earlier press made it and was cut off.
    HalfMade,
}

pub(crate) type Later = Box<dyn FnOnce() + Send>;

/// What others know and do. Each is described where it is written.
#[derive(Clone, Copy)]
pub(crate) struct Needs {
    /// Whether the person chose this very folder, or one in it, to open in Atlas.
    pub(crate) is_opened: fn(&Path) -> bool,
    /// What Git ignores there and has to be held too.
    pub(crate) ignored_files: fn(&Path) -> Result<Vec<String>, WhyItStays>,
    /// The same, whoever works in the folder.
    pub(crate) ignored_files_while_used: fn(&Path) -> Result<Vec<String>, WhyItStays>,
    /// The same once the folder has another name.
    pub(crate) ignored_files_of_moved: fn(&Path) -> Result<Vec<String>, WhyItStays>,
    /// Without the ignored files.
    pub(crate) in_the_folder: fn(&Path) -> Result<InTheFolder, WhyItStays>,
    pub(crate) clear_away: ClearAway,
    pub(crate) make_room: fn(&Turn, &ToMakeAgain<'_>) -> Room,
    /// Whether all is in the folder again. It is held still.
    pub(crate) give_back: fn(&Turn, &Path, &Tidied, Into) -> bool,
    pub(crate) let_go: fn(&Turn, &Path, name: &str, commit: &str),
    /// `None` where there is no such branch, an `Err` where Git did not say. `own` is the task's folder.
    pub(crate) branch: fn(&Path, branch: &str, own: &Path) -> Result<Option<BranchStands>, ()>,
    /// How many commits up to this one no branch and no tag has.
    pub(crate) on_no_branch: fn(&Path, commit: &str) -> Result<usize, ()>,
    /// Whether Atlas ended before Git forgot the worktree, all of which stands beside its place.
    pub(crate) was_cut_off: fn(folder: &Path, points_at: &str) -> bool,
    /// Only while it points at `at` and no checkout has it. Whether it is gone.
    pub(crate) end_branch: fn(&Turn, &Path, branch: &str, at: &str) -> bool,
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

    /// All that clearing `folder` away has to hold, or why it stays.
    pub(super) fn in_the_folder(&self, folder: &Path) -> Result<InTheFolder, WhyItStays> {
        self.in_a_folder(folder, self.needs.ignored_files)
    }

    /// The same before what works in `folder` has ended, which would only keep it until then.
    pub(super) fn in_the_used_folder(&self, folder: &Path) -> Result<InTheFolder, WhyItStays> {
        self.in_a_folder(folder, self.needs.ignored_files_while_used)
    }

    fn in_a_folder(
        &self,
        folder: &Path,
        ignored_files: fn(&Path) -> Result<Vec<String>, WhyItStays>,
    ) -> Result<InTheFolder, WhyItStays> {
        if (self.needs.is_opened)(folder) {
            return Err(WhyItStays::Opened);
        }
        let mut holds = (self.needs.in_the_folder)(folder)?;
        holds.ignored = ignored_files(folder)?;
        Ok(holds)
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
