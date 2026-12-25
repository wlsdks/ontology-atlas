//! What Git was stopped in the middle of. Atlas settles, finishes and aborts a merge; for any other
//! act it names the files and gives the commands of a terminal.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use act_door::Turn;
use hardened_git::OperationInProgress;
use serde::{Deserialize, Serialize};

use super::repo::{find_repo_root, require_repo_root};
use super::runner::check_run;
use super::running::Doing;
use super::turn::{at_once, in_turn, in_turn_until_stopped};
use atlas_contract::coded_error::coded;
use git_review::discard::take_up_unfinished;
use git_review::repository_commit::GitCommitAnswer;
use git_review::repository_files::printed;
use granted_vault::GrantedVault;
use shown_changes::held_files::readable;

mod abort;
mod conflicts;
mod entries;
pub(super) mod finish;
mod left_marks;
mod lines;
mod marks;
mod other_side;
mod settle;
mod stopped;
#[cfg(test)]
mod tests;
mod way_back;

use abort::{Aborted, Plan};
use conflicts::{GitConflict, conflicts};
use lines::GitConflictLines;
use other_side::GitStoppedSides;
pub(super) use settle::Choice;
use stopped::{Made, Stopped};

/// What a terminal does in place of Atlas where Atlas cannot say what would go.
const ABORT_COMMAND: &str = "git merge --abort";
/// Names sent of the files that came without a conflict.
const CLEAN_NAMED: usize = 5_000;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStopped {
    operation: &'static str,
    /// The branch or the commit that is being merged or applied.
    from: Option<String>,
    /// Those in conflict, and for a merge those that were and are settled.
    files: Vec<GitConflict>,
    /// The other files the act changed.
    clean: usize,
    /// Their names, [`CLEAN_NAMED`] at most.
    clean_paths: Vec<String>,
    /// Every conflict of a merge is settled, so it can be finished.
    ready: bool,
    /// To copy, for all but a merge.
    commands: Vec<String>,
    abort: Option<AbortOffer>,
    /// No commit is being applied now, and only the list of those to come is left.
    only_list: bool,
    /// Commits being merged at once.
    heads: usize,
    /// Whose text each side of a conflict is; `None` for a merge, where `from` says it.
    sides: Option<GitStoppedSides>,
}

/// Whether Atlas can say what an abort of the merge takes with it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum AbortOffer {
    Offered,
    GitTooOld,
    SeveralHeads,
}

impl AbortOffer {
    fn of(stopped: &Stopped) -> Option<Self> {
        if stopped.operation != OperationInProgress::Merge {
            return None;
        }
        Some(match stopped.made {
            Made::Tree(_) => Self::Offered,
            Made::GitTooOld => Self::GitTooOld,
            Made::Unknown => Self::SeveralHeads,
        })
    }
}

/// What is unfinished in the repository around the open folder; `None` when nothing is, and outside
/// a repository.
#[tauri::command(async)]
pub fn git_stopped(vault_path: String) -> Result<Option<GitStopped>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(repo_root) = repository_of(&vault_path)? else {
            return Ok(None);
        };
        let stopped = Stopped::read(&repo_root)?;
        stopped.map(|it| describe(&repo_root, &it)).transpose()
    })
}

fn describe(repo_root: &Path, stopped: &Stopped) -> Result<GitStopped, String> {
    let is_merge = stopped.operation == OperationInProgress::Merge;
    let files = conflicts(repo_root, stopped)?;
    let sides = GitStoppedSides::read(repo_root, stopped)?;
    let from = if is_merge {
        other_side::merged_from(repo_root, stopped)?
    } else {
        sides.as_ref().and_then(GitStoppedSides::from)
    };
    let is_one_at_a_time = matches!(
        stopped.operation,
        OperationInProgress::CherryPick | OperationInProgress::Revert
    );
    let only_list = is_one_at_a_time && sides.is_none();
    let brought = brought(repo_root, stopped)?;
    Ok(GitStopped {
        operation: stopped.operation.name(),
        from,
        clean: brought.len(),
        clean_paths: brought.into_iter().take(CLEAN_NAMED).collect(),
        ready: is_merge && files.iter().all(|file| file.settled.is_some()),
        files,
        commands: other_side::commands(stopped.operation, only_list),
        abort: AbortOffer::of(stopped),
        only_list,
        heads: stopped.heads.len(),
        sides,
    })
}

/// The files the act changed without a conflict: what the merge itself made, or, where that is
/// not known, what is staged.
fn brought(repo_root: &Path, stopped: &Stopped) -> Result<BTreeSet<String>, String> {
    let (command, how) = match stopped.merged() {
        Some(_) => ("diff-tree", "-r"),
        None => ("diff-index", "--cached"),
    };
    let mut list = vec![command, how, "--name-only", "-M", "-z", &stopped.head];
    list.extend(stopped.merged().map(|merged| merged.tree.as_str()));
    let names = printed(repo_root, &list, b"")?;
    let names = names
        .split(|byte| *byte == 0)
        .filter(|name| !name.is_empty());
    let is_other = |name: &String| !stopped.conflicts.contains_key(name);
    Ok(names.map(readable).filter(is_other).collect())
}

/// The two sides of a file in conflict, each apart. `None` when the file is in no conflict.
#[tauri::command(async)]
pub fn git_conflict_lines(
    vault_path: String,
    path: String,
) -> Result<Option<GitConflictLines>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(repo_root) = repository_of(&vault_path)? else {
            return Ok(None);
        };
        let Some(stopped) = Stopped::read(&repo_root)? else {
            return Ok(None);
        };
        let shown = conflicts(&repo_root, &stopped)?;
        let shown = shown.iter().find(|file| file.path == path);
        let of = shown.zip(stopped.conflicts.get(&path));
        Ok(of.map(|(shown, conflict)| lines::read(&repo_root, conflict, shown)))
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ConflictSide {
    Ours,
    Theirs,
}

/// One side of a picture in conflict, for a file whose `image` is true. Any other has none to show.
#[tauri::command(async)]
pub fn git_conflict_image(
    vault_path: String,
    path: String,
    side: ConflictSide,
) -> Result<tauri::ipc::Response, String> {
    actor_kit::blocking::in_place(|| picture(&vault_path, &path, side))
        .map(tauri::ipc::Response::new)
}

fn picture(vault_path: &str, path: &str, side: ConflictSide) -> Result<Vec<u8>, String> {
    let repo_root = require_repo_root(&GrantedVault::named_or_code(vault_path)?)?;
    let none = || coded("git-no-picture", "");
    let stopped = Stopped::read(&repo_root)?.ok_or_else(none)?;
    let shown = conflicts(&repo_root, &stopped)?;
    let is_shown = shown.iter().any(|file| file.path == path && file.image);
    let conflict = stopped.conflicts.get(path).filter(|_| is_shown);
    let sides = &conflict.ok_or_else(none)?.sides;
    let entry = match side {
        ConflictSide::Ours => &sides.ours,
        ConflictSide::Theirs => &sides.theirs,
    };
    let id = &entry.as_ref().ok_or_else(none)?.id;
    printed(&repo_root, &["cat-file", "blob", id], b"")
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitSettleAnswer {
    /// `put_back` when it replaced an edit, which is held.
    Settled { put_back: Option<u32> },
    /// The file, or its conflict, is not what was shown, and nothing was done.
    Changed,
    /// The edit it would replace cannot be held; only `replace` goes on.
    Asks,
    /// Another Git is writing here, and nothing was done. The file is its lock, in full.
    Locked { file: String },
    /// As [`GitAbortAnswer::NotBack`].
    NotBack { paths: Vec<String>, reason: String },
}

/// Settles one file of a merge and stages that. `None` outside a repository.
#[tauri::command]
pub async fn git_conflict_settle(
    vault_path: String,
    path: String,
    stamp: String,
    choice: Choice,
    replace: Option<bool>,
) -> Result<Option<GitSettleAnswer>, String> {
    in_turn(vault_path, Doing::File, move |turn, vault| {
        let shown = FileShown { path, stamp };
        settle_conflict(turn, vault, &shown, choice, replace.unwrap_or(false))
    })
    .await
}

pub(super) fn settle_conflict(
    turn: &Turn,
    vault: &GrantedVault,
    shown: &FileShown,
    choice: Choice,
    may_replace: bool,
) -> Result<Option<GitSettleAnswer>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    take_up_unfinished(turn, &repo_root);
    let answer = settle::settle(turn, &repo_root, shown, choice, may_replace);
    let locked = |file| GitSettleAnswer::Locked { file };
    or_locked(&repo_root, answer, locked).map(Some)
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum GitAbortQuestion {
    Asks {
        /// Sent back with the press: over everything that was compared, and it tells nothing of it.
        question: String,
        /// The files in conflict whose text goes for good.
        conflicted: Vec<String>,
        /// The files whose edits go and are held.
        kept: Vec<String>,
    },
    /// Only a person can move these out of the way.
    Waits {
        paths: Vec<String>,
    },
    GitTooOld {
        command: &'static str,
    },
    SeveralHeads {
        command: &'static str,
    },
    /// No merge is unfinished.
    None,
}

/// What an abort of the merge would take with it. Changes nothing.
#[tauri::command]
pub async fn git_merge_abort_ask(vault_path: String) -> Result<Option<GitAbortQuestion>, String> {
    at_once(vault_path, |turn, vault| ask_of_abort(turn.as_ref(), vault)).await
}

pub(super) fn ask_of_abort(
    turn: Option<&Turn>,
    vault: &GrantedVault,
) -> Result<Option<GitAbortQuestion>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    if let Some(turn) = turn {
        take_up_unfinished(turn, &repo_root);
    }
    ask(&repo_root).map(Some)
}

fn ask(repo_root: &Path) -> Result<GitAbortQuestion, String> {
    let command = ABORT_COMMAND;
    let Some(stopped) = Stopped::read(repo_root)? else {
        return Ok(GitAbortQuestion::None);
    };
    let merged = match (AbortOffer::of(&stopped), stopped.merged()) {
        (None, _) => return Ok(GitAbortQuestion::None),
        (Some(AbortOffer::GitTooOld), _) => return Ok(GitAbortQuestion::GitTooOld { command }),
        (_, Some(merged)) => merged,
        _ => return Ok(GitAbortQuestion::SeveralHeads { command }),
    };
    // A repository whose filters Atlas does not start is refused here, before anybody agrees.
    check_run(repo_root, &abort::ABORT)?;
    let mut plan = Plan::read(repo_root, &stopped, merged)?;
    plan.find_room(repo_root);
    if !plan.waits.is_empty() {
        let paths = plan.waits.into_iter().collect();
        return Ok(GitAbortQuestion::Waits { paths });
    }
    Ok(GitAbortQuestion::Asks {
        question: plan.question(repo_root, &stopped, merged),
        kept: plan.kept(),
        conflicted: plan.conflicted,
    })
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitAbortAnswer {
    Aborted {
        /// Puts every kept file back as it stood, the merge's own lines in it included.
        put_back: Option<u32>,
        kept: Vec<String>,
    },
    /// Something is not what the question was about, and everything is as before the press.
    Changed,
    /// Git did not, for this reason of its own, and everything is as before the press.
    Refused { reason: String },
    /// Another Git is writing here, and everything is as before the press. The file is its lock, in
    /// full.
    Locked { file: String },
    /// The press did not happen, and not everything could be put back: the text of these files, or
    /// what Git has of them in its index, is not as it was. The reason is what stopped the press, in
    /// Git's words or the system's; it is empty where another program's write did.
    NotBack { paths: Vec<String>, reason: String },
}

/// Aborts the merge as `question` said. `None` outside a repository.
#[tauri::command]
pub async fn git_merge_abort(
    vault_path: String,
    question: String,
) -> Result<Option<GitAbortAnswer>, String> {
    in_turn(vault_path, Doing::Merge, move |turn, vault| {
        abort_merge(turn, vault, &question)
    })
    .await
}

pub(super) fn abort_merge(
    turn: &Turn,
    vault: &GrantedVault,
    question: &str,
) -> Result<Option<GitAbortAnswer>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    take_up_unfinished(turn, &repo_root);
    let answer = match press_abort(turn, &repo_root, question) {
        Ok(GitAbortAnswer::Refused { reason }) if is_about_a_lock(&reason) => Err(reason),
        answer => answer,
    };
    let locked = |file| GitAbortAnswer::Locked { file };
    or_locked(&repo_root, answer, locked).map(Some)
}

fn press_abort(turn: &Turn, repo_root: &Path, question: &str) -> Result<GitAbortAnswer, String> {
    let Some(stopped) = Stopped::read(repo_root)? else {
        return Ok(GitAbortAnswer::Changed);
    };
    let Some(merged) = stopped.merged() else {
        return Ok(GitAbortAnswer::Changed);
    };
    let plan = Plan::read(repo_root, &stopped, merged)?;
    Ok(
        match abort::abort(turn, repo_root, &stopped, merged, &plan, question)? {
            Aborted::Done { put_back } => GitAbortAnswer::Aborted {
                put_back,
                kept: plan.kept(),
            },
            Aborted::Changed => GitAbortAnswer::Changed,
            Aborted::Refused(reason) => GitAbortAnswer::Refused { reason },
            Aborted::NotBack { paths, reason } => GitAbortAnswer::NotBack { paths, reason },
        },
    )
}

/// `answer`, or the lock of the index that kept Git from it. It is never deleted.
fn or_locked<T>(
    repo_root: &Path,
    answer: Result<T, String>,
    locked: impl FnOnce(String) -> T,
) -> Result<T, String> {
    match answer {
        Err(error) if is_about_a_lock(&error) => {
            let git_dir = printed(repo_root, &["rev-parse", "--absolute-git-dir"], b"")?;
            let git_dir = readable(&git_dir);
            let lock = Path::new(git_dir.trim_end_matches(['\r', '\n'])).join("index.lock");
            Ok(locked(lock.to_string_lossy().into_owned()))
        }
        answer => answer,
    }
}

/// What a coded error says after its code.
fn words(error: &str) -> String {
    let said = error.split_once(": ").map_or("", |(_, said)| said);
    said.to_string()
}

fn is_about_a_lock(said: &str) -> bool {
    said.contains("index.lock")
}

/// A file as the page showed it.
#[derive(Debug, Clone, Deserialize)]
pub struct FileShown {
    pub(super) path: String,
    pub(super) stamp: String,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum GitFinishAnswer {
    NotReady(NotReady),
    Commit(GitCommitAnswer),
}

/// These conflicts are open, and nothing was committed.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename = "notReady")]
pub struct NotReady {
    paths: Vec<String>,
}

/// Commits the merge with the message Git prepared, once each conflict was settled as `files` shows
/// it. Everything that is staged goes in, as Git has it with a merge. `None` outside a repository.
/// `git_commit_stop` ends it.
#[tauri::command]
pub async fn git_merge_finish(
    vault_path: String,
    files: Vec<FileShown>,
) -> Result<Option<GitFinishAnswer>, String> {
    let stopped = GitFinishAnswer::Commit(git_review::repository_commit::stopped(Vec::new()));
    in_turn_until_stopped(vault_path, stopped, move |turn, running| {
        finish::finish(turn, running, &files)
    })
    .await
}

fn repository_of(vault_path: &str) -> Result<Option<PathBuf>, String> {
    find_repo_root(&GrantedVault::named_or_code(vault_path)?)
}
