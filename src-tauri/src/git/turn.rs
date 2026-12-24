//! Whose turn it is to change a repository. A command that changes one waits for its turn here, and
//! lends it to everything below it that writes; a read waits for nobody.

use std::path::{Path, PathBuf};

use act_door::{Claim, Turn, Turns};
use atlas_contract::{DoorCode, FailureCode};

use super::repo::find_repo_root;
use super::repository_commit::running::{self, Doing, Part, Running};
use super::runner::run_git;
use crate::blocking::run_blocking;
use crate::vault::GrantedVault;

#[cfg(test)]
mod tests;

fn code(refused: DoorCode) -> String {
    refused.code().to_string()
}

/// The remote is claimed by the config that names it. A folder outside a repository has none yet, and
/// the change itself says so.
pub(crate) fn claims_of(vault: &Path, part: Part) -> Vec<Claim> {
    let work = || Claim::repository(vault);
    let remote = || {
        let args = [
            "rev-parse",
            "--path-format=absolute",
            "--git-path",
            "config",
        ];
        let config = run_git(vault, &args).ok().filter(|out| out.success);
        let config = config.map(|out| PathBuf::from(out.stdout.trim_end_matches(['\n', '\r'])));
        Claim::file(&config.unwrap_or_else(|| vault.join(".git/config")))
    };
    match part {
        Part::Work => vec![work()],
        Part::Remote => vec![remote()],
        Part::Both => vec![work(), remote()],
    }
}

/// `git fetch --prune origin` for Cleanup's offer, on the person's press. `false` when Git failed, and
/// when another run with the remote took too long.
#[cfg(not(windows))]
pub(crate) fn fetch_prune_origin(turns: &Turns, repo_root: &Path) -> bool {
    let running = Running::start(Doing::Fetch, Part::Remote, repo_root.to_path_buf());
    let Ok(turn) = turns.wait(claims_of(repo_root, Part::Remote)) else {
        return false;
    };
    running.has_its_turn();
    let fetched = super::runner::run_network_git(&turn, repo_root, &["fetch", "--prune", "origin"]);
    fetched.is_ok_and(|run| run.success)
}

/// `change`, once nobody else in `turns` changes that `part` of the repository around `vault`.
pub(super) fn with_turn<T>(
    turns: &Turns,
    vault: &GrantedVault,
    doing: Doing,
    part: Part,
    change: impl FnOnce(&Turn, &GrantedVault) -> Result<T, String>,
) -> Result<T, String> {
    let running = Running::start(doing, part, vault.to_path_buf());
    let turn = turns.wait(claims_of(vault, part)).map_err(code)?;
    running.has_its_turn();
    change(&turn, vault)
}

/// [`with_turn`] for a command that changes the files, the index or the branch.
pub(super) async fn in_turn<T: Send + 'static>(
    vault_path: String,
    doing: Doing,
    change: impl FnOnce(&Turn, &GrantedVault) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    in_turn_on(Part::Work, vault_path, doing, change).await
}

/// [`with_turn`] for a command.
pub(super) async fn in_turn_on<T: Send + 'static>(
    part: Part,
    vault_path: String,
    doing: Doing,
    change: impl FnOnce(&Turn, &GrantedVault) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        with_turn(&Turns::of_the_app(), &vault, doing, part, change)
    })
    .await
}

/// [`in_turn`] for a commit, which [`git_commit_stop`] ends from its press on: one stopped while it
/// waits leaves the line, starts nothing and answers `stopped`. `None` outside a repository.
pub(super) async fn in_turn_until_stopped<T: Send + 'static>(
    vault_path: String,
    stopped: T,
    commit: impl FnOnce(&Turn, &Running) -> Result<T, String> + Send + 'static,
) -> Result<Option<T>, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let Some(repo_root) = find_repo_root(&vault)? else {
            return Ok(None);
        };
        let running = Running::start(Doing::Commit, Part::Work, repo_root);
        let claims = claims_of(&vault, Part::Work);
        let turn = Turns::of_the_app().wait_unless(claims, &|| running.is_stopped());
        let Some(turn) = turn.map_err(code)? else {
            return Ok(Some(stopped));
        };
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
#[tauri::command]
pub async fn git_commit_stop(vault_path: String) -> Result<bool, String> {
    run_blocking(move || {
        let vault = GrantedVault::named_or_code(&vault_path)?;
        let Some(repo_root) = find_repo_root(&vault)? else {
            return Ok(false);
        };
        let is_one = running::stop(&repo_root);
        Turns::of_the_app().look_again();
        Ok(is_one)
    })
    .await
}
