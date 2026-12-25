//! The commands that change a repository, by their names on the page and on the thread of the test,
//! whose Trash and whose stand-ins for Git a thread of the blocking pool does not have. They take
//! their turn in the line of the app, so two of them meet as the commands do.

#![expect(
    clippy::needless_pass_by_value,
    reason = "they are called as the page calls the commands"
)]

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;

use crate::discard::{self, Agreed, GitDiscardAnswer, GitDiscardQuestion};
use crate::document::{GitRestoreResult, RestoreOver, restore_file};
use crate::held_text::{GitHeldAct, GitPutBackAnswer, held_texts, put_back_held};
use crate::remote::{
    GitFetchResult, GitPullResult, GitSetRemoteResult, fetch, merge_received, receive, set_remote,
};
use crate::repo::find_repo_root;
use crate::repository_commit::{FileChosen, GitCommitAnswer, commit_chosen};
use crate::running::{Doing, Part, Running};
use crate::snapshot::{PushOnlyOutcome, push_only};
use crate::turn::with_turn;
use granted_vault::GrantedVault;

pub type Answer<T> = Result<T, String>;

pub fn press<T>(
    vault_path: &str,
    change: impl FnOnce(&Turn, &GrantedVault) -> Answer<T>,
) -> Answer<T> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let turn = Turns::of_the_app().wait([Claim::repository(&vault)]);
    change(&turn.map_err(|refused| refused.code())?, &vault)
}

pub fn press_commit<T>(
    vault_path: &str,
    commit: impl FnOnce(&Turn, &Running) -> Answer<T>,
) -> Answer<Option<T>> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let Some(repo_root) = find_repo_root(&vault)? else {
        return Ok(None);
    };
    let running = Running::start(Doing::Commit, Part::Work, repo_root);
    press(vault_path, |turn, _| commit(turn, &running)).map(Some)
}

pub fn ask<T>(
    vault_path: &str,
    question: impl FnOnce(Option<&Turn>, &GrantedVault) -> Answer<T>,
) -> Answer<T> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let turn = Turns::of_the_app().now([Claim::repository(&vault)]);
    question(turn.ok().as_ref(), &vault)
}

pub fn git_pull(vault_path: String) -> Answer<GitPullResult> {
    let vault = GrantedVault::named_or_code(&vault_path)?;
    let received = with_turn(
        &Turns::of_the_app(),
        &vault,
        Doing::Pull,
        Part::Remote,
        receive,
    )?;
    press(&vault_path, |turn, vault| {
        merge_received(turn, vault, &received)
    })
}

pub fn git_fetch(vault_path: String) -> Answer<GitFetchResult> {
    press(&vault_path, fetch)
}

pub fn git_set_remote(vault_path: String, url: String) -> Answer<GitSetRemoteResult> {
    press(&vault_path, |turn, vault| set_remote(turn, vault, &url))
}

pub fn git_push_only(
    vault_path: String,
    expected_branch: String,
    expected_head: String,
    expected_upstream: Option<String>,
    set_upstream: bool,
) -> Answer<PushOnlyOutcome> {
    press(&vault_path, |turn, vault| {
        push_only(
            turn,
            vault,
            &expected_branch,
            &expected_head,
            expected_upstream,
            set_upstream,
        )
    })
}

pub fn git_restore_file(
    vault_path: String,
    relative_path: String,
    source: String,
    over: RestoreOver,
) -> Answer<GitRestoreResult> {
    press(&vault_path, |turn, vault| {
        restore_file(turn, vault, &relative_path, &source, over)
    })
}

pub fn git_held_texts(vault_path: String) -> Answer<Option<Vec<GitHeldAct>>> {
    ask(&vault_path, held_texts)
}

pub fn git_put_back(vault_path: String, put_back: u32) -> Answer<Option<GitPutBackAnswer>> {
    press(&vault_path, |turn, vault| {
        put_back_held(turn, vault, put_back)
    })
}

pub fn git_discard_ask(
    vault_path: String,
    path: String,
    old_path: Option<String>,
    stamp: String,
) -> Answer<Option<GitDiscardQuestion>> {
    let asked = discard::Asked {
        path,
        old_path,
        stamp,
    };
    ask(&vault_path, |turn, vault| discard::ask(turn, vault, &asked))
}

pub fn git_discard(
    vault_path: String,
    path: String,
    old_path: Option<String>,
    stamp: String,
    held: bool,
    instead: Option<discard::Instead>,
) -> Answer<Option<GitDiscardAnswer>> {
    let asked = discard::Asked {
        path,
        old_path,
        stamp,
    };
    press(&vault_path, |turn, vault| {
        discard::discard(turn, vault, &asked, Agreed { held, instead })
    })
}

pub fn git_commit_chosen(
    vault_path: String,
    subject: String,
    description: Option<String>,
    branch: Option<String>,
    files: Vec<FileChosen>,
) -> Answer<Option<GitCommitAnswer>> {
    press_commit(&vault_path, |turn, running| {
        let written = (subject.as_str(), description.as_deref());
        commit_chosen(turn, running, written, branch.as_deref(), &files)
    })
}
