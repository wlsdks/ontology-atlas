//! The text of one document at a commit, or before the commit changed it, with what a restore of
//! that text would take away.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::BTreeSet;
use std::path::PathBuf;

use serde::Serialize;
use vault_document::Document;

use super::super::changes::{file_time, get_porcelain_status};
use super::super::commits::{LOG_WITH_FILES, log_records};
use super::super::passages::document_change::document_change;
use super::super::passages::versions::{Text, texts_at};
use super::super::passages::{
    CommitChanges, SentChange, files_of_commit, text_on_disk, withheld_uncommitted,
};
use super::super::repo::{get_head_hash, require_repo_root, vault_pathspec};
use super::super::runner::{run_git, validate_vault_dir};
use super::withheld::withheld_in;
use super::{validate_restore_source, vault_document_path};
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// Leaving commits named in the question; `total` counts them all.
const MAX_LEAVING: usize = 3;
/// Merges asked about in one run, so a command line stays under Windows's 32,767 characters.
const MERGES_PER_RUN: usize = 400;

/// What `git_restore_file` needs to write exactly `text`, and what goes when it does.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreTarget {
    text: String,
    path: String,
    /// A full hash, `HEAD` too: the text shown is the one written, wherever the branch moves.
    source: String,
    /// The time of the file `uncommitted` was read from, for `RestoreOver::ReadAt`; `None` when no
    /// file is there now, which is `RestoreOver::Deleted`.
    read_at: Option<f64>,
    /// From the document at `HEAD` to `text`: what later commits wrote and this takes back. `None`
    /// when a side could not be compared; no change is no places.
    committed: Option<SentChange>,
    /// From the file to `HEAD`: words that no commit holds. `None` as in `committed`.
    uncommitted: Option<SentChange>,
    leaving: LeavingCommits,
}

/// The commits whose change to the document goes with a restore, newest first.
///
/// They are what `HEAD` has and `source` lacks among the commits that touched this path, so on two
/// branches that ran in parallel the other branch's commit counts and an older row of the list does
/// not. A merge counts only when it wrote words neither side had, as a settled conflict does: what
/// it brought is counted at the commits that wrote it. A document renamed since is counted back to
/// the rename.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeavingCommits {
    /// At most [`MAX_LEAVING`].
    commits: Vec<LeavingCommit>,
    total: usize,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeavingCommit {
    hash: String,
    short_hash: String,
    subject: String,
    iso_time: String,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitVersionText {
    Text(Box<RestoreTarget>),
    /// The document lives on under another name, by this commit or a later one. A restore writes
    /// under the old name only, which would leave two documents with one identity, so the text can
    /// be read and copied and no restore is offered.
    UnderOldName {
        text: String,
        old_path: String,
    },
    /// Before a commit: its parent has no such document, or it has no parent.
    NothingBefore,
    /// At a commit: it holds no such document, as the one that deleted it.
    NotThere,
    /// The commit has a parent this computer never fetched.
    ParentNotFetched,
    TooLarge,
    /// Its name, then or now, says it holds a secret; it was not read.
    SecretName,
    /// Not text, a link, or not on this computer.
    Unreadable,
}

/// The document at the commit's own first parent. Parallel branches can put another text in the
/// next row of a history, so no caller derives it from a list. `relative_path` is the document's
/// name in `commit`, as `git_passages` gives it.
#[tauri::command(async)]
pub fn git_text_before(
    vault_path: String,
    relative_path: String,
    commit: String,
) -> Result<GitVersionText, String> {
    crate::blocking::in_place(|| {
        let folder = Folder::open(&vault_path)?;
        let path = vault_document_path(&relative_path, &folder.vault_spec)?;
        let not_changed = || coded("restore-source-missing", "");
        let changes = CommitChanges::read(&folder.repo_root, &folder.vault_spec, &commit)?;
        let version = changes
            .versions(&folder.repo_root, &folder.vault_spec, usize::MAX)?
            .into_iter()
            .find(|version| version.path == path)
            .ok_or_else(not_changed)?;
        if changes.is_parent_missing(&folder.repo_root)? {
            return Ok(GitVersionText::ParentNotFetched);
        }
        if version.new == Some(Text::SecretName) {
            return Ok(GitVersionText::SecretName);
        }
        let (Some(old), Some(source)) = (version.old, changes.first_parent) else {
            return Ok(GitVersionText::NothingBefore);
        };
        match (old, version.renamed_from) {
            (Text::Read(text), Some(old_path)) => {
                Ok(GitVersionText::UnderOldName { text, old_path })
            }
            (old, _) => folder.answer(old, path, source),
        }
    })
}

/// The document at `commit`, a hash or `HEAD`, under its name there. With `HEAD`, `uncommitted` is
/// what a discard takes away.
#[tauri::command(async)]
pub fn git_text_at(
    vault_path: String,
    relative_path: String,
    commit: String,
) -> Result<GitVersionText, String> {
    crate::blocking::in_place(|| {
        let folder = Folder::open(&vault_path)?;
        let path = vault_document_path(&relative_path, &folder.vault_spec)?;
        let named = format!("{}^{{commit}}", validate_restore_source(&commit)?);
        let verify = [
            "rev-parse",
            "--verify",
            "--quiet",
            "--end-of-options",
            &named,
        ];
        let out = run_git(&folder.repo_root, &verify)?;
        if !out.success {
            return Err(coded("restore-source-missing", ""));
        }
        let source = out.stdout.trim().to_string();
        match folder.committed_text(&source, &path)? {
            Some(text) => folder.answer(text, path, source),
            None => Ok(GitVersionText::NotThere),
        }
    })
}

struct Folder {
    vault_dir: PathBuf,
    repo_root: PathBuf,
    vault_spec: String,
}

impl Folder {
    fn open(vault_path: &str) -> Result<Self, String> {
        let vault_dir = validate_vault_dir(vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        Ok(Self {
            vault_dir,
            repo_root,
            vault_spec,
        })
    }

    /// The document as `commit` holds it; `None` when it does not. A name that `commit` itself gave
    /// to a secret file is unread, as in that commit's passages.
    fn committed_text(&self, commit: &str, path: &str) -> Result<Option<Text>, String> {
        let list = ["ls-tree", "--full-tree", "-z", commit, "--", path];
        let listed = run_git(&self.repo_root, &list)?;
        if !listed.success {
            return Err(coded("git-command-failed", listed.stderr));
        }
        if listed.stdout.is_empty() {
            return Ok(None);
        }
        // A link's text is where it leads, and a folder or another repository has none.
        if !listed.stdout.starts_with("100") {
            return Ok(Some(Text::NotDocument));
        }
        let files = files_of_commit(&self.repo_root, commit)?;
        let withheld = withheld_in(&files, &self.vault_spec);
        let read = texts_at(&self.repo_root, &[(commit, path)], &withheld)?;
        Ok(read.into_iter().next())
    }

    /// The file as it is now, unread when an uncommitted rename gave it a secret file's text.
    fn text_now(&self, path: &str, has_head: bool) -> Result<Option<Text>, String> {
        let rows = get_porcelain_status(&self.repo_root, path)?;
        let withheld = withheld_uncommitted(&self.repo_root, &self.vault_spec, &rows, has_head)?;
        if withheld.contains(path) {
            return Ok(Some(Text::SecretName));
        }
        Ok(text_on_disk(
            &self.repo_root.join(path),
            path,
            &self.vault_dir,
        ))
    }

    /// `old` as the document at `source`, with what restoring it would take away.
    fn answer(&self, old: Text, path: String, source: String) -> Result<GitVersionText, String> {
        let text = match old {
            Text::Read(text) => text,
            Text::SecretName => return Ok(GitVersionText::SecretName),
            Text::TooLarge => return Ok(GitVersionText::TooLarge),
            Text::NotDocument | Text::Unreadable => return Ok(GitVersionText::Unreadable),
        };
        let file = self.repo_root.join(&path);
        if !file.exists() && self.holds_identity_of(&text)? {
            return Ok(GitVersionText::UnderOldName {
                text,
                old_path: path,
            });
        }
        let old = Some(Text::Read(text.clone()));
        let head = get_head_hash(&self.repo_root);
        let at_head = match head.as_deref() {
            Some(head) if head == source => old.clone(),
            Some(head) => self.committed_text(head, &path)?,
            None => None,
        };
        // Before the text, so a restore refuses what is written after it.
        let read_at = file_time(&file);
        let now = self.text_now(&path, head.is_some())?;
        let leaving = match head {
            Some(head) if at_head != old => self.leaving(&source, &head, &path)?,
            _ => LeavingCommits::default(),
        };
        Ok(GitVersionText::Text(Box::new(RestoreTarget {
            committed: change(at_head.as_ref(), old.as_ref()),
            uncommitted: change(now.as_ref(), at_head.as_ref()),
            text,
            path,
            source,
            read_at,
            leaving,
        })))
    }

    /// Whether a document of the folder names the `uid` that `text` declares, as its own or among
    /// those merged into it. One search by Git, untracked documents included.
    fn holds_identity_of(&self, text: &str) -> Result<bool, String> {
        let document = Document::from_text(text);
        let uid = document.frontmatter().text("uid");
        let Some(uid) = uid.filter(|uid| !uid.is_empty()) else {
            return Ok(false);
        };
        let search = ["grep", "--quiet", "--untracked", "-F", "-e", uid, "--"];
        let search = [&search[..], &[self.vault_spec.as_str()]].concat();
        Ok(run_git(&self.repo_root, &search)?.success)
    }

    fn leaving(&self, source: &str, head: &str, path: &str) -> Result<LeavingCommits, String> {
        let range = format!("{source}..{head}");
        let mut args = LOG_WITH_FILES.to_vec();
        let format = "--format=%x00%H%x00%h%x00%s%x00%cI%x00%P";
        args.extend([format, "--end-of-options", &range, "--", path]);
        let out = run_git(&self.repo_root, &args)?;
        if !out.success {
            return Err(coded("git-command-failed", out.stderr));
        }
        let touched: Vec<(LeavingCommit, bool)> = log_records(&out.stdout, 5)
            .into_iter()
            .filter_map(|record| {
                let &[hash, short_hash, subject, iso_time, parents] = record.fields.as_slice()
                else {
                    return None;
                };
                let commit = LeavingCommit {
                    hash: hash.to_string(),
                    short_hash: short_hash.to_string(),
                    subject: subject.to_string(),
                    iso_time: iso_time.to_string(),
                };
                Some((commit, parents.contains(' ')))
            })
            .collect();
        let merges: Vec<&str> = touched
            .iter()
            .filter(|(_, is_merge)| *is_merge)
            .map(|(commit, _)| commit.hash.as_str())
            .collect();
        let wrote = self.merges_that_wrote(&merges, path)?;
        let mut commits: Vec<LeavingCommit> = touched
            .into_iter()
            .filter(|(commit, is_merge)| !is_merge || wrote.contains(&commit.hash))
            .map(|(commit, _)| commit)
            .collect();
        let total = commits.len();
        commits.truncate(MAX_LEAVING);
        Ok(LeavingCommits { commits, total })
    }

    /// The merges whose text of `path` holds a line that no parent gave it: Git's dense combined
    /// diff leaves out every hunk taken whole from one side.
    fn merges_that_wrote(&self, merges: &[&str], path: &str) -> Result<BTreeSet<String>, String> {
        let mut wrote = BTreeSet::new();
        for merges in merges.chunks(MERGES_PER_RUN) {
            let mut args = vec!["show", "--cc", "--no-color", "--format=%x00%H"];
            args.extend(merges);
            args.extend(["--", path]);
            let out = run_git(&self.repo_root, &args)?;
            if !out.success {
                return Err(coded("git-command-failed", out.stderr));
            }
            for record in out.stdout.split('\0') {
                let (hash, patch) = record.split_once('\n').unwrap_or((record, ""));
                if !patch.trim().is_empty() {
                    wrote.insert(hash.to_string());
                }
            }
        }
        Ok(wrote)
    }
}

/// `None` when a side that is there could not be read, so an unread side is never "no change".
fn change(old: Option<&Text>, new: Option<&Text>) -> Option<SentChange> {
    let is_read = |side: Option<&Text>| side.is_none_or(|text| text.as_read().is_some());
    (is_read(old) && is_read(new)).then(|| {
        SentChange::alone(document_change(
            old.and_then(Text::as_read),
            new.and_then(Text::as_read),
        ))
    })
}
