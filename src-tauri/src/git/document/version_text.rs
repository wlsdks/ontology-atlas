//! The text of one document at a commit, or before the commit changed it, with what a restore of
//! that text would take away.
//!
//! A file that a commit renamed from a secret name is withheld at that commit alone. In a later
//! one it is an ordinary file under an ordinary name, and its text before that later one is shown.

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
use super::super::passages::versions::{Text, Wanted, is_document, texts_at};
use super::super::passages::{CommitChanges, SentChange, text_on_disk};
use super::super::repo::{read_head, require_repo_root, vault_pathspec};
use super::super::runner::run_git;
use super::withheld::{FileOnDisk, GuardedChange, is_secret_name, read_without_links};
use super::{NamedCommit, is_file_at, read_identity, validate_restore_source, vault_document_path};
use crate::coded_error::coded;
use crate::vault::GrantedVault;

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
            .version_of(&folder.repo_root, &path)?
            .ok_or_else(not_changed)?;
        if changes.is_parent_missing(&folder.repo_root)? {
            return Ok(GitVersionText::ParentNotFetched);
        }
        if version.new == Some(Text::SecretName) {
            return Ok(GitVersionText::SecretName);
        }
        let (Some(old), Some(source)) = (version.old, changes.commit.first_parent) else {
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
        let source = NamedCommit::read(&folder.repo_root, &validate_restore_source(&commit)?)?;
        match folder.committed_text(&source, &path)? {
            Some(text) => folder.answer(text, path, source.hash),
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
        let vault_dir = GrantedVault::named_or_code(vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        Ok(Self {
            vault_dir: vault_dir.into_path(),
            repo_root,
            vault_spec,
        })
    }

    /// The document as `commit` holds it; `None` when it does not. A name that `commit` itself gave
    /// to a secret file is unread, as in that commit's passages.
    fn committed_text(&self, commit: &NamedCommit, path: &str) -> Result<Option<Text>, String> {
        let Some(is_file) = is_file_at(&self.repo_root, &commit.hash, path)? else {
            return Ok(None);
        };
        // A link's text is where it leads, and a folder or another repository has none.
        if !is_file {
            return Ok(Some(Text::NotDocument));
        }
        let guard = GuardedChange::of_commit(&self.repo_root, &self.vault_spec, commit)?;
        let wanted = Wanted {
            commit: &commit.hash,
            path,
            is_withheld: guard.withheld().contains(path),
        };
        Ok(texts_at(&self.repo_root, &[wanted])?.into_iter().next())
    }

    /// The file as it is now, unread when the uncommitted change gave it a secret file's text.
    fn text_now(&self, path: &str, at_head: Option<&Text>) -> Result<Option<Text>, String> {
        let is_clean = get_porcelain_status(&self.repo_root, path)?.is_empty();
        if !is_clean {
            let guard =
                GuardedChange::uncommitted(&self.repo_root, &self.vault_dir, &self.vault_spec)?;
            if guard.withheld().contains(path) {
                return Ok(Some(Text::SecretName));
            }
        }
        let now = text_on_disk(&self.repo_root.join(path), path, &self.vault_dir);
        // Git checks a file out with the line breaks the repository asks for: no change of its text.
        let committed = at_head.and_then(Text::as_read);
        let is_checked_out = is_clean
            && now
                .as_ref()
                .and_then(Text::as_read)
                .is_some_and(|now| Some(now.replace("\r\n", "\n").as_str()) == committed);
        Ok(if is_checked_out {
            at_head.cloned()
        } else {
            now
        })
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
        let head = read_head(&self.repo_root)?;
        let at_head = match head.as_deref() {
            Some(head) if head == source => old.clone(),
            Some(head) => {
                let head = NamedCommit::read(&self.repo_root, head)?;
                self.committed_text(&head, &path)?
            }
            None => None,
        };
        // Before the text, so a restore refuses what is written after it.
        let read_at = file_time(&file);
        let now = self.text_now(&path, at_head.as_ref())?;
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

    /// Whether a document of the folder declares the `uid` that `text` declares, as its own or among
    /// those merged into it. Git finds the files that hold it, untracked ones included, and a
    /// mention in prose is none.
    fn holds_identity_of(&self, text: &str) -> Result<bool, String> {
        let document = Document::from_text(text);
        let uid = document.frontmatter().text("uid");
        let Some(uid) = uid.filter(|uid| !uid.is_empty()) else {
            return Ok(false);
        };
        // A repository set to search its submodules refuses `--untracked` without the third word.
        let search = [
            "grep",
            "--untracked",
            "--no-color",
            "--no-recurse-submodules",
            "--files-with-matches",
            "-z",
            "-F",
            "-e",
            uid,
            "--",
            &self.vault_spec,
        ];
        let found = run_git(&self.repo_root, &search)?;
        // No match is a failure too, and a silent one.
        if !found.success && !found.stderr.trim().is_empty() {
            return Err(coded("git-command-failed", found.stderr));
        }
        let mut holding = found.stdout.split('\0').filter(|path| is_document(path));
        Ok(holding.any(|path| self.declares(path, uid)))
    }

    /// A file that is not read could be the one: the caller then offers no restore.
    fn declares(&self, path: &str, uid: &str) -> bool {
        let file = self.repo_root.join(path);
        if is_secret_name(path) {
            return true;
        }
        match read_without_links(&self.vault_dir, &file, u64::MAX) {
            FileOnDisk::Read(bytes) => {
                let identity = read_identity(&String::from_utf8_lossy(&bytes));
                identity.uid.as_deref() == Some(uid)
                    || identity.merged_uids.iter().any(|merged| merged == uid)
            }
            FileOnDisk::Missing => false,
            FileOnDisk::NotAFile | FileOnDisk::TooLarge | FileOnDisk::Unreadable => true,
        }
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
                let (hash, printed) = record.split_once('\n').unwrap_or((record, ""));
                if !printed.trim().is_empty() {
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
