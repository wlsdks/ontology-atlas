//! Codex, through `codex-acp`. Recorded with 2.18.0.

use agent_protocol::{Json, Meta, PermissionRequest, ToolCall};
use serde_json::Value;

use crate::asking::ServerCall;
use crate::conversation::{Adapter, OpensIn, RunningTurn};
use crate::modes::{ModeHabits, ModeNews};
use crate::requests::{Requests, TitleIs, ToldCall, word};
use crate::{Program, SignsIn};

pub(crate) const PROGRAM: Program = Program {
    id: "codex-acp",
    name: "Codex",
    provider: "OpenAI",
    command: "codex",
    // It reads the terminal's own file through a link, so only its sign-in there helps.
    signs_in: SignsIn::InATerminal("codex login"),
    settings_make_it_ask: false,
    reads_servers_from: Some("codex-config"),
    adapter: Adapter {
        modes: ModeHabits {
            news: ModeNews::MaybeNone,
            asks: &["read-only"],
            // `agent` wrote outside the folder with no card.
            never_asks: &["agent", "agent-full-access", "workspace-write"],
        },
        asking_mode: Some("read-only"),
        opens_in: OpensIn::AskingMode,
        // It takes the change, says so, and goes on writing unasked until the turn ends.
        running_turn: RunningTurn::GoesOnUnasked,
        never_ran,
        requests: Requests {
            title: TitleIs::MaybeAName,
            told_call,
            is_of_a_told_call,
            asking_server,
            ..Requests::UNKNOWN
        },
        ..Adapter::UNKNOWN
    },
};

/// It asks for a tool of a tool server without naming it, and tells server, tool and arguments with the
/// call before. A server's question that carries `codex_approval_kind`, as Atlas's own does before a
/// write, comes in the same shape.
fn is_of_a_told_call(request: &PermissionRequest) -> bool {
    is_marked(request.meta.as_ref(), "is_mcp_tool_approval")
}

fn told_call(call: &ToolCall) -> ToldCall {
    match &call.raw_input {
        Some(input) if is_marked(call.meta.as_ref(), "is_mcp_tool_call") => {
            server_call(input).map_or(ToldCall::Unsaid, ToldCall::OfAServer)
        }
        _ => ToldCall::Nothing,
    }
}

fn server_call(input: &Json) -> Option<ServerCall> {
    let arguments = input.member("arguments").filter(Json::is_object)?;
    let word_of = |name: &str| word(&input.member(name)?.parse::<String>().ok()?);
    Some(ServerCall {
        server: word_of("server")?,
        tool: word_of("tool")?,
        arguments,
    })
}

/// A refused command is told as failed, live and in the history, and its exit has no code: one that
/// failed has its own, and one stopped while it ran has -1.
fn never_ran(call: &ToolCall) -> bool {
    let exit = call
        .meta
        .as_ref()
        .and_then(|meta| meta.member("terminal_exit"));
    let code = exit.and_then(|exit| exit.member("exit_code"));
    code.is_some_and(|code| code.is_null())
}

/// Any other question of a server has an id of its own, no call, and the server beside it.
fn asking_server(call: &ToolCall) -> Option<String> {
    let id = call.tool_call_id.as_ref()?.as_str();
    let server = call.raw_input.as_ref()?.member("serverName")?;
    let server: Value = server.parse().ok()?;
    let server = server.as_str().filter(|_| id.starts_with("elicitation-"))?;
    Some(server.to_string())
}

fn is_marked(meta: Option<&Meta>, mark: &str) -> bool {
    let mark = meta.and_then(|meta| meta.member(mark));
    mark.is_some_and(|mark| mark.is_true())
}
