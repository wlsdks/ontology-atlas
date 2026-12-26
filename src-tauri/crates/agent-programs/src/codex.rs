//! Codex, through `codex-acp`. Recorded with 2.18.0.

use crate::{ModeNews, OpensIn, Program, RunningTurn, SignsIn};

pub(crate) const PROGRAM: Program = Program {
    id: "codex-acp",
    name: "Codex",
    provider: "OpenAI",
    command: "codex",
    // It reads the terminal's own file through a link, so only its sign-in there helps.
    signs_in: SignsIn::InATerminal("codex login"),
    settings_make_it_ask: false,
    reads_servers_from: Some("codex-config"),
    asking_mode: "read-only",
    opens_in: OpensIn::AskingMode,
    mode_news: ModeNews::MaybeNone,
    running_turn: RunningTurn::GoesOnUnasked,
};
