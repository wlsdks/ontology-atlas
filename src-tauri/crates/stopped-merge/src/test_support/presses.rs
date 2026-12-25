//! The commands of a stopped merge, by their names on the page and on the thread of the test: see the
//! presses of `git-review`.

#![expect(
    clippy::needless_pass_by_value,
    reason = "they are called as the page calls the commands"
)]

use git_review::test_support::presses::{Answer, ask, press, press_commit};

use crate::merge_stop::{
    self, Choice, FileShown, GitAbortAnswer, GitAbortQuestion, GitFinishAnswer, GitSettleAnswer,
};

pub(crate) fn git_conflict_settle(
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

pub(crate) fn git_merge_abort_ask(vault_path: String) -> Answer<Option<GitAbortQuestion>> {
    ask(&vault_path, merge_stop::ask_of_abort)
}

pub(crate) fn git_merge_abort(
    vault_path: String,
    question: String,
) -> Answer<Option<GitAbortAnswer>> {
    press(&vault_path, |turn, vault| {
        merge_stop::abort_merge(turn, vault, &question)
    })
}

pub(crate) fn git_merge_finish(
    vault_path: String,
    files: Vec<FileShown>,
) -> Answer<Option<GitFinishAnswer>> {
    press_commit(&vault_path, |turn, running| {
        merge_stop::finish::finish(turn, running, &files)
    })
}
