//! What a terminal is opened with: the person's shell, or a shell with the one line that starts an agent.

use std::ffi::{OsStr, OsString};
use std::io;
use std::path::PathBuf;

use agent_talk::program::{HOOK_PROGRAM, OnAccount, TalkProgram};
use machine_calls::process_key::ProcessKey;

use crate::account::Account;
use crate::agent_line::{HandsOver, account_variables, agent_line};
use crate::agent_marks::AgentMarks;
use crate::environment::environment;
use crate::plain_line::plain_line;
use crate::pseudo_terminal::{Start, Started, start};
use crate::ruled_line::ruled_line;
use crate::talk::Reporter;
use crate::terminals::{OfTheLine, login_name, of_atlas};
use crate::{Opening, Program, Refusal};

pub(crate) struct Launch {
    pub(crate) agent: Option<&'static dyn TalkProgram>,
    /// Those of Atlas's line, where there is one.
    pub(crate) marks: Option<AgentMarks>,
    shell: PathBuf,
    line: Option<String>,
    environment: Vec<(&'static str, OsString)>,
}

impl Launch {
    /// `of_the_line` names what the agent is handed.
    pub(crate) fn of(
        account: &Account,
        opening: &Opening,
        of_the_line: Option<OfTheLine>,
        reporter: Option<&Reporter>,
    ) -> Result<Self, Refusal> {
        let mut environment = environment(account, &opening.folder, of_atlas);
        let marks = AgentMarks::new();
        let on = match opening.account {
            Some(_) => OnAccount::OfTheList,
            None => OnAccount::TheTerminals,
        };
        let (agent, told) = match &opening.program {
            Program::Shell => (None, None),
            Program::Talk(program, start) => {
                let hands_over = match (&opening.other_rules, &of_the_line) {
                    (Some(_), _) => HandsOver::OrStartsNothing,
                    (None, Some(_)) => HandsOver::WhereItTakesThem,
                    (None, None) => HandsOver::Nothing,
                };
                let model = opening.model.as_ref();
                let shell = &account.shell;
                let told = agent_line(shell, *program, start, on, model, hands_over, &marks)?;
                (Some(*program), Some(told))
            }
            Program::Plain(agent, start) => (
                None,
                Some(plain_line(&account.shell, agent, start, &marks)?),
            ),
            Program::Ruled(run) => {
                let told = ruled_line(&account.shell, run, on, &marks)?;
                (Some(run.program), Some(told))
            }
        };
        let (shell, line) = match told {
            None => (account.shell.clone(), None),
            Some(told) => {
                environment.extend(told.variable);
                environment.extend(of_the_line);
                let program = reporter.and_then(Reporter::program);
                environment.extend(program.map(|program| (HOOK_PROGRAM, program.into())));
                (told.shell, Some(told.line))
            }
        };
        environment.extend(account_variables(opening.account.as_ref(), line.is_some()));
        Ok(Self {
            agent,
            marks: line.is_some().then_some(marks),
            shell,
            line,
            environment,
        })
    }

    pub(crate) fn start(self, opening: &Opening) -> io::Result<Started> {
        let arguments = self.line.as_ref();
        let arguments = arguments.map(|line| ["-i", "-c", line].map(OsStr::new));
        start(Start {
            program: &self.shell,
            called: login_name(&self.shell),
            arguments: arguments.into_iter().flatten().collect(),
            environment: self.environment,
            folder: &opening.folder,
            size: opening.size,
        })
    }
}

impl Started {
    /// Not collected yet, so its number is its own whatever has become of it.
    pub(crate) fn key(&self) -> io::Result<ProcessKey> {
        ProcessKey::of_child(&self.program).map_err(|error| io::Error::other(error.to_string()))
    }
}
