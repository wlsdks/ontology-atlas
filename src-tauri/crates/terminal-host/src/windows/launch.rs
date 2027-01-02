//! What a terminal is opened with: the person's shell, or the agent's own program with every word it is given as
//! an argument of its own.

use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use agent_talk::program::{HOOK_PROGRAM, MessageOption, PlainAgent, TalkProgram};
use confined_files::real_path;
use uuid::Uuid;

use super::account::Account;
use super::agent_file::{AgentFile, find};
use super::agent_marks::AgentMarks;
use super::command_line::CommandLine;
use super::environment::{Environment, of_the_system};
use super::pseudo_terminal::{Started, start};
use super::steps::{Becomes, Call, Refused, Steps};
use crate::hand_over::SETTINGS_FILE;
use crate::opening::LONGEST_FIRST_MESSAGE;
use crate::ruled_run::{NO_PROGRAM, RuledRun, RuledStart};
use crate::talk::Reporter;
use crate::terminals::OfTheLine;
use crate::{Opening, PlainStart, Program, Refusal, TalkStart};

pub(crate) struct Launch {
    pub(crate) agent: Option<&'static dyn TalkProgram>,
    /// Of an agent.
    pub(crate) marks: Option<AgentMarks>,
    steps: Steps,
}

/// What an agent is started with, whatever it is to do.
struct Starts<'a> {
    file: &'a Path,
    /// Go before all others.
    before: &'a [OsString],
}

impl Starts<'_> {
    fn with(&self, arguments: &[OsString]) -> Result<CommandLine, Refusal> {
        let arguments: Vec<OsString> = self.before.iter().chain(arguments).cloned().collect();
        CommandLine::of(self.file, &arguments).ok_or(Refusal::MessageNotCarried)
    }
}

impl Launch {
    /// `of_the_line` names the file of settings the agent is handed, which lies in the folder of its run.
    pub(crate) fn of(
        account: &Account,
        opening: &Opening,
        of_the_line: Option<OfTheLine>,
        reporter: Option<&Reporter>,
    ) -> Result<Self, Refusal> {
        let mut of_the_shell = Environment::of(account).map_err(Refusal::NotStarted)?;
        if let Some(of) = &opening.account
            && let Some(variable) = of.of.account_variable()
        {
            of_the_shell.set(variable, &of.folder);
        }
        let agent: Option<&'static dyn TalkProgram> = match &opening.program {
            Program::Shell | Program::Plain(..) => None,
            Program::Talk(program, _) => Some(*program),
            Program::Ruled(run) => Some(run.program),
        };
        let run_folder = of_the_line.map(|(_, settings)| PathBuf::from(settings));
        let run_folder = run_folder.as_deref().and_then(Path::parent);
        let mut of_the_agent = of_the_shell.clone();
        if let (Some(folder), Some(agent)) = (run_folder, agent) {
            if let Some(variable) = agent.names_the_folder_in() {
                of_the_agent.set(variable, folder);
            }
            if let Some(program) = reporter.and_then(Reporter::program) {
                of_the_agent.set(HOOK_PROGRAM, format!("\"{program}\""));
            }
        }
        let their_shell = || {
            let no_logo = [OsString::from("-NoLogo")];
            CommandLine::of(&account.shell, &no_logo).ok_or(Refusal::MessageNotCarried)
        };
        let command = opening.program.agent_command();
        let found = command.map(|command| {
            let folders = of_the_shell.folders_of_programs(account);
            find(command, &folders)
        });
        let (file, before) = match found {
            None | Some(AgentFile::NotThere) => (None, Vec::new()),
            Some(AgentFile::Is { program, arguments }) => (Some(program), arguments),
            Some(AgentFile::OfNoKnownForm(file)) => return Err(Refusal::UnknownProgramFile(file)),
        };
        let starts = file.as_deref().map(|file| Starts {
            file,
            before: &before,
        });
        let (calls, shell) = match &opening.program {
            Program::Shell => (VecDeque::new(), Some(their_shell()?)),
            Program::Talk(program, talk) => {
                let calls = talk_calls(*program, talk, starts.as_ref(), run_folder)?;
                (calls, Some(their_shell()?))
            }
            Program::Plain(agent, start) => {
                let call = plain_call(agent, start, starts.as_ref())?;
                (call.into_iter().collect(), Some(their_shell()?))
            }
            Program::Ruled(run) => {
                let folder = run_folder.ok_or_else(|| refused(ErrorKind::NotFound))?;
                let call = ruled_call(run, starts.as_ref(), folder, &mut of_the_agent)?;
                match call {
                    Some(call) => (VecDeque::from([call]), None),
                    None => (
                        VecDeque::new(),
                        Some(says_that_none_is_there(&of_the_shell)?),
                    ),
                }
            }
        };
        let steps = Steps {
            calls,
            refuses_with: agent.map_or(0, TalkProgram::refuses_with),
            shell,
            of_the_agent,
            of_the_shell,
        };
        Ok(Self {
            agent,
            marks: command.is_some().then(AgentMarks::new),
            steps,
        })
    }

    pub(crate) fn start(self, opening: &Opening) -> io::Result<Started> {
        start(self.steps, spelled_plainly(&opening.folder), opening.size)
    }
}

/// Not every program works in a folder that is spelled `\\?\C:\…`.
fn spelled_plainly(folder: &Path) -> PathBuf {
    let is_plain = !folder.as_os_str().as_encoded_bytes().starts_with(br"\\?\");
    if is_plain {
        return folder.to_path_buf();
    }
    real_path(folder).unwrap_or_else(|_| folder.to_path_buf())
}

fn refused(kind: ErrorKind) -> Refusal {
    Refusal::NotStarted(kind.into())
}

fn words(text: &str) -> Vec<OsString> {
    text.split_whitespace().map(Into::into).collect()
}

/// The person's own words, behind the mark that no option follows.
fn message_behind_a_mark(message: &str) -> [OsString; 2] {
    ["--".into(), message.into()]
}

fn is_carried(message: &str) -> Result<(), Refusal> {
    let is_carried = message.len() <= LONGEST_FIRST_MESSAGE && !message.contains('\0');
    is_carried.then_some(()).ok_or(Refusal::MessageNotCarried)
}

fn talk_calls(
    program: &dyn TalkProgram,
    talk: &TalkStart,
    starts: Option<&Starts<'_>>,
    run_folder: Option<&Path>,
) -> Result<VecDeque<Call>, Refusal> {
    let message = match talk {
        TalkStart::First { message, .. }
        | TalkStart::Continue { message, .. }
        | TalkStart::GoOnWith { message, .. } => message.as_str(),
        TalkStart::ContinueOrSpare { .. } => "",
    };
    is_carried(message)?;
    let Some(starts) = starts else {
        return Ok(VecDeque::new());
    };
    let settings = run_folder.map(|folder| {
        let settings = program.settings_word(SETTINGS_FILE);
        settings.argument(folder, &reads)
    });
    let settings = settings.transpose().map_err(Refusal::NotStarted)?;
    let call = |said: &str, message: &str, after| {
        let mut arguments = words(said);
        arguments.extend(settings.clone());
        if !message.trim().is_empty() {
            arguments.extend(message_behind_a_mark(message));
        }
        let line = starts.with(&arguments)?;
        Ok(Call { line, after })
    };
    let begins = |session: &Uuid| program.begins(&session.to_string());
    let goes_on = |session: &Uuid| program.goes_on(&session.to_string());
    let calls = match talk {
        TalkStart::First { session, .. } => vec![call(&begins(session), message, None)],
        TalkStart::Continue { session, .. } => vec![
            call(&goes_on(session), "", None),
            call(
                &begins(session),
                message,
                Some((Refused::Ever, Becomes::BegunAnew)),
            ),
        ],
        TalkStart::GoOnWith { session, .. } => vec![call(&goes_on(session), message, None)],
        TalkStart::ContinueOrSpare { session, spare } => vec![
            call(&goes_on(session), "", None),
            call(
                &goes_on(spare),
                "",
                Some((Refused::Early, Becomes::TheSpare)),
            ),
            call(
                &begins(spare),
                "",
                Some((Refused::Early, Becomes::BegunAnew)),
            ),
        ],
    };
    calls.into_iter().collect()
}

/// `None` where its program is not there.
fn plain_call(
    agent: &PlainAgent,
    start: &PlainStart,
    starts: Option<&Starts<'_>>,
) -> Result<Option<Call>, Refusal> {
    is_carried(&start.message)?;
    let Some(starts) = starts else {
        return Ok(None);
    };
    let arguments = agent.arguments(&start.session.to_string(), start.goes_on);
    let mut arguments: Vec<OsString> = arguments.into_iter().map(Into::into).collect();
    if !start.message.trim().is_empty() {
        match agent.first_message {
            MessageOption::Behind(option) => {
                arguments.extend([option.into(), OsString::from(&start.message)]);
            }
            MessageOption::Joined(option) => {
                arguments.push(format!("{option}{}", start.message).into());
            }
        }
    }
    let line = starts.with(&arguments)?;
    Ok(Some(Call { line, after: None }))
}

/// `None` where its program is not there.
fn ruled_call(
    run: &RuledRun,
    starts: Option<&Starts<'_>>,
    folder: &Path,
    environment: &mut Environment,
) -> Result<Option<Call>, Refusal> {
    is_carried(run.message.as_deref().unwrap_or_default())?;
    let begins = match &run.start {
        RuledStart::Anew(session) => run.program.begins(&session.to_string()),
        RuledStart::GoesOn(session) => run.program.goes_on(session.as_str()),
    };
    let call = run.program.ruled_call(&run.words(&begins));
    // Never without a rule: one that cannot be held to all of it is not started.
    let call = call.ok_or_else(|| refused(ErrorKind::Unsupported))?;
    for variable in call.variables {
        environment.set(variable, "1");
    }
    let Some(starts) = starts else {
        return Ok(None);
    };
    let arguments = call.arguments(folder, &reads);
    let mut arguments = arguments.map_err(Refusal::NotStarted)?;
    if let Some(message) = run.message_of_the_call() {
        arguments.extend(message_behind_a_mark(message));
    }
    let line = starts.with(&arguments)?;
    Ok(Some(Call { line, after: None }))
}

/// A file that Atlas has just written for the run.
fn reads(file: &Path) -> io::Result<String> {
    fs::read_to_string(file)
}

/// The terminal of a run ends with its agent, so without one it opens for this alone.
fn says_that_none_is_there(environment: &Environment) -> Result<CommandLine, Refusal> {
    let leaves = ["/d", "/c", "exit", &NO_PROGRAM.to_string()].map(OsString::from);
    let shell = of_the_system(environment, "cmd.exe");
    CommandLine::of(&shell, &leaves).ok_or(Refusal::MessageNotCarried)
}
