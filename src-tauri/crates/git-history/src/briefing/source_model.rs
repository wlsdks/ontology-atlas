//! The question about commits and pull requests as the app asks it: where its line goes, whose Stop
//! ends it and on which thread it runs, with the check of the address it goes to. The question itself is
//! `model_calls::chat::source`'s.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use model_calls::chat::LlmChatEcho;
use model_calls::chat::source::{SourceModelCapacity, SourceQuestion, answer, capacity};
use model_calls::llm_audit::AuditToolReply;
use model_calls::requests::registry;
use model_calls::verify::{LlmVerifyResult, verify_address};

/// Finds every tool reply a body carries, for its line in the log.
#[derive(Clone, Copy)]
pub struct ToolReplies(pub fn(&str) -> Vec<AuditToolReply>);

/// Where a question about sources writes its line: the app's own folder, since no vault is open to it.
pub(crate) fn source_audit_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "audit-blocked:app-data-unavailable")?
        .join("source-briefing");
    std::fs::create_dir_all(&root).map_err(|_| "audit-blocked:app-data-unavailable")?;
    let metadata =
        std::fs::symlink_metadata(&root).map_err(|_| "audit-blocked:app-data-unavailable")?;
    if !metadata.is_dir() || metadata.file_type().is_symlink() {
        return Err("audit-blocked:app-data-unavailable".into());
    }
    Ok(root)
}
#[tauri::command(async)]
pub fn source_model_capacity(
    app: tauri::AppHandle,
    base_url: String,
    model: String,
) -> Result<SourceModelCapacity, String> {
    actor_kit::blocking::in_place(|| capacity(&source_audit_dir(&app)?, &base_url, &model))
}
#[tauri::command(async)]
pub fn source_model_verify(
    app: tauri::AppHandle,
    base_url: String,
) -> Result<LlmVerifyResult, String> {
    actor_kit::blocking::in_place(|| {
        let audit_dir = source_audit_dir(&app)?;
        verify_address(&audit_dir, &base_url)
    })
}
/// Asks it for the request the page prepared, which its Stop ends. The line goes to the app's own
/// folder. `verify_snapshot` is [`answer`]'s.
pub(crate) async fn ask_about_sources(
    window: &tauri::WebviewWindow,
    request_id: &str,
    question: SourceQuestion,
    verify_snapshot: impl Fn() -> Result<(), String> + Send + 'static,
) -> Result<LlmChatEcho, String> {
    use tauri::Manager;
    let mut ticket = registry().claim(window.label(), request_id)?;
    let audit = source_audit_dir(window.app_handle())?;
    let ToolReplies(replies_in) = *window.state::<ToolReplies>();
    tauri::async_runtime::spawn_blocking(move || {
        answer(&question, &mut ticket, &audit, &replies_in, verify_snapshot)
    })
    .await
    .map_err(|_| "analysis-failed".to_string())?
}
