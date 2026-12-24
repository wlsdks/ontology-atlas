// BYOK connection checks and chat round trips. The key never crosses IPC and never leaves this
// process except to the host it is for (`http.rs`), an audit line is reserved before every send,
// and nothing runs without a user click.

pub(crate) mod agent_turn;
pub(crate) mod chat;
mod cloud_model;
pub(crate) mod embed;
mod fetch;
pub(crate) mod folder_side;
mod http;
mod local_endpoint;
mod logged;
pub(crate) mod requests;
pub(crate) mod verify;

pub(crate) use fetch::Get;
pub(crate) use http::{Failure, Flow, Receive, Stop, install_tls_provider};
#[cfg(test)]
pub(crate) use logged::answer_with_line;
pub(crate) use logged::{LoggedPost, OutcomeWord, send_with_line};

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
