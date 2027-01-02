//! Looked at before a start makes anything: whether the person's shell finds the agent's program. The shell
//! alone says so: an alias or a function is one too, and a program on the disk may lie where it does not look.

use std::ffi::OsString;
use std::path::Path;
use std::time::Duration;

use agent_accounts::{Account, Refusal as AccountRefusal};
use agent_talk::program::AgentProgram;
use confined_files::real_path;
use terminal_host::{Answered, Question};

use super::{Opens, StartedWork};
use crate::answers::Refusal;

/// How long a start waits for the first answer of a run of Atlas. Without one it goes on, and the task's
/// terminal says what the shell finds.
pub(super) const LONGEST_LOOK: Duration = Duration::from_secs(5);

impl StartedWork {
    /// Refuses on the shell's own no alone. Where this run of Atlas knows the program and it is still
    /// there, nobody is asked and the start waits for nothing.
    pub(super) fn check_program(
        &self,
        opens: Opens,
        account: Option<&Account>,
        project: &Path,
    ) -> Result<(), Refusal> {
        let Some(tool) = self.agent_of(opens) else {
            return Ok(());
        };
        let here = about_program(tool, account, Some(project));
        // An account of the list opens past every alias and function.
        let is_known = self.is_still_found(&about_program(tool, None, None), account.is_none())
            || self.is_still_found(&here, true);
        if is_known {
            return Ok(());
        }
        let is_over = || self.held().is_over;
        match self.ask_anew(&here, self.longest_look, is_over) {
            Some(Answered::NoProgram) if opens.other().is_some() => Err(Refusal::NoSuchAgent),
            Some(Answered::NoProgram) => Err(Refusal::Account {
                why: AccountRefusal::NoProgram,
            }),
            _ => Ok(()),
        }
    }

    /// What was said of it last, for a box that asks nobody: no word is no miss.
    pub(super) fn is_program_missing(&self, opens: Opens, project: &Path) -> bool {
        let Some(tool) = self.agent_of(opens) else {
            return false;
        };
        let anywhere = self.sign_ins.said_last(&about_program(tool, None, None));
        let here = about_program(tool, None, Some(project));
        anywhere == Some(Answered::NoProgram) && !self.is_still_found(&here, true)
    }

    fn agent_of(&self, opens: Opens) -> Option<&'static dyn AgentProgram> {
        match opens {
            Opens::Agent => Some(self.settings.program),
            Opens::Other(agent) => Some(agent),
            Opens::Shell => None,
        }
    }

    fn is_still_found(&self, question: &Question, counts_own_way: bool) -> bool {
        match self.sign_ins.said_last(question) {
            Some(Answered::Program { path, .. }) => {
                path.map_or(counts_own_way, |path| real_path(Path::new(&path)).is_ok())
            }
            _ => false,
        }
    }
}

fn about_program(
    tool: &'static dyn AgentProgram,
    account: Option<&Account>,
    folder: Option<&Path>,
) -> Question {
    Question {
        tool,
        account: account.map(|account| OsString::from(&account.folder)),
        folder: folder.map(Path::to_path_buf),
    }
}
