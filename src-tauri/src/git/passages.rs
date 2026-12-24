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
use super::document::withheld::{FileOnDisk, GuardedChange, is_secret_name, read_without_links};
use super::document::{NamedCommit, is_inside, staged_text_differs, validate_restore_source};
use super::repo::{read_head, require_repo_root, vault_pathspec};
use super::runner::run_git;
use crate::coded_error::coded;
use crate::vault::scope::validate_vault_dir;

mod blocks;
pub(super) mod document_change;
mod renames;
mod sequence;
pub(super) mod versions;
pub(super) mod words;

use document_change::{DocumentChange, Passage, document_change};
use renames::renamed_pairs;
use versions::{MAX_DOCUMENT_BYTES, MAX_READ_BYTES, Text, Wanted, is_document, texts_at};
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
    pub(super) commit: NamedCommit,
    /// Of the folder alone, a renamed file as two.
    entries: Vec<(char, String)>,
    guard: GuardedChange,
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
        let commit = NamedCommit::new(hash, parents);
        Ok(Self {
            guard: GuardedChange::of_commit(repo_root, vault_spec, &commit)?,
            commit,
            entries: entries
                .iter()
                .filter(|(_, path)| is_inside(path, vault_spec))
                .filter_map(|&(code, path)| Some((code.chars().next()?, path.to_string())))
                .collect(),
        })
    }

    /// At most `limit` files, a renamed document as one, and how many there are in all. Past the
    /// limit all are read when some could be one document's two names.
    fn versions(&self, repo_root: &Path, limit: usize) -> Result<(Vec<Versions>, usize), String> {
        let has = |wanted: char| self.entries.iter().any(|(status, _)| *status == wanted);
        let read = if has('A') && has('D') {
            self.entries.len()
        } else {
            limit.min(self.entries.len())
        };
        let entries = self.entries.iter().take(read);
        let versions = self.versions_of(repo_root, entries.collect())?;
        Ok(within_limit(versions, self.entries.len() - read, limit))
    }

    /// The change of one document; `None` when the commit did not touch it. No other text is read
    /// but, for one the commit added, those it could have been renamed from.
    pub(super) fn version_of(
        &self,
        repo_root: &Path,
        path: &str,
    ) -> Result<Option<Versions>, String> {
        let Some(asked) = self.entries.iter().find(|(_, name)| name == path) else {
            return Ok(None);
        };
        let mut entries = vec![asked];
        if asked.0 == 'A' {
            let old = self.guard.renamed_from(path);
            let gone = self.entries.iter().filter(|(status, _)| *status == 'D');
            entries.extend(gone);
            // Git's own answer first, so it is read however much a read may hold.
            entries.sort_by_key(|(_, name)| name != path && Some(name.as_str()) != old);
        }
        let versions = self.versions_of(repo_root, entries)?;
        Ok(versions.into_iter().find(|version| version.path == path))
    }

    fn versions_of(
        &self,
        repo_root: &Path,
        entries: Vec<&(char, String)>,
    ) -> Result<Vec<Versions>, String> {
        let commit = CommitEntries {
            hash: &self.commit.hash,
            first_parent: self.commit.first_parent.as_deref(),
            entries: entries
                .into_iter()
                .map(|(status, path)| (*status, path.as_str()))
                .collect(),
            withheld: self.guard.withheld(),
        };
        let read = commit_versions(repo_root, &[commit])?;
        Ok(read.into_iter().next().unwrap_or_default())
    }

    /// Whether the commit names a parent this computer does not hold: `%P` leaves out a parent a
    /// shallow clone cut, and the commit then reads as the first one.
    pub(super) fn is_parent_missing(&self, repo_root: &Path) -> Result<bool, String> {
        if self.commit.first_parent.is_some() {
            return Ok(false);
        }
        let out = run_git(repo_root, &["cat-file", "commit", &self.commit.hash])?;
        Ok(!out.success
            || out
                .stdout
                .lines()
                .take_while(|line| !line.is_empty())
                .any(|line| line.starts_with("parent ")))
    }
}

/// The first `limit` of the `versions` read, and how many there are with the `unread` ones.
fn within_limit(
    mut versions: Vec<Versions>,
    unread: usize,
    limit: usize,
) -> (Vec<Versions>, usize) {
    let count = versions.len() + unread;
    versions.truncate(limit);
    (versions, count)
}

/// A commit's files as [`log_records`] lists them, status and path.
pub(super) struct CommitEntries<'a> {
    pub(super) hash: &'a str,
    pub(super) first_parent: Option<&'a str>,
    pub(super) entries: Vec<(char, &'a str)>,
    /// Names whose text this commit's change withholds.
    pub(super) withheld: &'a BTreeSet<String>,
}

/// The files of each commit with both texts, all read in one batch, the withheld ones unread.
pub(super) fn commit_versions(
    repo_root: &Path,
    commits: &[CommitEntries<'_>],
) -> Result<Vec<Vec<Versions>>, String> {
    let mut wanted = Vec::new();
    for commit in commits {
        for &(status, path) in &commit.entries {
            let at = |commit_id| Wanted {
                commit: commit_id,
                path,
                is_withheld: commit.withheld.contains(path),
            };
            if let Some(parent) = commit.first_parent.filter(|_| status != 'A') {
                wanted.push(at(parent));
            }
            if status != 'D' {
                wanted.push(at(commit.hash));
            }
        }
    }
    let mut texts = texts_at(repo_root, &wanted)?.into_iter();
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
/// that leaves a document out would be read as a small change. A withheld file that is no document
/// has no words to leave out.
pub(super) fn words_of(versions: &[Versions]) -> Option<WordCounts> {
    let mut words = WordCounts::default();
    for version in versions {
        match version.compared() {
            Ok((old, new)) => words.add(document_change(old, new).words),
            Err(_) if !is_document(&version.path) => {}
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
    let (kind, slug, title) = named
        .filter(|_| content != Content::SecretName)
        .and_then(Text::as_read)
        .map_or_default(declared_names);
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

pub(super) type DeclaredNames = (Option<String>, Option<String>, Option<String>);

/// `kind`, `slug` and title as `text` gives them.
pub(super) fn declared_names(text: &str) -> DeclaredNames {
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
        let (versions, files) = changes.versions(&repo_root, MAX_DOCUMENTS)?;
        let outside = changes.guard.files.iter();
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
    // As in a commit: one document moved without Git's word is a deleted row and an untracked one.
    let is_new = |row: &PorcelainRow| matches!(row.index, '?' | 'A');
    let is_gone = |row: &PorcelainRow| row.index == 'D' || row.worktree == 'D';
    let found = files.len();
    if !(rows.iter().any(is_new) && rows.iter().any(is_gone)) {
        files.truncate(MAX_DOCUMENTS);
    }
    let unread = found - files.len();

    let head = read_head(repo_root)?;
    let guard = if rows.is_empty() {
        GuardedChange::default()
    } else {
        GuardedChange::uncommitted(repo_root, vault_dir, vault_spec)?
    };
    let withheld = guard.withheld();
    let wanted: Vec<Wanted<'_>> = files
        .iter()
        .filter_map(|file| {
            let path = file.committed_as?;
            Some(Wanted {
                commit: head.as_deref()?,
                path,
                is_withheld: withheld.contains(path),
            })
        })
        .collect();
    let mut committed = texts_at(repo_root, &wanted)?.into_iter();
    let mut bytes_read = 0;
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
                } else if bytes_read > MAX_READ_BYTES {
                    Some(Text::TooLarge)
                } else {
                    let text = text_on_disk(&on_disk, file.path, vault_dir);
                    let read = text.as_ref().and_then(Text::as_read);
                    bytes_read += read.map_or(0, |text| text.len() as u64);
                    text
                },
                staged_apart: file.staged_apart,
            }
        })
        .collect();
    Ok(within_limit(
        joined_renames(versions),
        unread,
        MAX_DOCUMENTS,
    ))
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
