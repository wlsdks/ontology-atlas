//! The text of a document before one commit changed it.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::Path;

use serde::Serialize;
use vault_document::Document;

use super::super::changes::file_time;
use super::super::passages::document_change::document_change;
use super::super::passages::versions::Text;
use super::super::passages::{CommitChanges, SentChange, text_on_disk};
use super::super::repo::{require_repo_root, vault_pathspec};
use super::super::runner::{run_git, validate_vault_dir};
use super::vault_document_path;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// What `git_restore_file` needs to write exactly `text`, and what goes when it does.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreTarget {
    text: String,
    path: String,
    source: String,
    /// The time of the file `replaces` was read from, for `RestoreOver::ReadAt`; `None` when no
    /// file is there now, which is `RestoreOver::Deleted`.
    read_at: Option<f64>,
    /// From the document as it is now to `text`: every later change among what leaves. `None` when
    /// there is no file or it could not be compared.
    replaces: Option<SentChange>,
}

/// The document at the commit's own first parent. Parallel branches can put another text in the
/// next row of a history, so no caller derives it from a list.
#[derive(Debug, PartialEq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitTextBefore {
    Text(Box<RestoreTarget>),
    /// The document lives on under another name, by this commit or a later one. A restore writes
    /// under the old name only, which would leave two documents with one identity, so the text can
    /// be read and copied and no restore is offered.
    UnderOldName {
        text: String,
        old_path: String,
    },
    /// The parent has no such document, or the commit has no parent.
    NothingBefore,
    /// The commit has a parent this computer never fetched.
    ParentNotFetched,
    TooLarge,
    /// Its name, then or now, says it holds a secret; it was not read.
    SecretName,
    /// Not text, or not on this computer.
    Unreadable,
}

/// `relative_path` is the document's name in `commit`, as `git_passages` gives it.
#[tauri::command(async)]
pub fn git_text_before(
    vault_path: String,
    relative_path: String,
    commit: String,
) -> Result<GitTextBefore, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        let path = vault_document_path(&relative_path, &vault_spec)?;
        let not_changed = || coded("restore-source-missing", "");
        let changes =
            CommitChanges::read(&repo_root, &vault_spec, &commit)?.ok_or_else(not_changed)?;
        let version = changes
            .versions(&repo_root, &vault_spec, usize::MAX)?
            .into_iter()
            .find(|version| version.path == path)
            .ok_or_else(not_changed)?;
        if changes.is_parent_missing(&repo_root)? {
            return Ok(GitTextBefore::ParentNotFetched);
        }
        if version.new == Some(Text::SecretName) {
            return Ok(GitTextBefore::SecretName);
        }
        let (Some(old), Some(source)) = (version.old, changes.first_parent) else {
            return Ok(GitTextBefore::NothingBefore);
        };
        Ok(match old {
            Text::Read(text) => {
                let old_path = version.renamed_from.clone().unwrap_or(path);
                let is_elsewhere = version.renamed_from.is_some()
                    || (!repo_root.join(&old_path).exists()
                        && holds_identity_of(&repo_root, &vault_spec, &text)?);
                if is_elsewhere {
                    GitTextBefore::UnderOldName { text, old_path }
                } else {
                    let file = repo_root.join(&old_path);
                    // Before the text, so a restore refuses what is written after it.
                    let read_at = file_time(&file);
                    let replaces = match text_on_disk(&file, &old_path, &vault_dir) {
                        Some(Text::Read(now)) => {
                            Some(SentChange::alone(document_change(Some(&now), Some(&text))))
                        }
                        _ => None,
                    };
                    GitTextBefore::Text(Box::new(RestoreTarget {
                        text,
                        path: old_path,
                        source,
                        read_at,
                        replaces,
                    }))
                }
            }
            Text::SecretName => GitTextBefore::SecretName,
            Text::TooLarge => GitTextBefore::TooLarge,
            Text::NotDocument | Text::Unreadable => GitTextBefore::Unreadable,
        })
    })
}

/// Whether a document of the folder names the `uid` that `text` declares, as its own or among those
/// merged into it. One search by Git, untracked documents included.
fn holds_identity_of(repo_root: &Path, vault_spec: &str, text: &str) -> Result<bool, String> {
    let document = Document::from_text(text);
    let Some(uid) = document
        .frontmatter()
        .text("uid")
        .filter(|uid| !uid.is_empty())
    else {
        return Ok(false);
    };
    let search = [
        "grep",
        "--quiet",
        "--untracked",
        "-F",
        "-e",
        uid,
        "--",
        vault_spec,
    ];
    Ok(run_git(repo_root, &search)?.success)
}
