//! The commands that change a repository, by their names on the page and on the thread of the test,
//! whose Trash and whose stand-ins for Git a thread of the blocking pool does not have. They take
//! their turn in the line of the app, so two of them meet as the commands do.

#![expect(
    clippy::needless_pass_by_value,
    reason = "they are called as the page calls the commands"
)]

use act_door::{Claim, Turn, Turns};
use atlas_contract::FailureCode;

use crate::git::discard::{self, Agreed, GitDiscardAnswer, GitDiscardQuestion};
use crate::git::document::{GitRestoreResult, RestoreOver, restore_file};
use crate::git::enclosing::init_project;
use crate::git::held_text::{GitHeldAct, GitPutBackAnswer, held_texts, put_back_held};
use crate::git::merge_stop::{
    self, Choice, FileShown, GitAbortAnswer, GitAbortQuestion, GitFinishAnswer, GitSettleAnswer,
};
use crate::git::remote::{
    GitFetchResult, GitPullResult, GitSetRemoteResult, fetch, merge_received, receive, set_remote,
};
use crate::git::repo::find_repo_root;
use crate::git::repository_commit::running::{Doing, Part, Running};
use crate::git::repository_commit::{FileChosen, GitCommitAnswer, commit_chosen};
use crate::git::setup::{GitInitResult, init};
use crate::git::snapshot::{PushOnlyOutcome, push_only};
use crate::git::turn::with_turn;
use crate::vault::GrantedVault;

type Answer<T> = Result<T, String>;

fn press<T>(vault_path: &str, change: impl FnOnce(&Turn, &GrantedVault) -> Answer<T>) -> Answer<T> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let turn = Turns::of_the_app().wait([Claim::repository(&vault)]);
    change(&turn.map_err(|refused| refused.code())?, &vault)
}

fn press_commit<T>(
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

fn ask<T>(
    vault_path: &str,
    question: impl FnOnce(Option<&Turn>, &GrantedVault) -> Answer<T>,
) -> Answer<T> {
    let vault = GrantedVault::named_or_code(vault_path)?;
    let turn = Turns::of_the_app().now([Claim::repository(&vault)]);
    question(turn.ok().as_ref(), &vault)
}

/// A turn for what a test asks below a command.
pub(in crate::git) fn a_turn() -> Turn {
    let turns = Turns::shared_with_nobody();
    turns
        .wait([Claim::file("of-a-test".as_ref())])
        .expect("nobody else is in this line")
}

pub(in crate::git) fn git_pull(vault_path: String) -> Answer<GitPullResult> {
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

pub(in crate::git) fn git_fetch(vault_path: String) -> Answer<GitFetchResult> {
    press(&vault_path, fetch)
}

pub(in crate::git) fn git_set_remote(
    vault_path: String,
    url: String,
) -> Answer<GitSetRemoteResult> {
    press(&vault_path, |turn, vault| set_remote(turn, vault, &url))
}

pub(in crate::git) fn git_push_only(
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

pub(in crate::git) fn git_init(vault_path: String) -> Answer<GitInitResult> {
    press(&vault_path, init)
}

pub(in crate::git) fn git_init_project(
    vault_path: String,
    project_slug: String,
) -> Answer<GitInitResult> {
    press(&vault_path, |turn, vault| {
        init_project(turn, vault, &project_slug)
    })
}

pub(in crate::git) fn git_restore_file(
    vault_path: String,
    relative_path: String,
    source: String,
    over: RestoreOver,
) -> Answer<GitRestoreResult> {
    press(&vault_path, |turn, vault| {
        restore_file(turn, vault, &relative_path, &source, over)
    })
}

pub(in crate::git) fn git_held_texts(vault_path: String) -> Answer<Option<Vec<GitHeldAct>>> {
    ask(&vault_path, held_texts)
}

pub(in crate::git) fn git_put_back(
    vault_path: String,
    put_back: u32,
) -> Answer<Option<GitPutBackAnswer>> {
    press(&vault_path, |turn, vault| {
        put_back_held(turn, vault, put_back)
    })
}

pub(in crate::git) fn git_discard_ask(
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

pub(in crate::git) fn git_discard(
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

pub(in crate::git) fn git_conflict_settle(
    vault_path: String,
    path: String,
    stamp: String,
    choice: Choice,
    replace: Option<bool>,
) -> Answer<Option<GitSettleAnswer>> {
    let shown = FileShown { path, stamp };
    press(&vault_path, |turn, vault| {
        merge_stop::settle_conflict(turn, vault, &shown, choice, replace.unwrap_or(false))
    })
}

pub(in crate::git) fn git_merge_abort_ask(vault_path: String) -> Answer<Option<GitAbortQuestion>> {
    ask(&vault_path, merge_stop::ask_of_abort)
}

pub(in crate::git) fn git_merge_abort(
    vault_path: String,
    question: String,
) -> Answer<Option<GitAbortAnswer>> {
    press(&vault_path, |turn, vault| {
        merge_stop::abort_merge(turn, vault, &question)
    })
}

pub(in crate::git) fn git_merge_finish(
    vault_path: String,
    files: Vec<FileShown>,
) -> Answer<Option<GitFinishAnswer>> {
    press_commit(&vault_path, |turn, running| {
        merge_stop::finish::finish(turn, running, &files)
    })
}

pub(in crate::git) fn git_commit_chosen(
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
