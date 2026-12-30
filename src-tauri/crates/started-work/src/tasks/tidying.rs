//! The folder of a work cleared away by a person's press, and made again. What may go and what is held of
//! it others decide (`compositions/task_folders`); here is which folder it is, that nothing opens in it
//! meanwhile, and what the work's line says.

use std::path::PathBuf;

use act_door::Turn;
use confined_files::is_same_folder;
use uuid::Uuid;

use super::coming_back::IsSaved;
use super::{Phase, StartedWork};
use crate::answers::{FolderTidied, Place, Refusal, SetUp, SetUpEnd};
use crate::kept_lines::WithoutALine;
use crate::making::check_out;
use crate::project::Checkout;
use crate::terminals;
use crate::tidied::Tidied;

/// The folder of one work, by what Git and the disk say now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskWorktree {
    pub id: Uuid,
    /// The work's first conversation, which names its line.
    pub whose: Uuid,
    /// The project's own checkout, which is never the work's folder.
    pub main: PathBuf,
    pub folder: PathBuf,
    pub branch: String,
    pub is_there: bool,
    pub tidied: Option<Tidied>,
}

/// The branch of one work, whatever runs in its folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskBranch {
    /// The project's own checkout.
    pub main: PathBuf,
    pub folder: PathBuf,
    pub branch: String,
    /// Atlas made it for the work. Else it is the person's own, or that is not known.
    pub is_made_here: bool,
    pub tidied: Option<Tidied>,
}

/// While it lives no terminal opens in the folder and the work stays on the list.
pub struct FolderClaimed<'a> {
    work: &'a StartedWork,
    id: Uuid,
}

impl Drop for FolderClaimed<'_> {
    fn drop(&mut self) {
        let mut held = self.work.held();
        if let Some(task) = held.find(self.id) {
            task.is_folder_claimed = false;
            // The next list asks Git where it stands.
            task.looked = None;
        }
        held.read = None;
    }
}

impl StartedWork {
    /// The folder of a work in which nothing of Atlas runs. It may be gone where it was cleared away.
    pub fn task_worktree(&self, id: Uuid) -> Result<TaskWorktree, Refusal> {
        self.bring_back();
        self.check_nothing_runs(id)?;
        self.worktree_now(id, false)
    }

    /// The same of a work that only goes for good: its branch may be open in another folder by now.
    pub fn task_worktree_that_went(&self, id: Uuid) -> Result<TaskWorktree, Refusal> {
        self.bring_back();
        self.check_nothing_runs(id)?;
        self.worktree_now(id, true)
    }

    /// The same while an agent or a terminal of the work runs there, to be read alone.
    pub fn task_worktree_in_use(&self, id: Uuid) -> Result<TaskWorktree, Refusal> {
        self.bring_back();
        self.worktree_now(id, false)
    }

    fn worktree_now(&self, id: Uuid, may_be_open_elsewhere: bool) -> Result<TaskWorktree, Refusal> {
        let place = self.place_now(id)?;
        let is_there = match place {
            Place::There => true,
            Place::Gone { .. } => false,
            Place::Moved { .. } if may_be_open_elsewhere => false,
            other => return Err(refused_for(other)),
        };
        let (asked, whose, folder, branch, tidied) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            (
                task.asked_in(),
                task.session,
                task.folder.clone(),
                task.branch.clone(),
                task.tidied.clone(),
            )
        };
        if !is_there && tidied.is_none() {
            return Err(Refusal::FolderGone);
        }
        let checkout = Checkout::granted(&asked, &self.settings)?;
        let main = checkout.folders.first().ok_or(Refusal::NoRepository)?;
        if main.is_bare || is_same_folder(&main.path, &folder) {
            return Err(Refusal::BranchOpenHere { folder });
        }
        Ok(TaskWorktree {
            id,
            whose,
            main: main.path.clone(),
            folder,
            branch,
            is_there,
            tidied,
        })
    }

    pub fn task_branch(&self, id: Uuid) -> Result<TaskBranch, Refusal> {
        self.bring_back();
        let (asked, of) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            let of = TaskBranch {
                main: PathBuf::new(),
                folder: task.folder.clone(),
                branch: task.branch.clone(),
                is_made_here: task.has_made_branch,
                tidied: task.tidied.clone(),
            };
            (task.asked_in(), of)
        };
        let checkout = Checkout::granted(&asked, &self.settings)?;
        let main = checkout.folders.first().ok_or(Refusal::NoRepository)?;
        Ok(TaskBranch {
            main: main.path.clone(),
            ..of
        })
    }

    fn check_nothing_runs(&self, id: Uuid) -> Result<(), Refusal> {
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let mut held = self.held();
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        match task.phase {
            Phase::Ready if !task.is_on_its_way() && !task.is_folder_claimed => {}
            Phase::Failed { .. } => return Err(Refusal::FolderGone),
            _ => return Err(Refusal::Busy),
        }
        let row = task.row(&terminals);
        if row.terminals.iter().any(terminals::holds_agent) {
            Err(Refusal::AgentRuns)
        } else if row.terminals.iter().any(|one| one.is_running) {
            Err(Refusal::TerminalsRun)
        } else {
            Ok(())
        }
    }

    /// Keeps the folder of the work for the caller alone. Refused while something runs there.
    pub fn claim_folder(&self, id: Uuid) -> Result<FolderClaimed<'_>, Refusal> {
        self.check_nothing_runs(id)?;
        let mut held = self.held();
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        // Taken off the list, it has no line to say where its files are.
        if task.line_taken_out.is_some() {
            return Err(Refusal::Unknown);
        }
        if std::mem::replace(&mut task.is_folder_claimed, true) {
            return Err(Refusal::Busy);
        }
        drop(held);
        let claimed = FolderClaimed { work: self, id };
        // One may have opened between the question and the claim.
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let mut held = self.held();
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        let row = task.row(&terminals);
        drop(held);
        if row.terminals.iter().any(|one| one.is_running) {
            return Err(Refusal::TerminalsRun);
        }
        Ok(claimed)
    }

    /// Has the work's line say that its folder is cleared away, or with `None` that nothing is held any
    /// more. Where the disk does not take it nothing changed.
    pub fn set_tidied(&self, id: Uuid, tidied: Option<Tidied>) -> Result<(), Refusal> {
        if !self.held.keeps_lines() {
            return Err(Refusal::NotSaved);
        }
        let before = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            let before = (task.tidied.clone(), task.let_go.clone());
            task.let_go = match (&tidied, &task.tidied) {
                (None, Some(let_go)) => Some(let_go.name.clone()),
                _ => None,
            };
            task.tidied = tidied;
            before
        };
        if self.held.save(id, WithoutALine::Write) == IsSaved::Yes {
            return Ok(());
        }
        if let Some(task) = self.held().find(id) {
            (task.tidied, task.let_go) = before;
        }
        Err(Refusal::NotSaved)
    }

    /// Makes the folder of `of` again, as a start makes one, with what the repository runs for a new one.
    /// The set-up in the answer did not end well, and the folder is good all the same.
    pub fn make_again(&self, turn: &Turn, of: &TaskWorktree) -> Result<Option<SetUp>, SetUp> {
        let should_stop = || self.held().is_over;
        let (folder, set_up) = check_out(
            turn,
            &of.main,
            &of.folder,
            &of.branch,
            self.most_time,
            &self.settings,
            &should_stop,
        );
        let Some(folder) = folder else {
            return Err(set_up.unwrap_or(SetUp {
                ended: SetUpEnd::Failed,
                said: Vec::new(),
            }));
        };
        if let Some(task) = self.held().find(of.id) {
            task.folder = folder;
            task.set_up.clone_from(&set_up);
        }
        Ok(set_up)
    }

    /// Another Atlas may have cleared the folder away, or brought it back, since this one read the line.
    pub(super) fn follow_tidied(&self, id: Uuid, is_there: bool) -> bool {
        let is_told = |held: &mut super::Held| held.find(id).is_some_and(|it| it.tidied.is_some());
        let is_tidied = is_told(&mut self.held());
        if is_tidied == is_there {
            let first = self.held().find(id).map(|task| task.session);
            if let Some(standing) = first.and_then(|first| self.held.standing(first))
                && let Some(task) = self.held().find(id)
                && !task.is_folder_claimed
            {
                task.tidied = standing.tidied;
            }
        }
        is_told(&mut self.held())
    }
}

/// Why nothing of a work's folder can be done where `place` is what Git and the disk say.
pub(super) fn refused_for(place: Place) -> Refusal {
    match place {
        Place::There | Place::Gone { .. } => Refusal::FolderGone,
        Place::Moved { to } => Refusal::FolderMoved { to },
        Place::NotItsCheckout => Refusal::FolderReplaced,
        Place::Unfinished => Refusal::FolderUnfinished,
        Place::Unknown => Refusal::FolderUnknown,
        Place::RepositoryNotFound => Refusal::NoRepository,
        Place::NotGranted => Refusal::NotGranted,
    }
}

impl super::Task {
    /// Where Git is asked about it.
    pub(super) fn asked_in(&self) -> PathBuf {
        match &self.tidied {
            Some(tidied) if !crate::project::is_something_at(&self.repository) => {
                tidied.main.clone()
            }
            _ => self.repository.clone(),
        }
    }

    /// What the row says of it. A folder that stands again and has everything is an ordinary one.
    pub(super) fn told_as_tidied(&self) -> Option<FolderTidied> {
        let tidied = self.tidied.as_ref()?;
        let files = tidied.changes.as_ref().map_or(0, |changes| changes.files);
        let stands = matches!(&self.looked, Some(looked) if looked.place == Place::There);
        (files > 0 || !stands).then_some(FolderTidied {
            at: tidied.at,
            files,
            name: tidied.name.clone(),
        })
    }
}
