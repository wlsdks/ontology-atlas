//! Looked at before a start makes anything: whether the person's shell finds the agent's program. The shell
//! alone says so: an alias or a function is one too, and a program on the disk may lie where it does not look.

use std::ffi::OsString;
use std::path::Path;
use std::time::Duration;

use agent_accounts::{Account, Refusal as AccountRefusal};
use agent_talk::program::TalkProgram;
use confined_files::real_path;
use terminal_host::{Answered, Question};

use super::StartedWork;
use crate::answers::Refusal;

/// How long a start waits for the first answer of a run of Atlas. Without one it goes on, and the task's
/// terminal says what the shell finds.
pub(super) const LONGEST_LOOK: Duration = Duration::from_secs(5);

impl StartedWork {
    /// Refuses on the shell's own no alone. Where this run of Atlas knows the program and it is still
    /// there, nobody is asked and the start waits for nothing.
    pub(super) fn check_program(
        &self,
        program: &'static dyn TalkProgram,
        account: Option<&Account>,
        project: &Path,
    ) -> Result<(), Refusal> {
        let here = about(program, account, Some(project));
        // An account of the list opens past every alias and function.
        let is_known = self.is_still_found(&about(program, None, None), account.is_none())
            || self.is_still_found(&here, true);
        if is_known {
            return Ok(());
        }
        let is_over = || self.held().is_over;
        match self.ask_anew(&here, self.longest_look, is_over) {
            Some(Answered::NoProgram) => Err(Refusal::Account {
                why: AccountRefusal::NoProgram,
            }),
            _ => Ok(()),
        }
    }

    /// What was said of it last, for a box that asks nobody: no word is no miss.
    pub(super) fn is_program_missing(
        &self,
        program: &'static dyn TalkProgram,
        project: &Path,
    ) -> bool {
        let anywhere = self.sign_ins.said_last(&about(program, None, None));
        let here = about(program, None, Some(project));
        anywhere == Some(Answered::NoProgram) && !self.is_still_found(&here, true)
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

fn about(
    program: &'static dyn TalkProgram,
    account: Option<&Account>,
    folder: Option<&Path>,
) -> Question {
    Question {
        tool: program,
        account: account.map(|account| OsString::from(&account.folder)),
        folder: folder.map(Path::to_path_buf),
    }
}
