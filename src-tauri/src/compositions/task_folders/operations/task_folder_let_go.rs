use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use started_work::{TaskWorktree, Tidied};
use uuid::Uuid;

use crate::compositions::task_folders::failure::TaskFolderFailure;
use crate::compositions::task_folders::reads::{BranchStands, Reads, refused_as, task_of};

pub(crate) struct TaskFolderLetGo;

#[wire(input)]
pub(crate) struct TaskFolderLetGoInput {
    task: Text<36>,
    /// The newest commit of the branch as the person was told of it, only to be compared: one that went on
    /// is refused. `None` keeps the branch, as one stays that work is merged into or that is open.
    branch_tip: Option<Text<64>>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum TaskFolderLetGone {
    Whole,
    /// All of it is gone, and the disk kept the task on the list.
    StillListed,
}

/// A task whose folder is gone already, and the branch that goes too.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LastOfATask {
    of: TaskWorktree,
    tidied: Tidied,
    branch: Option<BranchStands>,
}

impl Operation for TaskFolderLetGo {
    const NAME: &'static str = "task_folder_let_go";
    const SUMMARY: &'static str = "Deletes what is left of one task whose folder was cleared away: the files that were held, its branch where that was asked, and its line on the list.";
}

impl Act for TaskFolderLetGo {
    type Input = TaskFolderLetGoInput;
    type Shown = ();
    type Did = TaskFolderLetGone;
    type Failure = TaskFolderFailure;
}

impl Performs<TaskFolderLetGo> for Reads {
    type Target = (Uuid, Option<String>);
    type Seen = LastOfATask;

    fn offer(&self, input: TaskFolderLetGoInput, _: &Budget) -> OfferOf<TaskFolderLetGo, Self> {
        let id = task_of(input.task.as_str()).map_err(Halt::Refused)?;
        let branch_tip = input.branch_tip.map(|at| at.as_str().to_owned());
        let target = (id, branch_tip);
        let seen = Performs::<TaskFolderLetGo>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(
        &self,
        (id, branch_tip): &(Uuid, Option<String>),
    ) -> Result<LastOfATask, TaskFolderFailure> {
        let of = self
            .work
            .task_worktree_that_went(*id)
            .map_err(|why| refused_as(&why))?;
        let tidied = of.tidied.clone().ok_or(TaskFolderFailure::NotThere)?;
        if of.is_there {
            return Err(TaskFolderFailure::Stays);
        }
        if (self.needs.was_cut_off)(&of.folder, tidied.points_at()) {
            return Err(TaskFolderFailure::CutOff);
        }
        let branch = if let Some(told) = branch_tip {
            let stands = (self.needs.branch)(&of.main, &of.branch, &of.folder);
            let stands = stands.map_err(|()| TaskFolderFailure::GitStopped)?;
            let goes = stands.filter(|it| !it.is_base && it.open_in.is_none());
            if goes.as_ref().is_some_and(|it| it.at != *told) {
                return Err(TaskFolderFailure::WentOn);
            }
            goes
        } else {
            None
        };
        Ok(LastOfATask { of, tidied, branch })
    }

    /// The hashes are the way back for as long as Git keeps what no name holds.
    fn recorded((id, _): &(Uuid, Option<String>), seen: &LastOfATask) -> Record {
        let record = Record::default()
            .in_repository(&seen.of.main)
            .name("task", &id.to_string())
            .name("branch", &seen.of.branch)
            .name("held", seen.tidied.points_at());
        match &seen.branch {
            Some(branch) => record.name("sha", &branch.at),
            None => record,
        }
    }

    fn word(did: &TaskFolderLetGone) -> &'static str {
        match did {
            TaskFolderLetGone::Whole => "done",
            TaskFolderLetGone::StillListed => "done-and-listed",
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, (Uuid, Option<String>), LastOfATask>,
    ) -> Became<TaskFolderLetGone, TaskFolderFailure> {
        let (id, seen, turn) = (cleared.target().0, cleared.seen(), cleared.turn());
        let (of, tidied) = (&seen.of, &seen.tidied);
        let claimed = match self.work.claim_folder(id) {
            Ok(claimed) => claimed,
            Err(why) => return Became::NotDone(refused_as(&why)),
        };
        // A line that cannot be written is found out before anything goes.
        if self.work.set_tidied(id, of.tidied.clone()).is_err() {
            return Became::NotDone(TaskFolderFailure::NotSaved);
        }
        // First, as only this can be refused. A press cut off after it still finds all that was held.
        if let Some(branch) = &seen.branch
            && !(self.needs.end_branch)(turn, &of.main, &of.branch, &branch.at)
        {
            return Became::NotDone(TaskFolderFailure::GitStopped);
        }
        if self.work.set_tidied(id, None).is_err() {
            return Became::Unknown;
        }
        (self.needs.let_go)(turn, &of.main, &tidied.name, tidied.points_at());
        drop(claimed);
        Became::Done(match self.work.take_off(id) {
            Ok(()) => TaskFolderLetGone::Whole,
            Err(_) => TaskFolderLetGone::StillListed,
        })
    }

    fn claims(targets: &[((Uuid, Option<String>), LastOfATask)]) -> Vec<Claim> {
        let of = targets.iter().map(|(_, seen)| &seen.of);
        of.flat_map(|of| [Claim::repository(&of.main), Claim::file(&of.folder)])
            .collect()
    }
}
