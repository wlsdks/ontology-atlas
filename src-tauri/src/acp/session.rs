#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
pub(crate) mod agent_process;
pub(crate) mod bounded_line;
mod ending;
mod first_run;
pub(crate) mod fix_scope;
pub(crate) mod held_program;
pub(crate) mod hosted_agents;
mod kept_allows;
pub(crate) mod placement;
mod registry;
mod requests;
mod runtime_removal;
mod send;
pub(crate) mod shell_lookup;
mod start;
mod stream;
#[cfg(test)]
mod tests;

pub(crate) use ending::{PageGone, page_gone, terminate_all_acp_sessions};
pub(crate) use registry::{AcpSessions, HostedAgent};
pub(crate) use runtime_removal::BusyChat;

use crate::acp::launch::codex_config::VaultServer;
use crate::connectors;
use std::time::Duration;
use stream::AcpStream;
use tauri::{Manager, State};
use turn_judge::Asking;

/// How long a line waits for its agent to read it: as long as the screen waits for an answer
/// (`CALL_TIMEOUT_MS` in `acp-client.ts`), so its "not responding" message stays true.
const SEND_DEADLINE: Duration = Duration::from_secs(45);

#[expect(clippy::too_many_arguments, reason = "each is one the page names")]
#[tauri::command(async)]
pub(crate) fn acp_start(
    webview: tauri::Webview,
    sessions: State<'_, AcpSessions>,
    runtime_id: String,
    cwd: String,
    fix_id: Option<String>,
    vault_server_asks: bool,
    asks_every_write: bool,
    on_event: AcpStream,
) -> Result<String, String> {
    crate::blocking::in_place(|| {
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
            held_by: registry::HeldBy::Page,
        };
        let started = start::start(app, &sessions, page, asked)?;
        Ok(stream::tell_page(app, started, on_event))
    })
}

/// How the screen starts the agent of fix session `session_id` so its commands run in the agent's
/// own sandbox (`fix_scope::agent_start`); none for any other session, or an agent Atlas does not
/// know how to start that way.
#[tauri::command]
pub(crate) fn acp_fix_agent_start(
    sessions: State<'_, AcpSessions>,
    session_id: String,
) -> Result<Option<fix_scope::FixAgentStart>, String> {
    Ok(sessions.fix_session(&session_id)?.and_then(|fix| fix.agent))
}

/// The newline is appended here, or the peer waits forever. Off the main thread: an agent that
/// stops reading holds this send for at most `SEND_DEADLINE`, never the window.
#[tauri::command]
pub(crate) async fn acp_send(
    sessions: State<'_, AcpSessions>,
    session_id: String,
    line: String,
) -> Result<(), String> {
    sessions.is_of_a_page(&session_id)?;
    // Connector tokens become values only here; the resolved line then waits in this session's
    // queue, in memory, for at most `SEND_DEADLINE`. Ordinary lines pass after one substring
    // check, and a Keychain read may wait on a prompt.
    let line =
        crate::blocking::run_blocking(move || connectors::secrets::resolve_secret_refs(&line))
            .await?;
    sessions.send_line(&session_id, line, SEND_DEADLINE).await
}

#[tauri::command(async)]
pub(crate) fn acp_stop(sessions: State<'_, AcpSessions>, session_id: String) -> Result<(), String> {
    crate::blocking::in_place(|| {
        sessions.is_of_a_page(&session_id)?;
        // Distinguishes a stop the screen asked for from the child exiting on its own after stdin closes.
        log::info!("acp session {session_id} stop requested by the screen");
        sessions.stop(&session_id, agent_process::terminate_tree)
    })
}
