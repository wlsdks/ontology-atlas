//! Terminals in a project's own folder, where no work was started: the person's shell and whatever they run
//! in it. The page names the project by the id this run of Atlas gave its folder, never the folder.

use std::path::{Path, PathBuf};

use confined_files::{ProbeFolder, real_path};
use terminal_host::Size;
use uuid::Uuid;

use super::StartedWork;
use crate::answers::Refusal;
use crate::project::Checkout;
use crate::project_commands::{ProjectCommand, commands_of};
use crate::terminals::{self, At};

/// The folder of one project in which terminals may open, for this run of Atlas.
pub(super) struct OwnFolder {
    id: Uuid,
    folder: PathBuf,
    terminals: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectFolder {
    /// [`StartedWork::open_terminal`] takes it as it takes a task's.
    pub id: Uuid,
    pub folder: PathBuf,
    /// `None` without Git, or while no branch is checked out.
    pub branch: Option<String>,
    pub commands: Vec<ProjectCommand>,
    /// Those that run, in the order they were opened.
    pub terminals: Vec<String>,
}

impl StartedWork {
    /// The folder of the project the person opened at `asked`: the top of its checkout where that was granted
    /// too, else the folder itself. It opens nothing.
    pub fn project_folder(&self, asked: &Path) -> Result<ProjectFolder, Refusal> {
        let listed = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        if !(self.settings.is_granted)(asked) {
            return Err(Refusal::NotGranted);
        }
        let (folder, branch) = match Checkout::granted(asked, &self.settings) {
            Ok(Checkout { top, git, .. }) => {
                let branch = git.line(&["symbolic-ref", "--quiet", "--short", "HEAD"]);
                (top, branch)
            }
            Err(_) => (asked.to_path_buf(), None),
        };
        let folder = self.stands_granted(&folder)?;
        let probe = ProbeFolder::open(&folder).map_err(|_| Refusal::FolderGone)?;
        let commands = commands_of(&probe);
        let mut held = self.held();
        let known = held.own_folders.iter().find(|one| one.folder == folder);
        let (id, terminals) = if let Some(own) = known {
            (own.id, own.terminals.clone())
        } else {
            let id = Uuid::new_v4();
            held.own_folders.push(OwnFolder {
                id,
                folder: folder.clone(),
                terminals: Vec::new(),
            });
            (id, Vec::new())
        };
        let runs = |id: &String| listed.iter().any(|one| one.id == *id && one.is_running);
        Ok(ProjectFolder {
            id,
            terminals: terminals.into_iter().filter(runs).collect(),
            folder,
            branch,
            commands,
        })
    }

    /// `None` where `id` is no project's. The shell is on the account that new tasks of the project open on, as
    /// a terminal of a task is. Where that cannot be told it is the terminal's own.
    pub(super) fn open_in_own_folder(
        &self,
        id: Uuid,
        size: Size,
    ) -> Option<Result<String, Refusal>> {
        let folder = {
            let held = self.held();
            let own = held.own_folders.iter().find(|one| one.id == id)?;
            own.folder.clone()
        };
        Some(self.open_shell_at(id, &folder, size))
    }

    fn open_shell_at(&self, id: Uuid, folder: &Path, size: Size) -> Result<String, Refusal> {
        // Another folder may stand there since, or a link to one.
        if self.stands_granted(folder)? != folder {
            return Err(Refusal::FolderReplaced);
        }
        let account = self.account_of_a_new_talk(folder).ok().flatten();
        let at = At {
            folder,
            account: account.as_ref(),
        };
        let terminal = terminals::open_shell(self.settings.program, &self.host, at, size)?;
        let mut held = self.held();
        if let Some(own) = held.own_folders.iter_mut().find(|one| one.id == id) {
            own.terminals.push(terminal.clone());
        }
        Ok(terminal)
    }

    /// Where `folder` leads, once the person gave Atlas that very place.
    fn stands_granted(&self, folder: &Path) -> Result<PathBuf, Refusal> {
        let real = real_path(folder).map_err(|_| Refusal::FolderGone)?;
        if (self.settings.is_granted)(&real) {
            Ok(real)
        } else {
            Err(Refusal::NotGranted)
        }
    }
}
