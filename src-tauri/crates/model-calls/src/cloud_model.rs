// Ollama answers on `localhost` for a cloud model too and forwards its input to
// Ollama's servers, so a loopback address alone does not keep a request on this
// computer (`docs/records/decisions/2026-11-19-meaning-search-vectors-stay-on-this-computer-e4505512-1cda-4ee3-a8b2-285b9e972802.md`).

use atlas_contract::coded_error::coded;
use serde_json::Value;

/// The model runs on Ollama's servers; nothing was sent.
pub const CLOUD_MODEL_REFUSED: &str = "cloud-model-refused";

/// Ollama names its cloud models `…:cloud` or `…-cloud`.
pub(super) fn is_cloud_name(name: &str) -> bool {
    name.to_ascii_lowercase()
        .split([':', '-', '/'])
        .any(|part| part == "cloud")
}

/// Any non-empty `remote…` field, at the top or one level down, marks a model the
/// runner would forward to another host.
pub(super) fn has_remote_marker(value: &Value, depth: u8) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object.iter().any(|(key, field)| {
        let marked = key.to_ascii_lowercase().starts_with("remote")
            && match field {
                Value::Null | Value::Bool(false) => false,
                Value::String(text) => !text.trim().is_empty(),
                Value::Array(items) => !items.is_empty(),
                Value::Object(map) => !map.is_empty(),
                _ => true,
            };
        marked || (depth < 1 && has_remote_marker(field, depth + 1))
    })
}

pub(super) fn refuse_cloud_name(model: &str) -> Result<(), String> {
    if is_cloud_name(model) {
        return Err(coded(CLOUD_MODEL_REFUSED, ""));
    }
    Ok(())
}

/// Ollama's own routes sit beside the OpenAI-compatible `/v1` an address may carry.
pub(super) fn ollama_api_url(base_url: &str, route: &str) -> String {
    format!("{}/api/{route}", base_url.trim_end_matches("/v1"))
}

pub(super) fn show_request_body(model: &str) -> String {
    serde_json::json!({ "model": model }).to_string()
}

/// Where the runner's `/api/show` answer says a model runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Shown {
    OnThisComputer,
    /// The runner forwards it to another host; nothing is sent.
    Remote,
    /// The answer leaves the question open; nothing is sent.
    Unconfirmed,
}

/// Reads the runner's `/api/show` answer for the model about to be sent to. A runner
/// that is not Ollama answers 404 or 405, or a JSON body with no `remote…` field, and has
/// no cloud models; any other answer leaves the question open.
pub(super) fn shown_placement(status: u16, body: &str) -> Shown {
    match status {
        200..=299 => match serde_json::from_str::<Value>(body) {
            Ok(shown) if has_remote_marker(&shown, 0) => Shown::Remote,
            Ok(_) => Shown::OnThisComputer,
            Err(_) => Shown::Unconfirmed,
        },
        404 | 405 => Shown::OnThisComputer,
        _ => Shown::Unconfirmed,
    }
}

/// `/v1/models` as the runner sent it, less every cloud-named entry, so a model
/// picker under "never leaves this computer" offers only models that stay. A body
/// that is not that list passes unchanged; the screen reads it as no models.
pub(super) fn drop_cloud_models(body: &str) -> String {
    let Ok(mut list) = serde_json::from_str::<Value>(body) else {
        return body.to_string();
    };
    let Some(data) = list.get_mut("data").and_then(Value::as_array_mut) else {
        return body.to_string();
    };
    let listed = data.len();
    data.retain(|row| {
        !row.get("id")
            .and_then(Value::as_str)
            .is_some_and(is_cloud_name)
    });
    if data.len() == listed {
        return body.to_string();
    }
    list.to_string()
}

#[cfg(test)]
mod tests;
