use std::path::Path;

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;

use granted_vault::AskedVault;
use granted_vault::blocking::run_blocking;

/// What it answers.
#[tauri::command]
pub(crate) async fn new_turn(vault_path: AskedVault) -> Result<(), String> {
    run_blocking(move || {
        let repository = vault_path
            .granted()
            .map_err(|refused| refused.code().to_string())?;
        let turn = Turns::of_the_app()
            .wait([Claim::repository(&repository)])
            .map_err(|refused| refused.code().to_string())?;
        change(&repository, &turn)
    })
    .await
}

/// Look at the repository again before the change: whoever held the turn before may have changed it.
fn change(_repository: &Path, _turn: &Turn) -> Result<(), String> {
    Err("new-turn-not-written".to_string())
}
