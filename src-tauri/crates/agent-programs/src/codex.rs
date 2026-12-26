//! Codex, through `codex-acp`. Recorded with 2.18.0.

use agent_talk::program::{AgentProgram, AsksWho, OnAccount, SignIn, SignInSaid, Tells};

use crate::{ModeNews, OpensIn, Program, RunningTurn, SignsIn};

const COMMAND: &str = "codex";

pub(crate) const PROGRAM: Program = Program {
    id: "codex-acp",
    name: "Codex",
    provider: "OpenAI",
    command: COMMAND,
    // It reads the terminal's own file through a link, so only its sign-in there helps.
    signs_in: SignsIn::InATerminal("codex login"),
    settings_make_it_ask: false,
    reads_servers_from: Some("codex-config"),
    asking_mode: "read-only",
    opens_in: OpensIn::AskingMode,
    mode_news: ModeNews::MaybeNone,
    running_turn: RunningTurn::GoesOnUnasked,
};

/// Codex as the person has it in their terminal. Its conversation is not heard there yet.
#[derive(Debug, Clone, Copy)]
pub struct Codex;

impl AgentProgram for Codex {
    fn name(&self) -> &'static str {
        PROGRAM.name
    }

    fn command(&self) -> &'static str {
        COMMAND
    }

    fn account_variable(&self) -> Option<&'static str> {
        None
    }

    fn asks_who(&self, _: OnAccount, tell: Tells<'_>) -> AsksWho {
        AsksWho {
            finds: format!("command -v {COMMAND}"),
            asks: format!(
                "atlas_told=$({COMMAND} login status </dev/null); atlas_left=$?; {}",
                tell("told", "$atlas_left:${atlas_told}")
            ),
        }
    }

    /// It names no address.
    fn who_it_named(&self, said: &SignInSaid<'_>) -> SignIn {
        match said.status {
            "0" => SignIn::SignedIn { address: None },
            "1" => SignIn::SignedOut,
            _ => SignIn::Unclear,
        }
    }
}
