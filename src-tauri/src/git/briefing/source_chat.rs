//! The question of a source briefing: the records are the page's packet, and the repository they
//! came from is checked to stand still around the answer.

use crate::llm::chat::LlmChatEcho;
use crate::llm::chat::source::{SourceModelCapacity, SourceQuestion, answer};
use crate::llm::folder_side::InstalledFolderSide;
use crate::llm::{requests, source_audit_dir};

#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub async fn source_briefing_chat(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    folder_side: tauri::State<'_, InstalledFolderSide>,
    request_id: String,
    source_path: String,
    head: String,
    snapshot: String,
    base_url: String,
    model: String,
    locale: String,
    packet: String,
    expected_capacity: SourceModelCapacity,
) -> Result<LlmChatEcho, String> {
    let mut ticket = requests::registry().claim(window.label(), &request_id)?;
    let audit = source_audit_dir(&app)?;
    let folder_side = InstalledFolderSide::clone(&folder_side);
    let question = SourceQuestion {
        base_url,
        model,
        locale,
        packet,
        expected_capacity,
    };
    tauri::async_runtime::spawn_blocking(move || {
        answer(&question, &mut ticket, &audit, &*folder_side, || {
            super::verify_source_snapshot(&source_path, &head, &snapshot)
        })
    })
    .await
    .map_err(|_| "analysis-failed".to_string())?
}
