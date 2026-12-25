//! The command that checks a connection. The check itself is `model_calls::verify`'s.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

pub use model_calls::verify::LlmVerifyResult;
use model_calls::verify::verify_connection;
pub(crate) use model_calls::verify::{Target, wrong_target};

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
    actor_kit::blocking::in_place(|| {
        let vault_dir = folder_side.granted_vault(&vault_path)?;
        verify_connection(&provider, &vault_dir, base_url)
    })
}
