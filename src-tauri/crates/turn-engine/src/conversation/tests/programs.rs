//! The programs the recordings are of, and what a test has them say.

use agent_programs::{Adapter, adapter_of};
use serde_json::{Value, json};

pub(super) fn claude() -> Adapter {
    adapter_of("claude-acp")
}

pub(super) fn codex() -> Adapter {
    adapter_of("codex-acp")
}

/// The page's own scripts: Claude's modes, and a tool server's call asked for as Codex does.
pub(super) fn scripted() -> Adapter {
    Adapter {
        requests: codex().requests,
        ..claude()
    }
}

/// The answer to an opening, with the modes the recorded program lists.
pub(super) fn claude_opens_in(mode: &str) -> Value {
    let modes = ["default", "acceptEdits", "plan", "bypassPermissions"];
    opens_in(mode, &modes)
}

pub(super) fn opens_in(mode: &str, offered: &[&str]) -> Value {
    let offered: Vec<Value> = offered
        .iter()
        .map(|id| json!({ "id": id, "name": id }))
        .collect();
    json!({
        "sessionId": super::SESSION,
        "modes": { "currentModeId": mode, "availableModes": offered },
    })
}

/// The program's own word that it works or rests.
pub(super) fn state_told(state: &str) -> Value {
    sdk_told(json!({ "type": "system", "subtype": "session_state_changed", "state": state }))
}

pub(super) fn tasks_told(descriptions: &[&str]) -> Value {
    let tasks: Vec<Value> = descriptions
        .iter()
        .map(|words| json!({ "description": words }))
        .collect();
    sdk_told(json!({ "type": "system", "subtype": "background_tasks_changed", "tasks": tasks }))
}

fn sdk_told(message: Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "method": "_claude/sdkMessage",
        "params": { "sessionId": super::SESSION, "message": message },
    })
}
