//! Discard of one changed file of the repository.
//!
//! A file that the last commit has goes back to it, and what stood there is held for Put back; when
//! there is no room it goes to the Trash first. A new file goes to the Trash, a renamed one is both.
//! The page asks before the press, and the press is refused when what it asked about is no longer
//! what stands. No text goes that is neither held nor in the Trash, unless the question said so.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use act_door::Turn;
use serde::Serialize;

use super::repo::find_repo_root;
use super::repository_commit::running::Doing;
use super::turn::{at_once, in_turn};
use crate::trash::{show, system_trash};
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;

mod act;
mod case;
mod last_commit;
#[cfg(test)]
mod tests;
mod unfinished;

pub(super) use last_commit::{clear, left, unstage};
pub(super) use unfinished::take_up_unfinished;

pub(super) use case::{Asked, Instead};
use case::{Case, Goes, Why};

/// What the press would do, for the question before it.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitDiscardQuestion {
    Asks {
        goes: Goes,
        /// Changed places. `None` where they are not countable or would tell of a withheld file.
        changes: Option<usize>,
        /// The text can be put back until Atlas closes.
        held: bool,
        /// There is no room to hold it, and it goes there. With neither, and `goes` the last commit,
        /// it cannot be recovered.
        instead: Option<Instead>,
    },
    /// The file is not what the page shows.
    Changed,
    Refused {
        why: Why,
    },
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitDiscardAnswer {
    Done {
        /// For `git_put_back`.
        put_back: Option<u32>,
        /// For `git_show_trashed`. Without it and `put_back` the file is in the Trash all the same,
        /// where the question said it goes there, and the system did not tell its place.
        trashed: Option<u32>,
        /// Names that Git still has as staged, since another Git held its index all the while.
        still_staged: Vec<String>,
    },
    /// Nothing changed. The reason is the system's, in the person's language.
    TrashFailed {
        reason: String,
    },
    /// This system's Trash is not used, and nothing changed.
    Unsupported,
    /// The file, or what the press would do with it, is not what the question said; nothing changed.
    Changed,
    Refused {
        why: Why,
    },
    /// Another Git is writing here, and nothing changed. The file is its lock, in full.
    Locked {
        file: String,
    },
}

/// What Discard of the changed file `path` would do, as the row with this `stamp` shows it. `None`
/// outside a repository.
#[tauri::command]
pub async fn git_discard_ask(
    vault_path: String,
    path: String,
    old_path: Option<String>,
    stamp: String,
) -> Result<Option<GitDiscardQuestion>, String> {
    let asked = Asked {
        path,
        old_path,
        stamp,
    };
    at_once(vault_path, move |turn, vault| {
        ask(turn.as_ref(), vault, &asked)
    })
    .await
}

pub(super) fn ask(
    turn: Option<&Turn>,
    vault: &GrantedVault,
    asked: &Asked,
) -> Result<Option<GitDiscardQuestion>, String> {
    let Some(root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    if let Some(turn) = turn {
        take_up_unfinished(turn, &root);
    }
    let trash = system_trash();
    let case = Case::read(&root, asked, trash.is_here())?;
    Ok(Some(match case {
        Case::Changed => GitDiscardQuestion::Changed,
        Case::Refused(why) => GitDiscardQuestion::Refused { why },
        Case::Open(open) => GitDiscardQuestion::Asks {
            goes: open.goes,
            changes: open.changes(&root),
            held: open.is_held(),
            instead: open.instead(),
        },
    }))
}

/// Discards the changed file `path`. `held` and `instead` are what the question said. `None` outside
/// a repository.
#[tauri::command]
pub async fn git_discard(
    vault_path: String,
    path: String,
    old_path: Option<String>,
    stamp: String,
    held: bool,
    instead: Option<Instead>,
) -> Result<Option<GitDiscardAnswer>, String> {
    let asked = Asked {
        path,
        old_path,
        stamp,
    };
    let agreed = Agreed { held, instead };
    in_turn(vault_path, Doing::File, move |turn, vault| {
        discard(turn, vault, &asked, agreed)
    })
    .await
}

/// What the question said.
pub(super) struct Agreed {
    pub(super) held: bool,
    pub(super) instead: Option<Instead>,
}

pub(super) fn discard(
    turn: &Turn,
    vault: &GrantedVault,
    asked: &Asked,
    agreed: Agreed,
) -> Result<Option<GitDiscardAnswer>, String> {
    let Some(root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    let trash = system_trash();
    take_up_unfinished(turn, &root);
    let answer = match Case::read(&root, asked, trash.is_here())? {
        Case::Changed => GitDiscardAnswer::Changed,
        Case::Refused(why) => GitDiscardAnswer::Refused { why },
        Case::Open(open) if (open.is_held(), open.instead()) != (agreed.held, agreed.instead) => {
            GitDiscardAnswer::Changed
        }
        Case::Open(open) => act::discard(turn, &root, *open, &*trash)?,
    };
    Ok(Some(answer))
}

/// Where the files went that Discard put in the Trash since Atlas started; each one's number is its
/// place in here.
static TRASHED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn note_trashed(place: PathBuf) -> u32 {
    let mut trashed = TRASHED.lock().unwrap_or_else(PoisonError::into_inner);
    trashed.push(place);
    u32::try_from(trashed.len()).unwrap_or(u32::MAX)
}

fn trashed_place(number: u32) -> Option<PathBuf> {
    let trashed = TRASHED.lock().unwrap_or_else(PoisonError::into_inner);
    let at = usize::try_from(number).ok()?.checked_sub(1)?;
    trashed.get(at).cloned()
}

/// Selects a discarded file in the Trash, by the number `git_discard` gave.
#[tauri::command(async)]
pub fn git_show_trashed(vault_path: String, trashed: u32) -> Result<(), String> {
    actor_kit::blocking::in_place(|| {
        GrantedVault::named_or_code(&vault_path)?;
        let place = trashed_place(trashed);
        show(&place.ok_or_else(|| coded("reveal-failed", "no such discarded file"))?)
    })
}
