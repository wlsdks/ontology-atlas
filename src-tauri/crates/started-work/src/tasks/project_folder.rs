//! Terminals in a project's own folder, where no work was started: the person's shell and whatever they run
//! in it. The page names the project by the id this run of Atlas gave its folder, never the folder.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use agent_accounts::{Account, Refusal as AccountRefusal};
use confined_files::{ProbeFolder, real_path};
use serde::{Deserialize, Serialize};
use terminal_host::Size;
use uuid::Uuid;

use super::{Held, StartedWork};
use crate::answers::Refusal;
use crate::git::Git;
use crate::project::Checkout;
use crate::project_commands::{ProjectCommand, commands_of};
use crate::terminals::{self, At};

/// The folder of one project in which terminals may open, for this run of Atlas.
pub(super) struct OwnFolder {
    id: Uuid,
    pub(super) folder: PathBuf,
    pub(super) terminals: Vec<Opened>,
}

pub(super) struct Opened {
    pub(super) terminal: String,
    pub(super) account: OnAccount,
    /// What was opened in it in place of the person's shell.
    pub(super) goes_on_with: Option<Uuid>,
}

/// What a shell was told of the account, by its folder.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum OnAccount {
    /// It is on the terminal's own, as Atlas could not read which one was chosen.
    Unknown,
    Terminals,
    Own(PathBuf),
}

impl OnAccount {
    pub(super) fn of(told: &Result<Option<Account>, AccountRefusal>) -> Self {
        match told {
            Err(_) => Self::Unknown,
            Ok(None) => Self::Terminals,
            Ok(Some(account)) => Self::Own(PathBuf::from(&account.folder)),
        }
    }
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
    pub terminals: Vec<OwnTerminal>,
    /// Which account the project's new tasks open on cannot be told, so a terminal here is on the terminal's own.
    pub is_account_unknown: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OwnTerminal {
    pub id: String,
    /// A terminal opened now would be on the same account.
    pub is_on_account: bool,
}

/// What a press can start in a folder, read as it is asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TerminalPlace {
    pub branch: Option<String>,
    pub commands: Vec<ProjectCommand>,
}

/// The programs that run in one terminal of a project's own folder, by their numbers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunningThere {
    pub terminal: String,
    pub programs: Vec<u32>,
}

impl Held {
    /// The one place of `folder`, new where nobody asked for it yet.
    pub(super) fn own_folder_at(&mut self, folder: &Path) -> Option<&mut OwnFolder> {
        let is_known = self.own_folders.iter().any(|one| one.folder == folder);
        if !is_known {
            self.own_folders.push(OwnFolder {
                id: Uuid::new_v4(),
                folder: folder.to_path_buf(),
                terminals: Vec::new(),
            });
        }
        let mut all = self.own_folders.iter_mut();
        all.find(|one| one.folder == folder)
    }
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
                let branch = branch_of(&git);
                (top, branch)
            }
            Err(_) => (asked.to_path_buf(), None),
        };
        let folder = self.stands_granted(&folder)?;
        let probe = ProbeFolder::open(&folder).map_err(|_| Refusal::FolderGone)?;
        let commands = commands_of(&probe);
        let account = OnAccount::of(&self.account_of_a_new_talk(&folder));
        let mut held = self.held();
        let own = held.own_folder_at(&folder).ok_or(Refusal::FolderGone)?;
        let runs = |one: &&Opened| {
            let mut listed = listed.iter();
            listed.any(|listed| listed.id == one.terminal && listed.is_running)
        };
        let terminals = own.terminals.iter().filter(runs).map(|one| OwnTerminal {
            id: one.terminal.clone(),
            is_on_account: one.account == account,
        });
        Ok(ProjectFolder {
            id: own.id,
            terminals: terminals.collect(),
            folder,
            branch,
            commands,
            is_account_unknown: account == OnAccount::Unknown,
        })
    }

    /// Of the folder in which [`StartedWork::open_terminal`] would open a terminal by this id.
    pub fn terminal_place(&self, id: Uuid) -> Result<TerminalPlace, Refusal> {
        let (folder, git) = if let Some(folder) = self.own_folder(id) {
            if self.stands_granted(&folder)? != folder {
                return Err(Refusal::FolderReplaced);
            }
            let checkout = Checkout::granted(&folder, &self.settings).ok();
            (folder, checkout.map(|checkout| checkout.git))
        } else {
            let folder = self.check_folder(id)?;
            let git = Git::at(&folder, (self.settings.environment)());
            (folder, Some(git))
        };
        let probe = ProbeFolder::open(&folder).map_err(|_| Refusal::FolderGone)?;
        Ok(TerminalPlace {
            branch: git.as_ref().and_then(branch_of),
            commands: commands_of(&probe),
        })
    }

    /// Every terminal in a project's own folder, with what runs there.
    pub fn project_terminals(&self) -> Vec<RunningThere> {
        let terminals: Vec<String> = {
            let held = self.held();
            let opened = held.own_folders.iter().flat_map(|own| &own.terminals);
            opened.map(|one| one.terminal.clone()).collect()
        };
        let there = terminals.into_iter().map(|terminal| RunningThere {
            programs: self.host.programs_in(&terminal),
            terminal,
        });
        there.filter(|one| !one.programs.is_empty()).collect()
    }

    /// Whether a line typed in this terminal now goes to its shell as a command. `None` where it cannot be told.
    pub fn awaits_a_line(&self, terminal: &str) -> Option<bool> {
        self.host.awaits_a_line(terminal).unwrap_or(Some(false))
    }

    /// The ports that the programs of these terminals listen on now, ascending and each once.
    pub fn ports_served_in<'a>(&self, terminals: impl Iterator<Item = &'a str>) -> Vec<u16> {
        let ports = terminals.flat_map(|terminal| self.host.ports_in(terminal));
        ports.collect::<BTreeSet<u16>>().into_iter().collect()
    }

    fn own_folder(&self, id: Uuid) -> Option<PathBuf> {
        let held = self.held();
        let own = held.own_folders.iter().find(|one| one.id == id)?;
        Some(own.folder.clone())
    }

    /// `None` where `id` is no project's. The shell is on the account that new tasks of the project open on, as
    /// a terminal of a task is. Where that cannot be told it is the terminal's own.
    pub(super) fn open_in_own_folder(
        &self,
        id: Uuid,
        size: Size,
    ) -> Option<Result<String, Refusal>> {
        let folder = self.own_folder(id)?;
        Some(self.open_shell_at(id, &folder, size))
    }

    fn open_shell_at(&self, id: Uuid, folder: &Path, size: Size) -> Result<String, Refusal> {
        // Another folder may stand there since, or a link to one.
        if self.stands_granted(folder)? != folder {
            return Err(Refusal::FolderReplaced);
        }
        let account = self.account_of_a_new_talk(folder);
        let on = OnAccount::of(&account);
        let account = account.ok().flatten();
        let at = At {
            folder,
            account: account.as_ref(),
        };
        let terminal = terminals::open_shell(self.settings.program, &self.host, at, size)?;
        self.owns_there(id, &terminal, on, None);
        Ok(terminal)
    }

    pub(super) fn owns_there(
        &self,
        id: Uuid,
        terminal: &str,
        account: OnAccount,
        goes_on_with: Option<Uuid>,
    ) {
        let mut held = self.held();
        if let Some(own) = held.own_folders.iter_mut().find(|one| one.id == id) {
            own.terminals.push(Opened {
                terminal: terminal.to_owned(),
                account,
                goes_on_with,
            });
        }
    }

    /// Whether the agent that was opened with this conversation in the folder runs still.
    pub(super) fn has_open_there(&self, id: Uuid, conversation: Uuid) -> Result<bool, Refusal> {
        let listed = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let held = self.held();
        let own = held.own_folders.iter().filter(|one| one.id == id);
        let mut with_it = own
            .flat_map(|own| &own.terminals)
            .filter(|one| one.goes_on_with == Some(conversation));
        Ok(with_it.any(|one| {
            let mut listed = listed.iter();
            listed.any(|listed| listed.id == one.terminal && terminals::holds_agent(listed))
        }))
    }

    /// Where `folder` leads, once the person gave Atlas that very place.
    pub(super) fn stands_granted(&self, folder: &Path) -> Result<PathBuf, Refusal> {
        let real = real_path(folder).map_err(|_| Refusal::FolderGone)?;
        if (self.settings.is_granted)(&real) {
            Ok(real)
        } else {
            Err(Refusal::NotGranted)
        }
    }
}

/// `None` while no branch is checked out.
fn branch_of(git: &Git) -> Option<String> {
    git.line(&["symbolic-ref", "--quiet", "--short", "HEAD"])
}
