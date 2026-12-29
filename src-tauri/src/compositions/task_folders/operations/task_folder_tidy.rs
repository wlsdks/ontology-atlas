use std::time::{Duration, SystemTime};

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use confined_files::epoch_milliseconds;
use started_work::{HeldChanges, TaskWorktree, Tidied};
use uuid::Uuid;

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{
    ClearedAway, HeldAs, InTheFolder, Reads, ToClear, refused_as, task_of,
};

pub(crate) struct TaskFolderTidy;

#[wire(input)]
pub(crate) struct TaskFolderTidyInput {
    task: Text<36>,
}

/// What a person is shown before the press.
#[wire(output)]
pub(crate) struct TaskFolderTidyShown {
    /// Changed and new files that will be held.
    files: u32,
}

/// The folder as it stands, with every file by name. What they hold is compared to the byte in the act.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FolderSeen {
    pub(super) of: TaskWorktree,
    pub(super) holds: InTheFolder,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TaskFolderTidied {
    Whole,
    /// The worktree is gone, and the disk did not let these files of it go.
    LeftOnDisk {
        folder: String,
    },
}

impl Operation for TaskFolderTidy {
    const NAME: &'static str = "task_folder_tidy";
    const SUMMARY: &'static str = "Clears the folder of one task away, with what is uncommitted held in Git until it is brought back.";
}

impl Act for TaskFolderTidy {
    /// Git reads every file of the worktree, twice where one is changed.
    const DEADLINE: Duration = Duration::from_mins(1);
    type Input = TaskFolderTidyInput;
    type Shown = TaskFolderTidyShown;
    type Did = TaskFolderTidied;
    type Failure = TaskFolderFailure;
}

impl Reads {
    fn may_go(&self, of: &TaskWorktree) -> Result<(), TaskFolderFailure> {
        (self.needs.what_goes)(&of.folder)
            .map(drop)
            .map_err(|_| TaskFolderFailure::Stays)
    }
}

impl Performs<TaskFolderTidy> for Reads {
    type Target = Uuid;
    type Seen = FolderSeen;

    fn offer(&self, input: TaskFolderTidyInput, _: &Budget) -> OfferOf<TaskFolderTidy, Self> {
        let id = task_of(input.task.as_str()).map_err(Halt::Refused)?;
        let seen = Performs::<TaskFolderTidy>::look(self, &id).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: TaskFolderTidyShown {
                files: u32::try_from(seen.holds.files.len()).unwrap_or(u32::MAX),
            },
            targets: vec![(id, seen)],
        })
    }

    fn look(&self, id: &Uuid) -> Result<FolderSeen, TaskFolderFailure> {
        let of = self
            .work
            .task_worktree(*id)
            .map_err(|why| refused_as(&why))?;
        if !of.is_there {
            return Err(TaskFolderFailure::NotThere);
        }
        let holds = (self.needs.in_the_folder)(&of.folder).map_err(|_| TaskFolderFailure::Stays)?;
        self.may_go(&of)?;
        Ok(FolderSeen { of, holds })
    }

    fn recorded(id: &Uuid, seen: &FolderSeen) -> Record {
        Record::default()
            .in_repository(&seen.of.main)
            .name("task", &id.to_string())
            .name("branch", &seen.holds.branch)
            .name("sha", &seen.holds.head)
            .place("folder", &seen.of.folder)
    }

    fn word(did: &TaskFolderTidied) -> &'static str {
        match did {
            TaskFolderTidied::Whole => "done",
            TaskFolderTidied::LeftOnDisk { .. } => "done-and-left",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Uuid, FolderSeen>,
    ) -> Became<TaskFolderTidied, TaskFolderFailure> {
        let (id, FolderSeen { of, holds }) = (*cleared.target(), cleared.seen());
        let _claimed = match self.work.claim_folder(id) {
            Ok(claimed) => claimed,
            Err(why) => return Became::NotDone(refused_as(&why)),
        };
        let is_noted = |held: &HeldAs<'_>| {
            // The log has it before the line does, and both before anything leaves the folder.
            let found = Record::default().name("held", held.changes.unwrap_or(&holds.head));
            let tidied = Tidied {
                at: epoch_milliseconds(SystemTime::now()),
                main: of.main.clone(),
                head: holds.head.clone(),
                name: held.name.to_string(),
                changes: held.changes.map(|commit| HeldChanges {
                    commit: commit.to_string(),
                    files: holds.files.len(),
                }),
            };
            cleared.also_recorded(&found).is_ok() && self.work.set_tidied(id, Some(tidied)).is_ok()
        };
        let earlier = of.tidied.as_ref().and_then(|it| it.changes.as_ref());
        let what = ToClear {
            main: &of.main,
            folder: &of.folder,
            seen: holds,
            whose: &of.whose.to_string(),
            earlier: earlier.map(|changes| changes.commit.as_str()),
        };
        let went = (self.needs.clear_away)(cleared.turn(), &what, &is_noted, &|| {
            self.may_go(of).is_ok()
        });
        let why = match went {
            ClearedAway::Gone => return Became::Done(TaskFolderTidied::Whole),
            ClearedAway::Left(folder) => {
                let folder = folder.display().to_string();
                return Became::Done(TaskFolderTidied::LeftOnDisk { folder });
            }
            ClearedAway::NotBegun => {
                // Where the disk refuses even this, the row says that files are held, and one press on
                // it finds them all in the folder.
                let _ = self.work.set_tidied(id, of.tidied.clone());
                TaskFolderFailure::Stays
            }
            ClearedAway::HoldsOthers => TaskFolderFailure::HoldsOthers,
            ClearedAway::NotNoted => TaskFolderFailure::NotSaved,
        };
        Became::NotDone(why)
    }

    fn claims(targets: &[(Uuid, FolderSeen)]) -> Vec<Claim> {
        let of = targets.iter().map(|(_, seen)| &seen.of);
        of.flat_map(|of| [Claim::repository(&of.main), Claim::file(&of.folder)])
            .collect()
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "task_folder_tidy_tests.rs"]
pub(crate) mod tests;
