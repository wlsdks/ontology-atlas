// BYOK connection checks and chat round trips. The key never crosses IPC and never leaves this
// process except to the host it is for (`http.rs`), an audit line is reserved before every send,
// and nothing runs without a user click.

// Nothing outside tests runs the turn until the app's commands call it.
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) mod agent_turn;
pub(crate) mod chat;
mod cloud_model;
pub(crate) mod embed;
pub(crate) mod http;
mod local_endpoint;
pub(crate) mod requests;
pub(crate) mod verify;

/// Codes, not sentences, so the screen can branch and translate; matching prose
/// would turn a vault-write failure into "check your network".
const AUDIT_BLOCKED_PREFIX: &str = "audit-blocked:";

/// Derived from the URL so the audit `host` and the screen never drift from the real target.
fn host_of(url: &str) -> &str {
    let without_scheme = url.split_once("://").map_or(url, |(_, rest)| rest);
    without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or(without_scheme)
}

#[cfg(test)]
mod tests;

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
