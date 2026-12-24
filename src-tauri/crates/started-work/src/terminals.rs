//! The one place that knows the terminal host.

use std::path::Path;

use terminal_host::{
    ClaudeStart, Kind, Listed, MOST_TERMINALS, Opening, Program, Refusal as HostRefusal, Size,
    State, Terminals,
};
use uuid::Uuid;

use crate::answers::{Agent, Refusal, TaskTerminal, TerminalKind, UnopenedAgent};

/// What Claude Code is started for.
pub(crate) enum Conversation {
    First,
    Continue,
}

/// Every terminal of the app, the person's other ones too; `None` where Atlas runs none.
pub(crate) fn all(host: &Terminals) -> Option<Vec<TaskTerminal>> {
    Some(host.list().ok()?.into_iter().map(shown).collect())
}

pub(crate) fn is_full(terminals: &[TaskTerminal]) -> bool {
    terminals.iter().filter(|one| one.is_running).count() >= MOST_TERMINALS
}

fn shown(listed: Listed) -> TaskTerminal {
    TaskTerminal {
        id: listed.id,
        kind: match listed.kind {
            Kind::Shell => TerminalKind::Shell,
            Kind::Claude => TerminalKind::Claude,
        },
        is_running: listed.state == State::Running,
        agent: listed.agent.map(|agent| match agent {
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

pub(crate) fn open_agent(
    host: &Terminals,
    folder: &Path,
    size: Size,
    session: Uuid,
    message: String,
    conversation: &Conversation,
) -> Result<String, UnopenedAgent> {
    let start = match conversation {
        Conversation::First => ClaudeStart::First { session, message },
        Conversation::Continue => ClaudeStart::Continue { session, message },
    };
    open(host, folder, size, Program::Claude(start))
}

pub(crate) fn open_shell(
    host: &Terminals,
    folder: &Path,
    size: Size,
) -> Result<String, UnopenedAgent> {
    open(host, folder, size, Program::Shell)
}

fn open(
    host: &Terminals,
    folder: &Path,
    size: Size,
    program: Program,
) -> Result<String, UnopenedAgent> {
    let opening = Opening {
        folder: folder.to_path_buf(),
        size,
        program,
    };
    host.open(opening).map_err(|refusal| match refusal {
        HostRefusal::TooMany => UnopenedAgent::TooManyTerminals {
            most: MOST_TERMINALS,
        },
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
            UnopenedAgent::Ended => Self::Ended,
        }
    }
}
