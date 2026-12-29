use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use started_work::TaskWorktree;
use uuid::Uuid;

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{Reads, ToMakeAgain, refused_as, task_of};

pub(crate) struct TaskFolderBringBack;

#[wire(input)]
pub(crate) struct TaskFolderBringBackInput {
    task: Text<36>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TaskFolderBroughtBack {
    Whole,
    /// The folder stands, and Git still holds this many files: others stand in their way there.
    FilesHeld {
        files: u32,
    },
}

impl Operation for TaskFolderBringBack {
    const NAME: &'static str = "task_folder_bring_back";
    const SUMMARY: &'static str =
        "Makes the folder of one task again where it was, with the files that were held.";
}

impl Act for TaskFolderBringBack {
    type Input = TaskFolderBringBackInput;
    type Shown = ();
    type Did = TaskFolderBroughtBack;
    type Failure = TaskFolderFailure;
}

impl Performs<TaskFolderBringBack> for Reads {
    type Target = Uuid;
    type Seen = TaskWorktree;

    fn offer(
        &self,
        input: TaskFolderBringBackInput,
        _: &Budget,
    ) -> OfferOf<TaskFolderBringBack, Self> {
        let id = task_of(input.task.as_str()).map_err(Halt::Refused)?;
        let seen = Performs::<TaskFolderBringBack>::look(self, &id).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(id, seen)],
        })
    }

    fn look(&self, id: &Uuid) -> Result<TaskWorktree, TaskFolderFailure> {
        let of = self
            .work
            .task_worktree(*id)
            .map_err(|why| refused_as(&why))?;
        if of.tidied.is_none() {
            return Err(TaskFolderFailure::NotThere);
        }
        Ok(of)
    }

    fn recorded(id: &Uuid, of: &TaskWorktree) -> Record {
        let record = Record::default()
            .in_repository(&of.main)
            .name("task", &id.to_string())
            .name("branch", &of.branch)
            .place("folder", &of.folder);
        match &of.tidied {
            Some(tidied) => record.name("held", tidied.points_at()),
            None => record,
        }
    }

    fn word(did: &TaskFolderBroughtBack) -> &'static str {
        match did {
            TaskFolderBroughtBack::Whole => "done",
            TaskFolderBroughtBack::FilesHeld { .. } => "folder-only",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Uuid, TaskWorktree>,
    ) -> Became<TaskFolderBroughtBack, TaskFolderFailure> {
        let (id, of, turn) = (*cleared.target(), cleared.seen(), cleared.turn());
        let Some(tidied) = &of.tidied else {
            return Became::NotDone(TaskFolderFailure::NotThere);
        };
        let _claimed = match self.work.claim_folder(id) {
            Ok(claimed) => claimed,
            Err(why) => return Became::NotDone(refused_as(&why)),
        };
        if !of.is_there {
            let back = ToMakeAgain {
                main: &of.main,
                folder: &of.folder,
                branch: &of.branch,
                head: &tidied.head,
                points_at: tidied.points_at(),
            };
            let has_room = (self.needs.make_room)(turn, &back);
            // A set-up that did not end well is on the task's row; the folder is good.
            if !has_room || self.work.make_again(turn, of).is_err() {
                return Became::NotDone(TaskFolderFailure::GitStopped);
            }
        }
        if let Some(changes) = &tidied.changes {
            if !(self.needs.give_back)(turn, &of.folder, &tidied.name, &changes.commit) {
                let files = u32::try_from(changes.files).unwrap_or(u32::MAX);
                return Became::Done(TaskFolderBroughtBack::FilesHeld { files });
            }
        } else {
            (self.needs.let_go)(turn, &of.main, &tidied.name, &tidied.head);
        }
        // A disk that does not take this leaves a row that says files are held; one press on it finds them
        // all in the folder.
        let _ = self.work.set_tidied(id, None);
        Became::Done(TaskFolderBroughtBack::Whole)
    }

    fn claims(targets: &[(Uuid, TaskWorktree)]) -> Vec<Claim> {
        let of = targets.iter().map(|(_, of)| of);
        of.flat_map(|of| [Claim::repository(&of.main), Claim::file(&of.folder)])
            .collect()
    }
}
