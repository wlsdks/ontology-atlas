//! Offers the files a person picks in the native dialog.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::PathBuf;

use super::discovery_rules::{SkipReason, discovery_skip_reason};
use super::source_offer::{SourceOffer, remember_source_offer};

/// A picked file lands flat, under its own name. One whose name reads as a secret is not offered,
/// as when it is dropped, and the copy says why.
pub(super) fn remember_source_path(offer_key: String, canonical: PathBuf) {
    let relative = canonical
        .file_name()
        .map_or_default(|name| name.to_string_lossy().into_owned());
    if discovery_skip_reason(&relative) == Some(SkipReason::SecretName) {
        return;
    }
    if let Some(offer) = SourceOffer::of_file(canonical, relative) {
        remember_source_offer(offer_key, offer);
    }
}

#[expect(
    clippy::unnecessary_wraps,
    reason = "a Tauri command; the WebView reads every pick as a Result"
)]
/// Not `async`: `NSOpenPanel` must run on the macOS main thread.
#[tauri::command]
pub fn pick_source_files(dialog_title: Option<String>) -> Result<Vec<String>, String> {
    let title = dialog_title.as_deref().unwrap_or("Add documents");
    let Some(picked) = rfd::FileDialog::new().set_title(title).pick_files() else {
        return Ok(Vec::new());
    };
    let offer_keys: Vec<String> = picked
        .iter()
        .map(|path| path.to_string_lossy().to_string())
        .collect();
    for (path, offer_key) in picked.iter().zip(offer_keys.iter()) {
        if let Ok(canonical) = crate::verbatim::canonicalize(path) {
            remember_source_path(offer_key.clone(), canonical);
        }
    }
    Ok(offer_keys)
}
