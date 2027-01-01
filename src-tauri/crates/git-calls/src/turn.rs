//! Whose turn it is to change a repository. A command that changes one waits for its turn here, and
//! lends it to everything below it that writes; a read waits for nobody.

use std::path::{Path, PathBuf};

use act_door::{Claim, Turn, Turns};
use atlas_contract::{DoorCode, FailureCode};

use super::repo::find_repo_root;
use super::runner::run_git;
use super::running::{self, Doing, Part, Running};
use super::written_over::refuse_fetch_over_branches;
use granted_vault::GrantedVault;
use granted_vault::blocking::run_blocking;

fn code(refused: DoorCode) -> String {
    refused.code().to_string()
}

/// The remote is claimed by the config that names it. A folder outside a repository has none yet, and
/// the change itself says so.
pub fn claims_of(vault: &Path, part: Part) -> Vec<Claim> {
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

/// `git fetch --prune origin` on the person's press, for Cleanup's offer and for the branches a new
/// worktree can start on. `false` when Git failed, when another run with the remote took too long, and
/// where the repository has origin's branches written over the person's own.
pub fn fetch_prune_origin(turns: &Turns, repo_root: &Path) -> bool {
    let running = Running::start(Doing::Fetch, Part::Remote, repo_root.to_path_buf());
    let Ok(turn) = turns.wait(claims_of(repo_root, Part::Remote)) else {
        return false;
    };
    running.has_its_turn();
    if !lands_beside_the_persons_own(repo_root)
        || refuse_fetch_over_branches(repo_root, Some("origin")).is_err()
    {
        return false;
    }
    let fetch = ["fetch", "--prune", "--no-prune-tags", "origin"];
    let fetched = super::runner::run_network_git(&turn, repo_root, &fetch);
    fetched.is_ok_and(|run| run.success)
}

/// Whether all that origin sends lands under `refs/remotes/`. In a mirror it lands on the local branches,
/// and pruning removes the ones that origin lacks.
pub fn lands_beside_the_persons_own(repo_root: &Path) -> bool {
    let asked = ["config", "--get-all", "remote.origin.fetch"];
    run_git(repo_root, &asked).is_ok_and(|told| {
        told.stdout.lines().all(|spec| {
            let lands = spec.split_once(':').map_or("", |(_, lands)| lands);
            lands.is_empty() || lands.starts_with("refs/remotes/")
        })
    })
}

/// `change`, once nobody else in `turns` changes that `part` of the repository around `vault`.
pub fn with_turn<T>(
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
pub async fn in_turn<T: Send + 'static>(
    vault_path: String,
    doing: Doing,
    change: impl FnOnce(&Turn, &GrantedVault) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    in_turn_on(Part::Work, vault_path, doing, change).await
}

/// [`with_turn`] for a command.
pub async fn in_turn_on<T: Send + 'static>(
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
pub async fn in_turn_until_stopped<T: Send + 'static>(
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
pub async fn at_once<T: Send + 'static>(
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
/// says whether there is one. What it came to is the answer of `git_commit_chosen`. It takes no
/// turn: the commit has it.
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
