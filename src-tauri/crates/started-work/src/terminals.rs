//! The one place that knows the terminal host.

use std::path::Path;
use std::sync::Arc;

use agent_accounts::Account;
use agent_talk::program::{AgentProgram, ModelName, PlainAgent, TalkProgram};
use terminal_host::{
    AccountFolder, HearsTalk, JudgesCalls, Kind, Listed, Opening, OtherRules, PlainStart, Program,
    Refusal as HostRefusal, Size, State, StatusLine, TalkStart, Terminals,
};
use uuid::Uuid;

use crate::answers::{Agent, Refusal, TaskTerminal, TerminalKind, ToldState, UnopenedAgent};

/// Where a task's terminals open: in its folder, on its account.
#[derive(Clone, Copy)]
pub(crate) struct At<'a> {
    pub(crate) folder: &'a Path,
    /// None for the terminal's own.
    pub(crate) account: Option<&'a Account>,
}

/// Whom Claude Code tells how much of the plan is used and what it says, and what it is told itself.
#[derive(Default)]
pub(crate) struct Told {
    pub(crate) status_line: Option<StatusLine>,
    pub(crate) talk: Option<Arc<dyn HearsTalk>>,
    pub(crate) model: Option<ModelName>,
    pub(crate) other_rules: Option<OtherRules>,
    pub(crate) judge: Option<Arc<dyn JudgesCalls>>,
}

/// What Claude Code is started for.
#[derive(Clone, Copy)]
pub(crate) enum Conversation {
    First,
    Continue,
    /// The task's own conversation with the person's next message, and none in its place.
    With,
    /// The task's own conversation, and where Claude Code refuses it the one under this id.
    OrSpare(Uuid),
}

impl Conversation {
    pub(crate) fn start(self, session: Uuid, message: String) -> TalkStart {
        match self {
            Self::First => TalkStart::First { session, message },
            Self::Continue => TalkStart::Continue { session, message },
            Self::With => TalkStart::GoOnWith { session, message },
            Self::OrSpare(spare) => TalkStart::ContinueOrSpare { session, spare },
        }
    }
}

/// Every terminal of the app, the person's other ones too; `None` where Atlas runs none.
pub(crate) fn all(host: &Terminals) -> Option<Vec<TaskTerminal>> {
    Some(host.list().ok()?.into_iter().map(shown).collect())
}

fn shown(listed: Listed) -> TaskTerminal {
    TaskTerminal {
        id: listed.id,
        kind: match listed.kind {
            Kind::Shell => TerminalKind::Shell,
            Kind::Agent => TerminalKind::Agent,
        },
        is_running: listed.state == State::Running,
        told: listed.told.map(Into::into),
        began_anew: listed.began_anew,
        is_spare: listed.is_spare,
        agent: listed.agent.map(|agent| match agent {
            terminal_host::Agent::Left(_) if listed.takes_no_other_rules => {
                Agent::TakesNoOtherRules
            }
            terminal_host::Agent::Starting => Agent::Starting,
            terminal_host::Agent::Running => Agent::Running,
            terminal_host::Agent::Paused => Agent::Paused,
            terminal_host::Agent::Left(127) => Agent::NotFound,
            terminal_host::Agent::Left(status) => Agent::Ended { status },
        }),
    }
}

/// Whether a second Claude Code would meet this one.
pub(crate) fn holds_agent(terminal: &TaskTerminal) -> bool {
    terminal.is_running
        && matches!(
            terminal.agent,
            Some(Agent::Starting | Agent::Running | Agent::Paused)
        )
}

/// Whether an agent that Atlas only starts says that it took up what it was given.
pub(crate) fn has_worked(terminal: &TaskTerminal) -> bool {
    let state = terminal.told.as_ref().and_then(|told| told.state);
    matches!(
        state,
        Some(ToldState::Working | ToldState::Done | ToldState::Failed)
    )
}

/// Whether no Claude Code was started here: the shell never came to it, or knows none. How one that
/// was started left proves nothing: 1 is a No to "Trust this folder?", a broken settings file, and
/// whatever the person's own `claude` makes of it.
pub(crate) fn started_none(terminal: &TaskTerminal) -> bool {
    match terminal.agent {
        Some(Agent::NotFound | Agent::TakesNoOtherRules) => true,
        Some(Agent::Starting) => !terminal.is_running,
        _ => false,
    }
}

/// Claude Code neither went on with the conversation nor began it, which may be because it exists.
pub(crate) fn is_stuck(terminal: &TaskTerminal, program: &dyn TalkProgram) -> bool {
    terminal.began_anew
        && terminal.agent == {
            let status = program.refuses_with();
            Some(Agent::Ended { status })
        }
}

pub(crate) fn open_agent(
    program: &'static dyn TalkProgram,
    host: &Terminals,
    place: At<'_>,
    size: Size,
    start: TalkStart,
    told: Told,
) -> Result<String, UnopenedAgent> {
    let account = account_folder(program, place);
    open(
        host,
        place,
        size,
        Program::Talk(program, start),
        account,
        told,
    )
}

pub(crate) fn open_other_agent(
    agent: &'static PlainAgent,
    host: &Terminals,
    folder: &Path,
    size: Size,
    start: PlainStart,
) -> Result<String, UnopenedAgent> {
    let at = At {
        folder,
        account: None,
    };
    let program = Program::Plain(agent, start);
    open(host, at, size, program, None, Told::default())
}

pub(crate) fn account_folder(
    program: &'static dyn AgentProgram,
    place: At<'_>,
) -> Option<AccountFolder> {
    let account = place.account?;
    Some(AccountFolder {
        of: program,
        folder: account.folder.clone().into(),
    })
}

pub(crate) fn open_shell(
    program: &'static dyn AgentProgram,
    host: &Terminals,
    place: At<'_>,
    size: Size,
) -> Result<String, UnopenedAgent> {
    let account = account_folder(program, place);
    open(host, place, size, Program::Shell, account, Told::default())
}

fn open(
    host: &Terminals,
    place: At<'_>,
    size: Size,
    program: Program,
    account: Option<AccountFolder>,
    told: Told,
) -> Result<String, UnopenedAgent> {
    let opening = Opening {
        folder: place.folder.to_path_buf(),
        size,
        program,
        account,
        status_line: told.status_line,
        talk: told.talk,
        model: told.model,
        other_rules: told.other_rules,
        judge: told.judge,
    };
    host.open(opening).map_err(|refusal| match refusal {
        HostRefusal::TooMany => UnopenedAgent::TooManyTerminals {
            most: host.limit_reached(),
        },
        HostRefusal::UnknownProgramFile(file) => UnopenedAgent::UnknownProgramFile { file },
        refusal => UnopenedAgent::NoTerminal {
            reason: refusal.to_string(),
        },
    })
}

impl From<UnopenedAgent> for Refusal {
    fn from(why: UnopenedAgent) -> Self {
        match why {
            UnopenedAgent::TooManyTerminals { most } => Self::TooManyTerminals { most },
            UnopenedAgent::NoTerminal { reason } => Self::NoTerminal { reason },
            UnopenedAgent::UnknownProgramFile { file } => Self::UnknownProgramFile { file },
            UnopenedAgent::Account { why } => Self::Account { why },
            UnopenedAgent::Ended => Self::Ended,
            UnopenedAgent::Folder(why) => why,
        }
    }
}
