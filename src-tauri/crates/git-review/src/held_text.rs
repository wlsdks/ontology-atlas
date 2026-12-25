//! The texts that a press took out of a file and that can still come back: what Discard, Restore, a
//! chosen side or an abort replaced. They stand in this process's memory alone, 8 MB of them at most, until
//! Atlas closes or they are put back. Nothing held is dropped for a new one, and none of it is
//! written down or logged.
//!
//! An act begins a [`Taking`], has it hold each text before the file changes, and finishes it with
//! what it left in each file's place ([`Left`]). Put back writes only over exactly that, or where
//! nothing stands.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use act_door::Turn;
use serde::Serialize;

use super::discard::take_up_unfinished;
use super::repo::find_repo_root;
use super::repository_commit::running::Doing;
use super::turn::{at_once, in_turn};
use granted_vault::GrantedVault;

mod aside;
mod put_back;
mod standing;
#[cfg(test)]
mod tests;
mod version;

pub(super) use aside::{Aside, is_free, is_on_the_disk_of_git, move_exclusively, on_another_disk};
pub(super) use standing::{Left, Standing};
pub(super) use version::Version;

/// All the texts held at one time, whatever the repository.
pub(super) const MOST_HELD: usize = 8 * 1024 * 1024;

/// The act that took a text, which the list names it under.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Act {
    Discard,
    /// The version of an earlier commit in the place of a document.
    Restore,
    /// A side chosen for a file in conflict that somebody had edited.
    Side,
    Abort,
}

impl Act {
    /// The word a file aside is marked with, so that a later run of Atlas knows the act.
    fn mark(self) -> &'static str {
        match self {
            Self::Discard => "discard",
            Self::Restore => "restore",
            Self::Side => "side",
            Self::Abort => "abort",
        }
    }

    fn of_mark(mark: &str) -> Option<Self> {
        let acts = [Self::Discard, Self::Restore, Self::Side, Self::Abort];
        acts.into_iter().find(|act| act.mark() == mark)
    }
}

struct HeldFile {
    /// What Put back is asked with for this file alone.
    number: u32,
    /// From the top of the repository.
    path: String,
    was: Arc<Standing>,
    left: Left,
    /// Its text is in no answer, a copy of it included.
    is_withheld: bool,
    /// The act took it out of the staged changes, where Put back does not return it.
    is_unstaged: bool,
}

struct HeldAct {
    /// What Put back is asked with for all its files.
    number: u32,
    act: Act,
    taken_at: SystemTime,
    repo_root: PathBuf,
    files: Vec<HeldFile>,
}

struct Store {
    last_number: u32,
    bytes: usize,
    acts: Vec<HeldAct>,
}

static STORE: Mutex<Store> = Mutex::new(Store {
    last_number: 0,
    bytes: 0,
    acts: Vec::new(),
});

fn store() -> MutexGuard<'static, Store> {
    STORE.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Store {
    fn next_number(&mut self) -> u32 {
        self.last_number += 1;
        self.last_number
    }

    fn has_room(&self, bytes: usize) -> bool {
        self.bytes
            .checked_add(bytes)
            .is_some_and(|all| all <= MOST_HELD)
    }
}

/// Whether a text of this many bytes would be held now.
pub(super) fn has_room(bytes: usize) -> bool {
    store().has_room(bytes)
}

/// The texts one act is about to replace. Dropped before it is finished, it holds none of them.
pub(super) struct Taking {
    act: Act,
    repo_root: PathBuf,
    files: Vec<HeldFile>,
    bytes: usize,
}

impl Taking {
    pub(super) fn begin(act: Act, repo_root: &Path) -> Self {
        Self {
            act,
            repo_root: repo_root.to_path_buf(),
            files: Vec::new(),
            bytes: 0,
        }
    }

    /// Holds what stood at `path`; `false`, and nothing is held of it, when there is no room.
    #[must_use]
    pub(super) fn hold(&mut self, path: &str, was: Standing, is_withheld: bool) -> bool {
        let bytes = was.len();
        let mut store = store();
        if !store.has_room(bytes) {
            return false;
        }
        store.bytes += bytes;
        self.bytes += bytes;
        self.files.push(HeldFile {
            number: store.next_number(),
            path: path.to_string(),
            was: Arc::new(was),
            left: Left::Unknown,
            is_withheld,
            is_unstaged: false,
        });
        true
    }

    /// The files were staged, and are no longer.
    pub(super) fn note_unstaged(&mut self) {
        for file in &mut self.files {
            file.is_unstaged = true;
        }
    }

    /// The act is done, and `left` says what it left at each path. The number puts all the files
    /// back; `None` when it held none.
    pub(super) fn finish(self, left: impl Fn(&str) -> Left) -> Option<u32> {
        self.finish_at(SystemTime::now(), left)
    }

    /// As [`Taking::finish`], of an act at another time.
    pub(super) fn finish_at(
        mut self,
        taken_at: SystemTime,
        left: impl Fn(&str) -> Left,
    ) -> Option<u32> {
        let mut files = std::mem::take(&mut self.files);
        if files.is_empty() {
            return None;
        }
        for file in &mut files {
            file.left = left(&file.path);
        }
        // They are the store's now, and are not given back when this is dropped.
        self.bytes = 0;
        let mut store = store();
        let number = store.next_number();
        store.acts.push(HeldAct {
            number,
            act: self.act,
            taken_at,
            repo_root: std::mem::take(&mut self.repo_root),
            files,
        });
        Some(number)
    }
}

impl Drop for Taking {
    fn drop(&mut self) {
        store().bytes -= self.bytes;
    }
}

/// One act and the files of it that can still be put back.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHeldAct {
    act: Act,
    /// Milliseconds since 1970.
    taken_at: u64,
    /// Puts all of them back.
    put_back: u32,
    files: Vec<GitHeldFile>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHeldFile {
    /// Puts this one back.
    put_back: u32,
    /// From the top of the repository.
    path: String,
    withheld: bool,
    /// `git_held_text` answers its text.
    can_copy: bool,
    /// The act brought a deleted file back, so Put back deletes it again.
    was_deleted: bool,
}

/// What can be put back in the repository around the open folder, the latest act first; `None`
/// outside one. A file that an earlier run of Atlas left in the middle of an act is put back in its
/// place, or is among them.
#[tauri::command]
pub async fn git_held_texts(vault_path: String) -> Result<Option<Vec<GitHeldAct>>, String> {
    at_once(vault_path, |turn, vault| held_texts(turn.as_ref(), vault)).await
}

pub(super) fn held_texts(
    turn: Option<&Turn>,
    vault: &GrantedVault,
) -> Result<Option<Vec<GitHeldAct>>, String> {
    let Some(root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    if let Some(turn) = turn {
        take_up_unfinished(turn, &root);
    }
    Ok(Some(listed(&root)))
}

fn listed(repo_root: &Path) -> Vec<GitHeldAct> {
    let store = store();
    let here = store.acts.iter().rev();
    here.filter(|held| held.repo_root == repo_root)
        .map(|held| GitHeldAct {
            act: held.act,
            taken_at: milliseconds(held.taken_at),
            put_back: held.number,
            files: held
                .files
                .iter()
                .map(|file| GitHeldFile {
                    put_back: file.number,
                    path: file.path.clone(),
                    withheld: file.is_withheld,
                    can_copy: file.text().is_some(),
                    was_deleted: matches!(*file.was, Standing::Nothing),
                })
                .collect(),
        })
        .collect()
}

fn milliseconds(time: SystemTime) -> u64 {
    let since = time.duration_since(UNIX_EPOCH).unwrap_or_default();
    u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
}

impl HeldFile {
    /// What may be copied; none of a withheld file, and of one that is no text.
    fn text(&self) -> Option<&str> {
        match &*self.was {
            Standing::File { bytes, .. } if !self.is_withheld && !bytes.contains(&0) => {
                std::str::from_utf8(bytes).ok()
            }
            _ => None,
        }
    }
}

/// The kept text of one file, for the person to copy when it cannot be put back. `None` for a
/// withheld file, for one that is no text, and when it is held no more.
#[tauri::command(async)]
pub fn git_held_text(vault_path: String, put_back: u32) -> Result<Option<String>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(root) = repository_of(&vault_path)? else {
            return Ok(None);
        };
        let store = store();
        let here = store.acts.iter().filter(|held| held.repo_root == root);
        let mut files = here.flat_map(|held| {
            let is_only = held.number == put_back && held.files.len() == 1;
            held.files.iter().map(move |file| (is_only, file))
        });
        let asked = files.find(|(is_only, file)| *is_only || file.number == put_back);
        let text = asked.and_then(|(_, file)| file.text());
        Ok(text.map(str::to_string))
    })
}

/// Back, with nothing to say of the staged changes.
#[cfg(test)]
pub(super) const BACK: GitPutBackAnswer = GitPutBackAnswer::Back { unstaged: false };

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitPutBackAnswer {
    Back {
        /// It had been staged, and is so no longer.
        unstaged: bool,
    },
    /// `paths` hold something the act did not leave there, which stands untouched, and their texts
    /// are still held. The act's other files are back.
    ChangedSince {
        paths: Vec<String>,
        /// One of them is withheld: the newer file has to be moved away first.
        withheld: bool,
        can_copy: bool,
    },
    /// It was put back already, or Atlas was closed since.
    Gone,
}

/// Writes back the text of one file, or of every file of one act, by the number an answer or the
/// list gave. `None` outside a repository.
#[tauri::command]
pub async fn git_put_back(
    vault_path: String,
    put_back: u32,
) -> Result<Option<GitPutBackAnswer>, String> {
    in_turn(vault_path, Doing::File, move |turn, vault| {
        put_back_held(turn, vault, put_back)
    })
    .await
}

pub(super) fn put_back_held(
    turn: &Turn,
    vault: &GrantedVault,
    number: u32,
) -> Result<Option<GitPutBackAnswer>, String> {
    let root = find_repo_root(vault)?;
    root.map(|root| put_back::put_back(turn, &root, number))
        .transpose()
}

fn repository_of(vault_path: &str) -> Result<Option<PathBuf>, String> {
    find_repo_root(&GrantedVault::named_or_code(vault_path)?)
}
