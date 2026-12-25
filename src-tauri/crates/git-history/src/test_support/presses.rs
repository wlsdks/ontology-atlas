//! The commands that start a history, by their names on the page and on the thread of the test, whose
//! stand-ins for Git a thread of the blocking pool does not have. They take their turn in the line of
//! the app, as the commands do.

#![expect(
    clippy::needless_pass_by_value,
    reason = "they are called as the page calls the commands"
)]

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;

use crate::enclosing::init_project;
use crate::setup::{GitInitResult, init};
use granted_vault::GrantedVault;

type Answer<T> = Result<T, String>;

fn press<T>(vault_path: &str, change: impl FnOnce(&Turn, &GrantedVault) -> Answer<T>) -> Answer<T> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let turn = Turns::of_the_app().wait([Claim::repository(&vault)]);
    change(&turn.map_err(|refused| refused.code())?, &vault)
}

pub(crate) fn git_init(vault_path: String) -> Answer<GitInitResult> {
    press(&vault_path, init)
}

pub(crate) fn git_init_project(vault_path: String, project_slug: String) -> Answer<GitInitResult> {
    press(&vault_path, |turn, vault| {
        init_project(turn, vault, &project_slug)
    })
}
