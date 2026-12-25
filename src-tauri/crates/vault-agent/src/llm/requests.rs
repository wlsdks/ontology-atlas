//! The commands of a request's ticket. The tickets themselves are `model_calls::requests`'.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::time::Instant;

pub(crate) use model_calls::requests::{cancel_owner, registry};

#[tauri::command]
pub fn llm_chat_prepare(window: tauri::WebviewWindow) -> Result<String, String> {
    registry().prepare(window.label(), Instant::now())
}
/// Stop: the ticket's request ends, and an agent turn holding the ticket halts before this
/// returns, so a Send right after it finds that turn stopping, not running.
pub(crate) fn cancel(owner: &str, id: &str) -> bool {
    let cancelled = registry().cancel(owner, id);
    super::agent_turn::command::stop_turn(owner, id) || cancelled
}
#[tauri::command]
pub fn llm_chat_cancel(window: tauri::WebviewWindow, request_id: String) -> bool {
    cancel(window.label(), &request_id)
}
