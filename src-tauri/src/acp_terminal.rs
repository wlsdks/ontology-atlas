//! ACP's client `terminal` methods for a fix or check conversation: each command runs inside
//! Atlas's own sandbox, writes confined to that fix's worktrees and the network denied, so it needs
//! no card (`docs/specs/2026-12-19-weeds-lens.md`).
//!
//! Not built yet: every method fails with `not-built`, so no command runs.

use serde::{Deserialize, Serialize};
use tauri::State;

const NOT_BUILT: &str = "not-built";

/// The terminals open while the app runs, by id.
#[derive(Default)]
pub(crate) struct AcpTerminals {}

/// One variable of a command's environment, as ACP sends it.
#[derive(Debug, Deserialize)]
#[expect(dead_code, reason = "the stub runs nothing, so it reads no variable")]
pub(crate) struct TerminalEnvVariable {
    name: String,
    value: String,
}

/// A started command.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalCreated {
    terminal_id: String,
}

/// How a command ended.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalExit {
    exit_code: Option<i32>,
    signal: Option<String>,
}

/// A command's output so far.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalOutput {
    output: String,
    truncated: bool,
    exit_status: Option<TerminalExit>,
}

/// Starts `command` for the session `session_id`.
#[tauri::command]
pub(crate) async fn acp_terminal_create(
    _terminals: State<'_, AcpTerminals>,
    session_id: String,
    command: String,
    args: Vec<String>,
    env: Vec<TerminalEnvVariable>,
    cwd: Option<String>,
    output_byte_limit: Option<u64>,
) -> Result<TerminalCreated, String> {
    let _ = (session_id, command, args, env, cwd, output_byte_limit);
    Err(NOT_BUILT.to_string())
}

#[tauri::command]
pub(crate) async fn acp_terminal_output(
    _terminals: State<'_, AcpTerminals>,
    terminal_id: String,
) -> Result<TerminalOutput, String> {
    let _ = terminal_id;
    Err(NOT_BUILT.to_string())
}

/// Waits until the command ends.
#[tauri::command]
pub(crate) async fn acp_terminal_wait(
    _terminals: State<'_, AcpTerminals>,
    terminal_id: String,
) -> Result<TerminalExit, String> {
    let _ = terminal_id;
    Err(NOT_BUILT.to_string())
}

#[tauri::command]
pub(crate) async fn acp_terminal_kill(
    _terminals: State<'_, AcpTerminals>,
    terminal_id: String,
) -> Result<(), String> {
    let _ = terminal_id;
    Err(NOT_BUILT.to_string())
}

#[tauri::command]
pub(crate) async fn acp_terminal_release(
    _terminals: State<'_, AcpTerminals>,
    terminal_id: String,
) -> Result<(), String> {
    let _ = terminal_id;
    Err(NOT_BUILT.to_string())
}
