//! Whose turn it is to change a repository. A command that changes one waits for its turn here, and
//! lends it to everything below it that writes; a read waits for nobody.

use act_door::{Claim, Turn, Turns};
use atlas_contract::{DoorCode, FailureCode};

use super::repo::find_repo_root;
use super::repository_commit::running::{self, Doing, Running};
use crate::blocking::run_blocking;
use crate::vault::GrantedVault;

#[cfg(test)]
mod tests;

fn code(refused: DoorCode) -> String {
    refused.code().to_string()
}

/// `change`, once nothing else changes the repository around the open folder or a worktree of it.
pub(super) async fn in_turn<T: Send + 'static>(
    vault_path: String,
    doing: Doing,
    change: impl FnOnce(&Turn, &GrantedVault) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    in_turn_after(
        vault_path,
        doing,
        |_| Ok(()),
        |turn, vault, ()| change(turn, vault),
    )
    .await
}

/// [`in_turn`], with what `before` made ready for it while others may change the repository.
pub(super) async fn in_turn_after<R, T: Send + 'static>(
    vault_path: String,
    doing: Doing,
    before: impl FnOnce(&GrantedVault) -> Result<R, String> + Send + 'static,
    change: impl FnOnce(&Turn, &GrantedVault, R) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let ready = before(&vault)?;
        let running = Running::start(doing, vault.to_path_buf());
        let claims = [Claim::repository(&vault)];
        let turn = Turns::of_the_app().wait(claims).map_err(code)?;
        running.has_its_turn();
        change(&turn, &vault, ready)
    })
    .await
}

/// [`in_turn`] for a commit, which [`git_commit_stop`] ends from its press on: one stopped while it
/// waits starts nothing. `None` outside a repository.
pub(super) async fn in_turn_until_stopped<T: Send + 'static>(
    vault_path: String,
    commit: impl FnOnce(&Turn, &Running) -> Result<T, String> + Send + 'static,
) -> Result<Option<T>, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let Some(repo_root) = find_repo_root(&vault)? else {
            return Ok(None);
        };
        let running = Running::start(Doing::Commit, repo_root);
        let claims = [Claim::repository(&vault)];
        let turn = Turns::of_the_app().wait(claims).map_err(code)?;
        running.has_its_turn();
        commit(&turn, &running).map(Some)
    })
    .await
}

/// `work`, with a turn when nothing changes the repository now: what is left of an earlier run can
/// wait for the next question, and the hooks of a commit last for minutes.
pub(super) async fn at_once<T: Send + 'static>(
    vault_path: String,
    work: impl FnOnce(Option<Turn>, &GrantedVault) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let turn = match Turns::of_the_app().now([Claim::repository(&vault)]) {
            Ok(turn) => Some(turn),
            Err(DoorCode::Busy) => None,
            Err(refused) => return Err(code(refused)),
        };
        work(turn, &vault)
    })
    .await
}

/// Ends the commit that was pressed in the repository around the open folder, hooks included, and
/// says whether there is one. What it came to is the answer of [`git_commit_chosen`]. It takes no
/// turn: the commit has it.
///
/// [`git_commit_chosen`]: super::repository_commit::git_commit_chosen
#[expect(
    clippy::needless_pass_by_value,
    reason = "a Tauri command takes owned arguments"
)]
#[tauri::command(async)]
pub fn git_commit_stop(vault_path: String) -> Result<bool, String> {
    crate::blocking::in_place(|| {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = find_repo_root(&vault)?;
        Ok(repo_root.is_some_and(|repo_root| running::stop(&repo_root)))
    })
}
