#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use hardened_git::OperationInProgress;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use vault_document::Document;

use super::changes::{FolderChanges, PorcelainRow, classify_change, file_time, get_folder_changes};
use super::discard::take_up_unfinished;
use super::held_text::{Left, OnlyAct};
use super::repo::{require_repo_root, unfinished, vault_pathspec};
use super::runner::{filtered_files, refuse_filtered, run_git, run_git_write};
use crate::app_shell::trash::system_trash;
use crate::coded_error::coded;
use crate::vault::GrantedVault;
use replacing::{Replaced, Replacing, Unheld};
use withheld::{FileOnDisk, GuardedChange, Withheld, is_secret_name, read_without_links};

mod replacing;
#[cfg(test)]
mod tests;
pub(super) mod version_text;
pub(super) mod withheld;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDocumentDiffResult {
    path: String,
    /// The whole document as context, so the reader can draw it and mark changes.
    diff: String,
    /// Git never saw it; every line reads as added.
    untracked: bool,
    /// `diff` is then empty.
    too_large: bool,
    /// Why the text is not sent; `diff` is then empty.
    withheld: Option<Withheld>,
}

impl GitDocumentDiffResult {
    fn withheld(path: String, untracked: bool, reason: Withheld) -> Self {
        Self {
            path,
            diff: String::new(),
            untracked,
            too_large: false,
            withheld: Some(reason),
        }
    }
}

/// The reader draws one element per line without windowing; past this ceiling
/// nothing is sent and the screen keeps its hunks, which always hold the changes.
const MAX_DOCUMENT_DIFF_LINES: usize = 3_000;

/// A capped answer carries no diff, since a prefix would read as the whole document.
fn cap_document_diff(path: String, diff: String, untracked: bool) -> GitDocumentDiffResult {
    if diff.lines().count() > MAX_DOCUMENT_DIFF_LINES {
        return GitDocumentDiffResult {
            path,
            diff: String::new(),
            untracked,
            too_large: true,
            withheld: None,
        };
    }
    GitDocumentDiffResult {
        path,
        diff,
        untracked,
        too_large: false,
        withheld: None,
    }
}

/// Context enough to send a document whole.
const WHOLE: &str = "-U1000000";

/// The file as text, empty when it is not there or is no text.
fn text_in_folder(vault_dir: &Path, repo_root: &Path, repo_rel: &str) -> Result<String, Withheld> {
    match read_without_links(vault_dir, &repo_root.join(repo_rel), u64::MAX) {
        FileOnDisk::Read(bytes) => Ok(String::from_utf8(bytes).unwrap_or_default()),
        FileOnDisk::NotAFile => Err(Withheld::NotAFile),
        FileOnDisk::Missing | FileOnDisk::TooLarge | FileOnDisk::Unreadable => Ok(String::new()),
    }
}

/// What `commit` changed in one document, against its first parent.
fn diff_at_commit(
    repo_root: &Path,
    vault_spec: &str,
    repo_rel: String,
    commit: &str,
) -> Result<GitDocumentDiffResult, String> {
    let commit = NamedCommit::read(repo_root, &validate_restore_source(commit)?)?;
    let guard = GuardedChange::of_commit(repo_root, vault_spec, &commit)?;
    if guard.would_print(&repo_rel) {
        return Ok(GitDocumentDiffResult::withheld(
            repo_rel,
            false,
            Withheld::SecretName,
        ));
    }
    if !guard.holds(&repo_rel) {
        return Ok(cap_document_diff(repo_rel, String::new(), false));
    }
    // As `git_commit_diff`: a clean merge's combined diff is empty.
    let mut args = vec!["show", "--format=", "--diff-merges=first-parent"];
    args.extend([&commit.hash, WHOLE, "--no-color", "--", &repo_rel]);
    let out = run_git(repo_root, &args)?;
    if !out.success {
        return Err(coded("restore-source-missing", ""));
    }
    Ok(cap_document_diff(repo_rel, out.stdout, false))
}

#[tauri::command(async)]
pub fn git_document_diff(
    vault_path: String,
    relative_path: String,
    source: Option<String>,
    previous_path: Option<String>,
) -> Result<GitDocumentDiffResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        let repo_rel = vault_document_path(&relative_path, &vault_spec)?;
        // Both names go into the pathspec so git pairs a rename; with only the new name
        // every line reads as added.
        let previous_rel = match previous_path
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty())
        {
            Some(previous) => Some(vault_document_path(previous, &vault_spec)?),
            None => None,
        };
        let is_secret =
            is_secret_name(&repo_rel) || previous_rel.as_deref().is_some_and(is_secret_name);
        if is_secret {
            return Ok(GitDocumentDiffResult::withheld(
                repo_rel,
                false,
                Withheld::SecretName,
            ));
        }

        if let Some(hash) = source.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            return diff_at_commit(&repo_root, &vault_spec, repo_rel, hash);
        }

        let FolderChanges {
            rows,
            filtered,
            uncompared,
        } = get_folder_changes(&repo_root, &repo_rel)?;
        let untracked = rows
            .iter()
            .any(|r| r.path == repo_rel && r.index == '?' && r.worktree == '?');
        let guard = GuardedChange::uncommitted(&repo_root, &vault_dir, &vault_spec)?;
        let is_withheld =
            guard.would_print(&repo_rel) || previous_rel.iter().any(|name| guard.would_print(name));
        if is_withheld {
            return Ok(GitDocumentDiffResult::withheld(
                repo_rel,
                untracked,
                Withheld::SecretName,
            ));
        }
        if untracked {
            let raw = match text_in_folder(&vault_dir, &repo_root, &repo_rel) {
                Ok(raw) => raw,
                Err(reason) => {
                    return Ok(GitDocumentDiffResult::withheld(repo_rel, true, reason));
                }
            };
            let mut diff = format!(
                "diff --git a/{repo_rel} b/{repo_rel}\n--- /dev/null\n+++ b/{repo_rel}\n@@ -0,0 +1 @@\n"
            );
            for line in raw.lines() {
                diff.push('+');
                diff.push_str(line);
                diff.push('\n');
            }
            return Ok(cap_document_diff(repo_rel, diff, true));
        }
        // The stored form against the document's own text would show every line as changed.
        refuse_filtered(&[filtered, uncompared].concat())?;
        if !guard.holds(&repo_rel) {
            return Ok(cap_document_diff(repo_rel, String::new(), false));
        }
        let previous_rel = previous_rel.filter(|name| guard.holds(name));
        let mut args: Vec<&str> = vec!["diff", WHOLE, "--no-color", "HEAD", "--", &repo_rel];
        if let Some(previous) = previous_rel.as_deref() {
            args.push(previous);
        }
        let out = run_git(&repo_root, &args)?;
        let diff = if out.success {
            out.stdout
        } else {
            let mut staged: Vec<&str> = vec!["diff", WHOLE, "--no-color", "--", &repo_rel];
            if let Some(previous) = previous_rel.as_deref() {
                staged.push(previous);
            }
            run_git(&repo_root, &staged)?.stdout
        };
        // A pure rename has no content lines, so the document itself is returned under a
        // header that already says the name changed.
        if previous_rel.is_some()
            && !diff
                .lines()
                .any(|line| line.starts_with('+') || line.starts_with('-'))
        {
            let raw = match text_in_folder(&vault_dir, &repo_root, &repo_rel) {
                Ok(raw) => raw,
                Err(reason) => {
                    return Ok(GitDocumentDiffResult::withheld(repo_rel, false, reason));
                }
            };
            let mut context = format!("diff --git a/{repo_rel} b/{repo_rel}\n@@ -1,1 +1,1 @@\n");
            for line in raw.lines() {
                context.push(' ');
                context.push_str(line);
                context.push('\n');
            }
            return Ok(cap_document_diff(repo_rel, context, false));
        }
        Ok(cap_document_diff(repo_rel, diff, false))
    })
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum GitRestoreResult {
    Done {
        /// `false` when the document already had the text of `source`.
        restored: bool,
        /// Whether the document differs from the last commit after the restore.
        uncommitted: bool,
        path: String,
        /// `HEAD` or the source commit hash.
        source: String,
        /// `None` when clean.
        previous_status: Option<String>,
        /// For `git_put_back`; `None` when nothing was replaced or it could not be held.
        put_back: Option<u32>,
        /// What stood there went to the Trash.
        trashed: bool,
    },
    /// There is no room to hold the text, and nothing changed. Asked again with
    /// [`RestoreOver::Unheld`], it goes there.
    NoRoom { goes: Unheld },
}

/// The identity fields owned by `crates/vault-document/src/schema.rs`: immutable `uid`, linked `slug`,
/// and `merged_uids`.
#[derive(Debug, Default, PartialEq, Eq)]
struct DocumentIdentity {
    uid: Option<String>,
    slug: Option<String>,
    /// The uids `merged_uids` lists as the graph resolves them to this document.
    merged_uids: Vec<String>,
}

/// Read by the vault's own reader, so the guard sees what the vault reads: a key written twice
/// holds its last value, and only text declares a name (a number, a boolean, a list, a map or empty
/// text is none). No frontmatter means no identity, and two such files compare equal.
fn read_identity(raw: &str) -> DocumentIdentity {
    let document = Document::from_text(raw);
    let frontmatter = document.frontmatter();
    let declared = |key: &str| {
        frontmatter
            .text(key)
            .filter(|text| !text.is_empty())
            .map(str::to_string)
    };
    DocumentIdentity {
        uid: declared("uid"),
        slug: declared("slug"),
        merged_uids: ontology_graph::merged_uids(frontmatter),
    }
}

fn identity_difference(current: &DocumentIdentity, source: &DocumentIdentity) -> Option<String> {
    if current.uid != source.uid {
        return Some(format!(
            "uid {} -> {}",
            current.uid.as_deref().unwrap_or("(none)"),
            source.uid.as_deref().unwrap_or("(none)")
        ));
    }
    if current.slug != source.slug {
        return Some(format!(
            "slug {} -> {}",
            current.slug.as_deref().unwrap_or("(none)"),
            source.slug.as_deref().unwrap_or("(none)")
        ));
    }
    let dropped: Vec<&str> = current
        .merged_uids
        .iter()
        .filter(|uid| !source.merged_uids.contains(uid))
        .map(String::as_str)
        .collect();
    if !dropped.is_empty() {
        return Some(format!("merged_uids would drop {}", dropped.join(", ")));
    }
    None
}

/// Repository-relative as the screen holds it: forward slashes, no `..`, empty or
/// dot segments, and inside the vault pathspec. Anything else is refused.
pub(super) fn vault_document_path(relative_path: &str, vault_spec: &str) -> Result<String, String> {
    let trimmed = relative_path.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(coded("restore-path-invalid", ""));
    }
    let mut parts = Vec::new();
    for segment in trimmed.split('/') {
        if segment.is_empty() || segment == "." || segment == ".." {
            return Err(coded("restore-path-invalid", ""));
        }
        parts.push(segment);
    }
    let normalized = parts.join("/");
    if !is_inside(&normalized, vault_spec) {
        return Err(coded("restore-path-invalid", ""));
    }
    Ok(normalized)
}

/// Whether a repository-relative name lies in the folder `vault_spec` names.
pub(super) fn is_inside(path: &str, vault_spec: &str) -> bool {
    vault_spec == "."
        || path
            .strip_prefix(vault_spec)
            .is_some_and(|rest| rest.starts_with('/'))
}

/// Refs, ranges and options never reach git.
pub(super) fn validate_restore_source(source: &str) -> Result<String, String> {
    let trimmed = source.trim();
    if trimmed == "HEAD" {
        return Ok(trimmed.into());
    }
    // A repository of Git's second hash names a commit with 64 digits.
    let hex = (7..=64).contains(&trimmed.len()) && trimmed.chars().all(|c| c.is_ascii_hexdigit());
    if hex {
        Ok(trimmed.to_ascii_lowercase())
    } else {
        Err(coded("restore-source-invalid", ""))
    }
}

/// A commit this computer holds. An id that names a file or a folder is none: `git show` prints
/// such an object whole, whatever path it is asked for.
#[derive(Debug, Clone)]
pub(super) struct NamedCommit {
    pub(super) hash: String,
    /// `None` for a first commit, and for one whose parent a shallow clone left out.
    pub(super) first_parent: Option<String>,
    pub(super) is_merge: bool,
}

impl NamedCommit {
    /// `parents` as `%P` gives them.
    pub(super) fn new(hash: &str, parents: &str) -> Self {
        let mut parents = parents.split_whitespace().map(str::to_string);
        Self {
            hash: hash.to_string(),
            first_parent: parents.next(),
            is_merge: parents.next().is_some(),
        }
    }

    /// `name` is hexadecimal or `HEAD`: the caller checked it.
    pub(super) fn read(repo_root: &Path, name: &str) -> Result<Self, String> {
        let commit = format!("{name}^{{commit}}");
        let args = ["log", "--no-walk", "--format=%H %P", "--end-of-options"];
        let out = run_git(repo_root, &[&args[..], &[&commit, "--"]].concat())?;
        match out.stdout.trim_end().split_once(' ') {
            Some((hash, parents)) if out.success => Ok(Self::new(hash, parents)),
            None if out.success => Ok(Self::new(out.stdout.trim_end(), "")),
            _ => Err(coded("restore-source-missing", "")),
        }
    }
}

/// Whether `commit` holds a plain file at `path`, not a link, a folder or another repository;
/// `None` when it holds nothing there.
pub(super) fn is_file_at(
    repo_root: &Path,
    commit: &str,
    path: &str,
) -> Result<Option<bool>, String> {
    let list = ["ls-tree", "--full-tree", "-z", commit, "--", path];
    let listed = run_git(repo_root, &list)?;
    if !listed.success {
        return Err(coded("git-command-failed", listed.stderr));
    }
    Ok((!listed.stdout.is_empty()).then(|| listed.stdout.starts_with("100")))
}

/// What the page showed of the document when the person confirmed that its content goes: git keeps
/// no copy of an uncommitted line, so one written since is not given up with it.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum RestoreOver {
    /// The uncommitted changes of the file that had this modification time, in milliseconds.
    ReadAt(f64),
    /// As `ReadAt`, once the person was told that there is no room to hold them.
    Unheld { read_at: f64, goes: Unheld },
    /// A deleted file.
    Deleted,
    /// No uncommitted change.
    Unchanged,
}

/// Git's own table of unmerged states: `U` on either side, both added, or both deleted.
fn is_unmerged(row: &PorcelainRow) -> bool {
    row.index == 'U'
        || row.worktree == 'U'
        || matches!((row.index, row.worktree), ('A', 'A') | ('D', 'D'))
}

/// Staged, then changed again: the index holds a text that is neither the committed nor the file's.
pub(super) fn staged_text_differs(row: &PorcelainRow) -> bool {
    let changed = |state: char| !matches!(state, ' ' | '?' | '!');
    changed(row.index) && changed(row.worktree)
}

/// Whether an empty status means `repo_rel` has no change. It does not for an ignored document, or
/// one marked assume-unchanged (a lowercase tag) or skip-worktree (`S`): Git never compared those.
fn status_watches(repo_root: &Path, repo_rel: &str) -> Result<bool, String> {
    let listed = run_git(repo_root, &["ls-files", "-v", "--", repo_rel])?;
    Ok(listed.success && listed.stdout.starts_with('H'))
}

fn refuse_unfinished(repo_root: &Path) -> Result<(), String> {
    match unfinished(repo_root)? {
        // A bisect holds no side to lose: it only checks out commits.
        None | Some(OperationInProgress::Bisect) => Ok(()),
        // The page itself finishes and aborts a merge, and no other of these.
        Some(OperationInProgress::Merge) => Err(coded("restore-during-merge", "")),
        Some(operation) => Err(coded("restore-during-operation", operation.name())),
    }
}

/// After the version of another commit: the index has the last commit's text again, so that putting
/// the replaced text back leaves no third one staged. Whether the document differs from that commit.
fn unstage(repo_root: &Path, repo_rel: &str) -> Result<bool, String> {
    let is_staged = |row: &PorcelainRow| !matches!(row.index, ' ' | '?');
    let row = || -> Result<Option<PorcelainRow>, String> {
        let rows = get_folder_changes(repo_root, repo_rel)?.rows;
        Ok(rows.into_iter().find(|row| row.path == repo_rel))
    };
    let found = row()?;
    if !found.as_ref().is_some_and(is_staged) {
        return Ok(found.is_some());
    }
    let args = ["restore", "--source=HEAD", "--staged", "--", repo_rel];
    let run = run_git_write(repo_root, &args)?;
    if !run.success {
        log::warn!("git: a restored document stays staged: {}", run.stderr);
    }
    Ok(row()?.is_some())
}

/// Restores one document to `source`, uncommitted, and holds what it replaces for Put back. Refuses an untracked path
/// (restoring would delete it), a missing source, a changed `uid`/`slug`/`merged_uids`,
/// an unreadable file, since `git restore` is identity-blind, a file that is no longer
/// what `over` says, a file whose changes Git was told not to look at, a file whose staged text is
/// not its own, and any document while Git is
/// stopped in a merge, rebase, cherry-pick or revert or this one is in conflict, whose incoming
/// side a restore would drop, and one a filter only the repository's own config names would have to
/// write. Confirm-button only.
#[tauri::command(async)]
pub fn git_restore_file(
    vault_path: String,
    relative_path: String,
    source: String,
    over: RestoreOver,
) -> Result<GitRestoreResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        let repo_rel = vault_document_path(&relative_path, &vault_spec)?;
        let src = validate_restore_source(&source)?;
        let only_act = OnlyAct::wait(&repo_root);
        take_up_unfinished(&repo_root, &only_act);
        refuse_unfinished(&repo_root)?;
        // First, because the checks below would read the stored form as another document.
        let name = std::slice::from_ref(&repo_rel);
        refuse_filtered(&filtered_files(
            &repo_root,
            &[],
            hardened_git::Filtered::Written(name),
        )?)?;
        let file = repo_root.join(&repo_rel);
        let read_at = file_time(&file);
        let seen = Left::read(&repo_root, &repo_rel);

        let FolderChanges {
            rows, uncompared, ..
        } = get_folder_changes(&repo_root, &repo_rel)?;
        // No row, yet it may hold an edit no commit has.
        refuse_filtered(&uncompared)?;
        let row = rows.iter().find(|r| r.path == repo_rel);
        // A squash merge, `cherry-pick -n` or stash pop stops on a conflict without a marker file.
        if row.is_some_and(is_unmerged) {
            return Err(coded("restore-during-operation", "conflict"));
        }
        if row.is_none() && read_at.is_some() && !status_watches(&repo_root, &repo_rel)? {
            return Err(coded("restore-hidden-change", ""));
        }
        let previous_status = row.map(|r| classify_change(r).to_string());
        if src == "HEAD"
            && let Some(r) = row
            && ((r.index == '?' && r.worktree == '?') || r.index == 'A')
        {
            return Err(coded("restore-untracked", ""));
        }
        // The restore replaces the index and the file; the page shows only the file's text.
        if row.is_some_and(staged_text_differs) {
            return Err(coded("restore-staged-differs", ""));
        }

        // Git restores everything below a folder's name, past the checks made for one document.
        let is_file =
            is_file_at(&repo_root, &src, &repo_rel).is_ok_and(|found| found == Some(true));
        let show = run_git(&repo_root, &["show", &format!("{src}:{repo_rel}")])?;
        if !is_file || !show.success {
            return Err(coded("restore-source-missing", ""));
        }
        match fs::read_to_string(&file) {
            Ok(current) => {
                if let Some(difference) =
                    identity_difference(&read_identity(&current), &read_identity(&show.stdout))
                {
                    return Err(coded("restore-identity-mismatch", difference));
                }
            }
            // A deleted document has no identity to disagree with.
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {}
            // Any other read failure means the identity guard did not run, so the write stops.
            Err(err) => return Err(coded("restore-identity-check-failed", err)),
        }

        let as_shown = match over {
            RestoreOver::ReadAt(shown) | RestoreOver::Unheld { read_at: shown, .. } => {
                read_at == Some(shown)
            }
            RestoreOver::Deleted => read_at.is_none(),
            RestoreOver::Unchanged => row.is_none(),
        };
        if !as_shown || file_time(&file) != read_at {
            return Err(coded("restore-changed-since", ""));
        }

        let guard = GuardedChange::uncommitted(&repo_root, &vault_dir, &vault_spec);
        let replacing = Replacing {
            repo_root: &repo_root,
            path: &repo_rel,
            source: &src,
            seen,
            over,
            is_withheld: is_secret_name(&repo_rel)
                || guard.map_or(true, |guard| guard.would_print(&repo_rel)),
        };
        let (put_back, trashed, restored) = match replacing.run(&*system_trash())? {
            Replaced::Done {
                put_back,
                is_trashed,
                is_another,
            } => (put_back, is_trashed, is_another),
            Replaced::NoRoom(goes) => return Ok(GitRestoreResult::NoRoom { goes }),
        };
        // The document is written by now, so what cannot be read or unstaged is no failure of the restore.
        let uncommitted = unstage(&repo_root, &repo_rel).unwrap_or(true);
        Ok(GitRestoreResult::Done {
            restored,
            uncommitted,
            path: repo_rel,
            source: src,
            previous_status,
            put_back,
            trashed,
        })
    })
}
