//! Claude, through `claude-agent-acp`. Recorded with 0.119.2.

use crate::{ModeNews, OpensIn, Program, RunningTurn, SignsIn};

pub(crate) const PROGRAM: Program = Program {
    id: "claude-acp",
    name: "Claude",
    provider: "Anthropic",
    command: "claude",
    signs_in: SignsIn::InAtlas,
    settings_make_it_ask: true,
    reads_servers_from: None,
    asking_mode: "default",
    opens_in: OpensIn::LastSeen,
    mode_news: ModeNews::BeforeTheAnswer,
    running_turn: RunningTurn::AsksFromNowOn,
};
