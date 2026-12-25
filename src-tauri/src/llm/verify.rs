//! The commands that check a connection. The check itself is `model_calls::verify`'s.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

pub(crate) use model_calls::verify::{LlmVerifyResult, Target, wrong_target};
use model_calls::verify::{verify_address, verify_connection};

use super::folder_side::InstalledFolderSide;

/// Runs only on the user's click. Needs the vault path because the audit log lives
/// there; a named vendor with an address is rejected, or the key could leave.
#[tauri::command(async)]
pub fn secret_verify(
    folder_side: tauri::State<'_, InstalledFolderSide>,
    provider: String,
    vault_path: String,
    base_url: Option<String>,
) -> Result<LlmVerifyResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = folder_side.granted_vault(&vault_path)?;
        verify_connection(&provider, &vault_dir, base_url)
    })
}

#[tauri::command(async)]
pub fn source_model_verify(
    app: tauri::AppHandle,
    base_url: String,
) -> Result<LlmVerifyResult, String> {
    crate::blocking::in_place(|| {
        let audit_dir = super::source::source_audit_dir(&app)?;
        verify_address(&audit_dir, &base_url)
    })
}
