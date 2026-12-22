//! Documents as changed words inside their sentences: one commit against its first parent, or the
//! uncommitted folder against `HEAD`.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::Path;

use serde::Serialize;
use vault_document::{Document, first_heading};

use super::changes::{PorcelainRow, file_time, get_porcelain_status, path_based_slug};
use super::commits::{LOG_WITH_FILES, log_records};
use super::document::withheld::{
    DiffedFile, FileOnDisk, diffed_files, is_secret_name, read_without_links, withheld_in,
    withheld_names,
};
use super::document::{is_inside, staged_text_differs, validate_restore_source};
use super::repo::{get_head_hash, require_repo_root, vault_pathspec};
use super::runner::{run_git, validate_vault_dir};
use crate::coded_error::coded;

mod blocks;
pub(super) mod document_change;
mod renames;
mod sequence;
pub(super) mod versions;
pub(super) mod words;

use document_change::{DocumentChange, Passage, document_change};
use renames::renamed_pairs;
use versions::{MAX_DOCUMENT_BYTES, Text, is_document, texts_at};
use words::WordCounts;

#[cfg(test)]
mod tests;

/// Files listed for one read; the largest commit measured here changed 49 documents.
const MAX_DOCUMENTS: usize = 300;
/// Changed places sent for one document.
const MAX_PASSAGES: usize = 200;
/// Text sent for one passage; the longest paragraph of this repository's folder is 5 KB.
const MAX_PASSAGE_BYTES: usize = 32 * 1024;
/// Text sent for one read, over all its documents, as much as `git_commit_diff` sends.
const MAX_ANSWER_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum DocumentStatus {
    Added,
    Modified,
    Deleted,
    Renamed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Content {
    Compared,
    /// Its name, before or after, says it holds a secret; it was not read.
    SecretName,
    NotDocument,
    TooLarge,
    Unreadable,
}

/// A document's change as sent, within the limits.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SentChange {
    /// Changed places in all; more than `passages` holds when a limit cut them.
    places: usize,
    passages: Vec<Passage>,
    /// Over every place, sent or not.
    words: WordCounts,
    unseen_change: bool,
}

impl SentChange {
    fn within(room: &mut AnswerRoom, change: DocumentChange) -> Self {
        Self {
            places: change.passages.len(),
            passages: room.take(change.passages),
            words: change.words,
            unseen_change: change.unseen,
        }
    }

    pub(super) fn alone(change: DocumentChange) -> Self {
        Self::within(&mut AnswerRoom(MAX_ANSWER_BYTES), change)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangedDocument {
    path: String,
    status: DocumentStatus,
    renamed_from: Option<String>,
    /// From the document as it is after the change, or before it for a deleted one.
    kind: Option<String>,
    slug: String,
    title: Option<String>,
    content: Content,
    #[serde(flatten)]
    change: SentChange,
    /// The file's time when its text was read, which a restore gives back (`RestoreOver`).
    read_at: Option<f64>,
    /// The index holds a third text, which neither side of these passages is.
    staged_apart: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPassages {
    documents: Vec<ChangedDocument>,
    /// Changed files in all; more than `documents` holds when the limit cut them.
    document_count: usize,
    /// Files the commit changed outside the folder, a moved one once; they are never named.
    /// `None` for the uncommitted folder and with `parent_not_fetched`.
    outside_files: Option<usize>,
    /// The commit has a parent this computer never fetched, so nothing was compared.
    parent_not_fetched: bool,
}

/// One changed file with its two texts; `None` where it is not there.
#[derive(Default)]
pub(super) struct Versions {
    pub(super) path: String,
    pub(super) renamed_from: Option<String>,
    pub(super) old: Option<Text>,
    pub(super) new: Option<Text>,
    read_at: Option<f64>,
    staged_apart: bool,
}

/// One commit and the files it changed in the folder, against its first parent.
pub(super) struct CommitChanges {
    pub(super) hash: String,
    pub(super) first_parent: Option<String>,
    /// Of the folder alone, a renamed file as two.
    entries: Vec<(char, String)>,
    /// Of the whole repository, a renamed file as one.
    files: Vec<DiffedFile>,
}

impl CommitChanges {
    pub(super) fn read(repo_root: &Path, vault_spec: &str, commit: &str) -> Result<Self, String> {
        let commit = validate_restore_source(commit)?;
        let mut args = LOG_WITH_FILES.to_vec();
        args.extend([
            "--no-walk",
            // As `git_commit_diff`: a clean merge's combined diff is empty.
            "--diff-merges=first-parent",
            "--format=%x00%H%x00%P",
            "--end-of-options",
            &commit,
        ]);
        let out = run_git(repo_root, &args)?;
        let records = log_records(&out.stdout, 2);
        let record = records.first().filter(|_| out.success);
        let Some(&[hash, parents]) = record.map(|record| record.fields.as_slice()) else {
            return Err(coded("git-command-failed", out.stderr));
        };
        let entries = record.map_or(&[][..], |record| &record.entries);
        Ok(Self {
            hash: hash.to_string(),
            first_parent: parents
                .split(' ')
                .next()
                .filter(|parent| !parent.is_empty())
                .map(str::to_string),
            entries: entries
                .iter()
                .filter(|(_, path)| is_inside(path, vault_spec))
                .filter_map(|&(code, path)| Some((code.chars().next()?, path.to_string())))
                .collect(),
            files: files_of_commit(repo_root, hash)?,
        })
    }

    /// At most `limit` files, a renamed document as one.
    pub(super) fn versions(
        &self,
        repo_root: &Path,
        vault_spec: &str,
        limit: usize,
    ) -> Result<Vec<Versions>, String> {
        let entries: Vec<(char, &str)> = self
            .entries
            .iter()
            .take(limit)
            .map(|(status, path)| (*status, path.as_str()))
            .collect();
        let withheld = withheld_in(&self.files, vault_spec);
        let commit = CommitEntries {
            hash: &self.hash,
            first_parent: self.first_parent.as_deref(),
            entries,
        };
        Ok(commit_versions(repo_root, &[commit], &withheld)?
            .into_iter()
            .next()
            .unwrap_or_default())
    }

    /// Whether the commit names a parent this computer does not hold: `%P` leaves out a parent a
    /// shallow clone cut, and the commit then reads as the first one.
    pub(super) fn is_parent_missing(&self, repo_root: &Path) -> Result<bool, String> {
        if self.first_parent.is_some() {
            return Ok(false);
        }
        let out = run_git(repo_root, &["cat-file", "commit", &self.hash])?;
        Ok(!out.success
            || out
                .stdout
                .lines()
                .take_while(|line| !line.is_empty())
                .any(|line| line.starts_with("parent ")))
    }
}

/// Every file `commit` changed against its first parent.
pub(super) fn files_of_commit(repo_root: &Path, commit: &str) -> Result<Vec<DiffedFile>, String> {
    let shown = ["show", "--format=", "--diff-merges=first-parent", commit];
    diffed_files(repo_root, &shown)
}

/// A commit's files as [`log_records`] lists them, status and path.
pub(super) struct CommitEntries<'a> {
    pub(super) hash: &'a str,
    pub(super) first_parent: Option<&'a str>,
    pub(super) entries: Vec<(char, &'a str)>,
}

/// The files of each commit with both texts, all read in one batch, those of `withheld` and of
/// a secret name unread.
pub(super) fn commit_versions(
    repo_root: &Path,
    commits: &[CommitEntries<'_>],
    withheld: &BTreeSet<String>,
) -> Result<Vec<Vec<Versions>>, String> {
    let mut wanted = Vec::new();
    for commit in commits {
        for &(status, path) in &commit.entries {
            if let Some(parent) = commit.first_parent.filter(|_| status != 'A') {
                wanted.push((parent, path));
            }
            if status != 'D' {
                wanted.push((commit.hash, path));
            }
        }
    }
    let mut texts = texts_at(repo_root, &wanted, withheld)?.into_iter();
    Ok(commits
        .iter()
        .map(|commit| {
            let mut versions = Vec::with_capacity(commit.entries.len());
            for &(status, path) in &commit.entries {
                let has_old = commit.first_parent.is_some() && status != 'A';
                versions.push(Versions {
                    path: path.to_string(),
                    old: has_old.then(|| texts.next()).flatten(),
                    new: (status != 'D').then(|| texts.next()).flatten(),
                    ..Versions::default()
                });
            }
            joined_renames(versions)
        })
        .collect())
}

/// A document that went and the one it became, as one under its new name.
fn joined_renames(mut versions: Vec<Versions>) -> Vec<Versions> {
    let mut gone = Vec::new();
    let mut new = Vec::new();
    for (at, version) in versions.iter().enumerate() {
        match (&version.old, &version.new) {
            (Some(Text::Read(text)), None) => gone.push((at, text.as_str())),
            (None, Some(Text::Read(text))) => new.push((at, text.as_str())),
            _ => {}
        }
    }
    let pairs = renamed_pairs(&gone, &new);
    for &(gone_at, new_at) in &pairs {
        let Some(gone) = versions.get_mut(gone_at).map(std::mem::take) else {
            continue;
        };
        if let Some(renamed) = versions.get_mut(new_at) {
            renamed.old = gone.old;
            renamed.renamed_from = Some(gone.path);
        }
    }
    versions.retain(|version| !version.path.is_empty());
    versions
}

/// The words of one commit's documents, or `None` when one of them could not be compared: a bar
/// that leaves a document out would be read as a small change.
pub(super) fn words_of(versions: &[Versions]) -> Option<WordCounts> {
    let mut words = WordCounts::default();
    for version in versions {
        match version.compared() {
            Ok((old, new)) => words.add(document_change(old, new).words),
            Err(Content::NotDocument) => {}
            Err(_) => return None,
        }
    }
    Some(words)
}

impl Versions {
    /// Both texts, or why they are not compared.
    fn compared(&self) -> Result<(Option<&str>, Option<&str>), Content> {
        let mut refused = None;
        for side in [&self.old, &self.new] {
            match side {
                None | Some(Text::Read(_)) => {}
                Some(Text::SecretName) => return Err(Content::SecretName),
                Some(Text::NotDocument) => refused = Some(Content::NotDocument),
                Some(Text::TooLarge) => refused = Some(Content::TooLarge),
                Some(Text::Unreadable) => refused = refused.or(Some(Content::Unreadable)),
            }
        }
        match refused {
            Some(refused) => Err(refused),
            None => Ok((
                self.old.as_ref().and_then(Text::as_read),
                self.new.as_ref().and_then(Text::as_read),
            )),
        }
    }

    fn status(&self) -> DocumentStatus {
        match (&self.old, &self.new) {
            _ if self.renamed_from.is_some() && self.new.is_some() => DocumentStatus::Renamed,
            (_, None) => DocumentStatus::Deleted,
            (None, _) => DocumentStatus::Added,
            _ => DocumentStatus::Modified,
        }
    }
}

/// How much more text one read may send.
struct AnswerRoom(usize);

impl AnswerRoom {
    /// The passages that fit, in order. One past [`MAX_PASSAGE_BYTES`] is cut and says so.
    fn take(&mut self, passages: Vec<Passage>) -> Vec<Passage> {
        let mut taken = Vec::new();
        for mut passage in passages.into_iter().take(MAX_PASSAGES) {
            passage.cut_to(MAX_PASSAGE_BYTES);
            let Some(left) = self.0.checked_sub(passage.text_bytes()) else {
                self.0 = 0;
                break;
            };
            self.0 = left;
            taken.push(passage);
        }
        taken
    }
}

fn changed_document(
    version: Versions,
    repo_root: &Path,
    vault_dir: &Path,
    room: &mut AnswerRoom,
) -> ChangedDocument {
    let status = version.status();
    let (content, change) = match version.compared() {
        Ok((old, new)) => (Content::Compared, document_change(old, new)),
        Err(refused) => (refused, DocumentChange::default()),
    };
    let named = version.new.as_ref().or(version.old.as_ref());
    let (kind, slug, title) = named.and_then(Text::as_read).map_or_default(declared_names);
    ChangedDocument {
        slug: slug.unwrap_or_else(|| path_based_slug(vault_dir, &repo_root.join(&version.path))),
        path: version.path,
        status,
        renamed_from: version.renamed_from,
        kind,
        title,
        content,
        change: SentChange::within(room, change),
        read_at: version.read_at,
        staged_apart: version.staged_apart,
    }
}

type DeclaredNames = (Option<String>, Option<String>, Option<String>);

/// `kind`, `slug` and title as `text` gives them.
fn declared_names(text: &str) -> DeclaredNames {
    let document = Document::from_text(text);
    let declared = |key: &str| {
        document
            .frontmatter()
            .text(key)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };
    let title = declared("title").or_else(|| first_heading(&document.body()).map(str::to_string));
    (declared("kind"), declared("slug"), title)
}

fn answer(
    versions: Vec<Versions>,
    document_count: usize,
    repo_root: &Path,
    vault_dir: &Path,
) -> GitPassages {
    let mut room = AnswerRoom(MAX_ANSWER_BYTES);
    GitPassages {
        documents: versions
            .into_iter()
            .map(|version| changed_document(version, repo_root, vault_dir, &mut room))
            .collect(),
        document_count,
        outside_files: None,
        parent_not_fetched: false,
    }
}

/// What `commit` changed in the folder against its first parent, or, without one, what no commit
/// holds yet, untracked documents included.
#[tauri::command(async)]
pub fn git_passages(vault_path: String, commit: Option<String>) -> Result<GitPassages, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        let Some(commit) = commit else {
            let (versions, files) = uncommitted_versions(&repo_root, &vault_dir, &vault_spec)?;
            return Ok(answer(versions, files, &repo_root, &vault_dir));
        };
        let changes = CommitChanges::read(&repo_root, &vault_spec, &commit)?;
        if changes.is_parent_missing(&repo_root)? {
            return Ok(GitPassages {
                documents: Vec::new(),
                document_count: changes.entries.len(),
                outside_files: None,
                parent_not_fetched: true,
            });
        }
        let versions = changes.versions(&repo_root, &vault_spec, MAX_DOCUMENTS)?;
        let past_the_limit = changes.entries.len().saturating_sub(MAX_DOCUMENTS);
        let files = versions.len() + past_the_limit;
        let outside = changes.files.iter();
        let outside = outside.filter(|file| file.is_outside(&vault_spec)).count();
        Ok(GitPassages {
            outside_files: Some(outside),
            ..answer(versions, files, &repo_root, &vault_dir)
        })
    })
}

/// The uncommitted files, at most [`MAX_DOCUMENTS`], and how many there are in all.
fn uncommitted_versions(
    repo_root: &Path,
    vault_dir: &Path,
    vault_spec: &str,
) -> Result<(Vec<Versions>, usize), String> {
    let rows = get_porcelain_status(repo_root, vault_spec)?;
    let mut files: Vec<UncommittedFile<'_>> = Vec::new();
    let mut seen: HashMap<&str, usize> = HashMap::new();
    for row in &rows {
        // `git rm --cached` leaves two rows for one file, deleted and untracked.
        let known = seen.get(row.path.as_str()).copied();
        if let Some(file) = known.and_then(|at: usize| files.get_mut(at)) {
            file.committed_as = file.committed_as.or_else(|| committed_name(row));
            continue;
        }
        seen.insert(&row.path, files.len());
        files.push(UncommittedFile {
            path: &row.path,
            committed_as: committed_name(row),
            staged_apart: staged_text_differs(row),
        });
    }
    let past_the_limit = files.len().saturating_sub(MAX_DOCUMENTS);
    files.truncate(MAX_DOCUMENTS);

    let head = get_head_hash(repo_root);
    let wanted: Vec<(&str, &str)> = files
        .iter()
        .filter_map(|file| Some((head.as_deref()?, file.committed_as?)))
        .collect();
    let withheld = withheld_uncommitted(repo_root, vault_spec, &rows, head.is_some())?;
    let mut committed = texts_at(repo_root, &wanted, &withheld)?.into_iter();
    let versions = files
        .into_iter()
        .map(|file| {
            let on_disk = repo_root.join(file.path);
            let old = head
                .as_ref()
                .and(file.committed_as)
                .and_then(|_| committed.next());
            Versions {
                path: file.path.to_string(),
                renamed_from: file
                    .committed_as
                    .filter(|name| *name != file.path)
                    .map(str::to_string),
                old,
                // Before the text, so a restore refuses a text written after it (`RestoreOver`).
                read_at: file_time(&on_disk),
                new: if withheld.contains(file.path) {
                    Some(Text::SecretName)
                } else {
                    text_on_disk(&on_disk, file.path, vault_dir)
                },
                staged_apart: file.staged_apart,
            }
        })
        .collect();
    let versions = joined_renames(versions);
    let count = versions.len() + past_the_limit;
    Ok((versions, count))
}

/// The names of the uncommitted folder that a secret file was renamed from or to. Git reads a rename
/// only where a new name is staged, so without one there is nothing to ask.
pub(super) fn withheld_uncommitted(
    repo_root: &Path,
    vault_spec: &str,
    rows: &[PorcelainRow],
    has_head: bool,
) -> Result<BTreeSet<String>, String> {
    let is_new = |state: char| matches!(state, 'A' | 'R' | 'C');
    if !has_head
        || !rows
            .iter()
            .any(|row| is_new(row.index) || is_new(row.worktree))
    {
        return Ok(BTreeSet::new());
    }
    withheld_names(repo_root, &["diff", "HEAD"], vault_spec)
}

struct UncommittedFile<'a> {
    path: &'a str,
    /// Its name in `HEAD`; `None` when `HEAD` does not hold it.
    committed_as: Option<&'a str>,
    staged_apart: bool,
}

fn committed_name(row: &PorcelainRow) -> Option<&str> {
    match (row.index, row.worktree) {
        ('?' | 'A' | 'C', _) | (_, 'C') => None,
        _ => Some(row.renamed_from.as_deref().unwrap_or(&row.path)),
    }
}

/// The file as it is now, never through a link; `None` when it is not there.
pub(super) fn text_on_disk(file: &Path, path: &str, vault_dir: &Path) -> Option<Text> {
    if is_secret_name(path) {
        return fs::symlink_metadata(file)
            .is_ok()
            .then_some(Text::SecretName);
    }
    if !is_document(path) {
        return fs::symlink_metadata(file)
            .is_ok()
            .then_some(Text::NotDocument);
    }
    Some(
        match read_without_links(vault_dir, file, MAX_DOCUMENT_BYTES) {
            FileOnDisk::Missing => return None,
            FileOnDisk::NotAFile => Text::NotDocument,
            FileOnDisk::TooLarge => Text::TooLarge,
            FileOnDisk::Unreadable => Text::Unreadable,
            FileOnDisk::Read(bytes) => Text::from_bytes(bytes),
        },
    )
}
