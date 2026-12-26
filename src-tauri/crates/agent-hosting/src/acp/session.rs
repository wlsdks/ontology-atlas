#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
mod ending;
mod first_run;
pub mod fix_scope;
pub(crate) mod hand_server;
pub mod hosted_agents;
mod kept_allows;
pub(crate) mod placement;
mod registry;
mod requests;
mod runtime_removal;
mod send;
pub(crate) mod shell_lookup;
mod start;
mod stream;
#[cfg(any(test, feature = "test-hooks"))]
mod test_support;
#[cfg(test)]
mod tests;

pub use ending::{PageGone, page_gone, terminate_all_acp_sessions};
pub use hand_server::HandTurn;
pub use registry::{AcpSessions, HostedAgent};
pub(crate) use runtime_removal::BusyChat;

use agent_setup::launch::codex_config::VaultServer;
use agent_setup::{agent_process, connectors};
use std::time::Duration;
use stream::AcpStream;
use tauri::{Manager, State};
use turn_judge::Asking;

/// How long a line waits for its agent to read it: as long as the screen waits for an answer
/// (`CALL_TIMEOUT_MS` in `acp-client.ts`), so its "not responding" message stays true.
const SEND_DEADLINE: Duration = Duration::from_secs(45);

#[expect(clippy::too_many_arguments, reason = "each is one the page names")]
#[tauri::command(async)]
pub fn acp_start(
    webview: tauri::Webview,
    sessions: State<'_, AcpSessions>,
    runtime_id: String,
    cwd: String,
    fix_id: Option<String>,
    vault_server_asks: bool,
    asks_every_write: bool,
    may_have_hand: bool,
    on_event: AcpStream,
) -> Result<String, String> {
    actor_kit::blocking::in_place(|| {
        let app = webview.app_handle();
        let page = sessions.page_of(webview.label());
        let asked = start::Asked {
            runtime_id,
            cwd,
            fix_id,
            vault_server: if vault_server_asks {
                VaultServer::Handed
            } else {
                VaultServer::NotHanded
            },
            asking: if asks_every_write {
                Asking::EveryWrite
            } else {
                Asking::ByTheRule
            },
            may_have_hand,
        };
        let started = start::start(app, &sessions, page, asked)?;
        Ok(stream::tell_page(app, started, on_event))
    })
}

/// How the screen starts the agent of fix session `session_id` so its commands run in the agent's
/// own sandbox (`fix_scope::agent_start`); none for any other session, or an agent Atlas does not
/// know how to start that way.
#[tauri::command]
pub fn acp_fix_agent_start(
    sessions: State<'_, AcpSessions>,
    session_id: String,
) -> Result<Option<fix_scope::FixAgentStart>, String> {
    Ok(sessions.fix_session(&session_id)?.and_then(|fix| fix.agent))
}

/// `hand_turn` comes beside a prompt of a chat that may have the hand, and opens its turn there.
///
/// The newline is appended here, or the peer waits forever. Off the main thread: an agent that
/// stops reading holds this send for at most `SEND_DEADLINE`, never the window.
#[tauri::command]
pub async fn acp_send(
    sessions: State<'_, AcpSessions>,
    session_id: String,
    line: String,
    hand_turn: Option<HandTurn>,
) -> Result<(), String> {
    // Connector tokens become values only here; the resolved line then waits in this session's
    // queue, in memory, for at most `SEND_DEADLINE`. Ordinary lines pass after one substring
    // check, and a Keychain read may wait on a prompt.
    let line =
        command_pool::run_blocking(move || connectors::secrets::resolve_secret_refs(&line)).await?;
    sessions
        .send_line(&session_id, line, hand_turn, SEND_DEADLINE)
        .await
}

#[tauri::command(async)]
pub fn acp_stop(sessions: State<'_, AcpSessions>, session_id: String) -> Result<(), String> {
    actor_kit::blocking::in_place(|| {
        // Distinguishes a stop the screen asked for from the child exiting on its own after stdin closes.
        log::info!("acp session {session_id} stop requested by the screen");
        sessions.stop(&session_id, agent_process::terminate_tree)
    })
}
