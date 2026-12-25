//! The question of a source briefing: the records are the page's packet, and the repository they
//! came from is checked to stand still around the answer.

use model_calls::chat::LlmChatEcho;
use model_calls::chat::source::{SourceModelCapacity, SourceQuestion};

use super::source_model::ask_about_sources;

#[expect(
    clippy::too_many_arguments,
    reason = "each argument is a named field of the command the WebView sends"
)]
#[tauri::command]
pub async fn source_briefing_chat(
    window: tauri::WebviewWindow,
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
    let question = SourceQuestion {
        base_url,
        model,
        locale,
        packet,
        expected_capacity,
    };
    ask_about_sources(&window, &request_id, question, move || {
        super::verify_source_snapshot(&source_path, &head, &snapshot)
    })
    .await
}
