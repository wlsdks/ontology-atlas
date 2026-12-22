//! What no Git read sends: the text of a file whose name says it holds a secret, before or after a
//! rename in the same change, and whatever a link leads to. Such a file is named, never read.

use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use hardened_git::{BlobAt, CommitId, RepoPath};
use serde::Serialize;

use super::super::changes::get_porcelain_status;
use super::super::repo::get_head_hash;
use super::super::runner::{hardened_repository, run_git};
use super::{NamedCommit, is_inside};
use crate::code_reader::refusal::path_refusal;
use crate::coded_error::coded;

mod raw_diff;
#[cfg(test)]
mod tests;

pub(in super::super) use raw_diff::DiffedFile;
use raw_diff::read_changes;

/// Files named in one run, so a command line stays under Windows's 32,767 characters.
const FILES_PER_RUN: usize = 128;
/// Commits named in one run, for the same reason.
const COMMITS_PER_RUN: usize = 400;
/// Merges read at one time.
const READERS: usize = 8;
/// The most of one secret file that is compared with a changed one; no key file comes near it.
const MAX_SECRET_BYTES: u64 = 1024 * 1024;

/// Dotfiles shown by name: settings of Git, an editor or a tool that hold no login. The code
/// reader refuses every dotfile it does not know.
const SHOWN_DOTFILES: [&str; 11] = [
    ".dockerignore",
    ".editorconfig",
    ".gitattributes",
    ".gitignore",
    ".gitkeep",
    ".node-version",
    ".nvmrc",
    ".ontology-atlasignore",
    ".prettierignore",
    ".python-version",
    ".tool-versions",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) enum Withheld {
    SecretName,
    /// A link, a folder or a device where a file was expected.
    NotAFile,
}

pub(in super::super) fn is_secret_name(path: &str) -> bool {
    if path_refusal(path).is_none() {
        return false;
    }
    let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
    let is_shown = SHOWN_DOTFILES.contains(&name)
        && (folder.is_empty() || path_refusal(&format!("{folder}/file")).is_none());
    !is_shown
}

/// One change, a commit's or the uncommitted one, and the names whose text it withholds: a secret
/// one, and one that this same change gave a secret file's text. A later change shows that text as
/// any other, because the file is then an ordinary one under an ordinary name.
#[derive(Debug, Default)]
pub(in super::super) struct GuardedChange {
    /// Of the whole repository, a renamed file once: a diff of the folder alone reads a file moved
    /// in from outside as new, and would not see the name it came from.
    pub(in super::super) files: Vec<DiffedFile>,
    withheld: BTreeSet<String>,
}

impl GuardedChange {
    fn of(files: Vec<DiffedFile>) -> Self {
        let withheld = withheld_names(&files);
        Self { files, withheld }
    }

    /// Repository-relative, outside the folder too.
    pub(in super::super) fn withheld(&self) -> &BTreeSet<String> {
        &self.withheld
    }

    pub(in super::super) fn withheld_in(&self, vault_spec: &str) -> BTreeSet<String> {
        self.withheld
            .iter()
            .filter(|name| is_inside(name, vault_spec))
            .cloned()
            .collect()
    }

    /// Whether Git, asked for `path`, would print a withheld file: a pathspec matches everything
    /// below its name, so a file that became a folder matches what the folder holds.
    pub(in super::super) fn would_print(&self, path: &str) -> bool {
        self.withheld.iter().any(|name| {
            name.strip_prefix(path)
                .is_some_and(|below| below.is_empty() || below.starts_with('/'))
        })
    }

    /// The name `path` had before this change, as Git pairs them.
    pub(in super::super) fn renamed_from(&self, path: &str) -> Option<&str> {
        self.files.iter().find_map(|file| file.old_name_of(path))
    }

    pub(in super::super) fn of_commit(
        repo_root: &Path,
        commit: &NamedCommit,
    ) -> Result<Self, String> {
        let read = Self::of_commits(repo_root, std::slice::from_ref(commit))?;
        Ok(read.into_iter().next().unwrap_or_default())
    }

    /// Each commit against its first parent, in the order given.
    pub(in super::super) fn of_commits(
        repo_root: &Path,
        commits: &[NamedCommit],
    ) -> Result<Vec<Self>, String> {
        let mut read = Vec::with_capacity(commits.len());
        for commits in commits.chunks(COMMITS_PER_RUN) {
            let hashes: Vec<&str> = commits.iter().map(|commit| commit.hash.as_str()).collect();
            let shown = [&LOG_OF_FILES[..], &["--no-walk=unsorted"]].concat();
            let changes = read_changes(repo_root, &shown, &hashes)?;
            if changes.len() != commits.len() {
                return Err(coded("git-command-failed", "a commit is missing"));
            }
            read.extend(changes.into_iter().map(|change| Self::of(change.files)));
        }
        let merges: Vec<(usize, String)> = commits
            .iter()
            .enumerate()
            .filter(|(_, commit)| commit.is_merge)
            .filter_map(|(at, commit)| {
                let first_parent = commit.first_parent.as_ref()?;
                Some((at, format!("{first_parent}..{}", commit.hash)))
            })
            .collect();
        for (at, moved) in moved_before(repo_root, &merges)? {
            if let Some(merge) = read.get_mut(at) {
                merge.withheld.extend(moved);
            }
        }
        Ok(read)
    }

    /// What no commit holds yet. A file is withheld too when Git's index renamed it from a secret
    /// name, whatever was written since, and when a secret file is gone and it holds its bytes.
    pub(in super::super) fn uncommitted(
        repo_root: &Path,
        vault_dir: &Path,
        vault_spec: &str,
    ) -> Result<Self, String> {
        let read = |options: &[&str], ends: &[&str]| -> Result<Vec<DiffedFile>, String> {
            let change = read_changes(repo_root, options, ends)?.into_iter().next();
            Ok(change.unwrap_or_default().files)
        };
        let Some(head) = get_head_hash(repo_root) else {
            return Ok(Self::of(read(&["diff"], &[])?));
        };
        let mut change = Self::of(read(&["diff"], &["HEAD"])?);
        let gone: Vec<&str> = change
            .files
            .iter()
            .filter_map(DiffedFile::secret_name_left)
            .collect();
        if gone.is_empty() {
            return Ok(change);
        }
        let mut moved = withheld_names(&read(&["diff", "--cached"], &["HEAD"])?);
        moved.extend(moved_on_disk(
            repo_root, vault_dir, vault_spec, &head, &gone,
        )?);
        change.withheld.extend(moved);
        Ok(change)
    }

    /// The change of the folder as `args` print it, without the withheld files. A diff Git refuses
    /// is empty.
    pub(in super::super) fn patch(
        &self,
        repo_root: &Path,
        args: &[&str],
        vault_spec: &str,
    ) -> Result<String, String> {
        let patch = |paths: &[&str]| -> Result<String, String> {
            let mut run = args.to_vec();
            run.extend(["--patch", "-M", "--"]);
            run.extend(paths);
            let out = run_git(repo_root, &run)?;
            Ok(if out.success {
                out.stdout
            } else {
                String::new()
            })
        };
        if self.withheld.is_empty() {
            return patch(&[vault_spec]);
        }
        let shown: Vec<&DiffedFile> = self
            .files
            .iter()
            .filter(|file| !file.names.iter().any(|name| self.would_print(name)))
            .collect();
        let mut whole = String::new();
        for files in shown.chunks(FILES_PER_RUN) {
            let paths: Vec<&str> = files
                .iter()
                .flat_map(|file| file.names_in(vault_spec))
                .collect();
            if !paths.is_empty() {
                whole.push_str(&patch(&paths)?);
            }
        }
        Ok(whole)
    }
}

/// A `git log` that [`read_changes`] reads, a first commit's files and a merge's among them.
const LOG_OF_FILES: [&str; 5] = [
    "-c",
    "log.showRoot=true",
    "log",
    "--diff-merges=first-parent",
    "--format=%x00%H",
];

fn withheld_names(files: &[DiffedFile]) -> BTreeSet<String> {
    let withheld = files.iter().filter(|file| file.withheld);
    withheld.flat_map(|file| file.names.clone()).collect()
}

/// For each range a merge brought in, the names its commits gave a secret file's text, however
/// often they were renamed after. The merge's own diff shows such a file as new.
fn moved_before(
    repo_root: &Path,
    merges: &[(usize, String)],
) -> Result<Vec<(usize, BTreeSet<String>)>, String> {
    let read = |(at, range): &(usize, String)| {
        let mut moved = BTreeSet::new();
        for commit in read_changes(repo_root, &LOG_OF_FILES, &[range])?
            .into_iter()
            .rev()
        {
            for file in commit.files {
                if file.withheld || file.names.iter().any(|name| moved.contains(name)) {
                    moved.extend(file.names);
                }
            }
        }
        Ok((*at, moved))
    };
    if let [merge] = merges {
        return Ok(vec![read(merge)?]);
    }
    let share = merges.len().div_ceil(READERS).max(1);
    std::thread::scope(|scope| {
        let readers: Vec<_> = merges
            .chunks(share)
            .map(|merges| scope.spawn(move || merges.iter().map(read).collect::<Vec<_>>()))
            .collect();
        readers
            .into_iter()
            .flat_map(|reader| {
                reader
                    .join()
                    .unwrap_or_else(|_| vec![Err(coded("git-command-failed", "a reader stopped"))])
            })
            .collect()
    })
}

/// The folder's changed files that hold exactly the last committed bytes of a file of `gone` that
/// is missing on disk, as a move Git was not told of leaves them.
fn moved_on_disk(
    repo_root: &Path,
    vault_dir: &Path,
    vault_spec: &str,
    head: &str,
    gone: &[&str],
) -> Result<BTreeSet<String>, String> {
    let failed = |error| coded("git-command-failed", error);
    let missing: Vec<BlobAt> = gone
        .iter()
        .filter(|path| fs::symlink_metadata(repo_root.join(path)).is_err())
        .filter_map(|path| {
            let (commit, path) = CommitId::new(head).zip(RepoPath::from_parts(path.split('/')))?;
            Some(BlobAt { commit, path })
        })
        .collect();
    let repository = hardened_repository(repo_root);
    let sizes = repository.blob_sizes(&missing).map_err(failed)?;
    let longest = sizes.iter().flatten().copied().max().unwrap_or_default();
    if longest == 0 {
        return Ok(BTreeSet::new());
    }
    let compared: Vec<BlobAt> = missing
        .into_iter()
        .zip(sizes)
        .filter(|(_, size)| size.is_some_and(|size| (1..=MAX_SECRET_BYTES).contains(&size)))
        .map(|(blob, _)| blob)
        .collect();
    let secrets: BTreeSet<Vec<u8>> = repository
        .blobs(&compared)
        .map_err(failed)?
        .into_iter()
        .flatten()
        .map(without_carriage_returns)
        .collect();

    let mut moved = BTreeSet::new();
    for row in get_porcelain_status(repo_root, vault_spec)? {
        // Every line may have gained a carriage return on its way to the disk.
        let most = longest.min(MAX_SECRET_BYTES) * 2;
        let file = repo_root.join(&row.path);
        let holds_secret = match read_without_links(vault_dir, &file, most) {
            FileOnDisk::Read(bytes) => secrets.contains(&without_carriage_returns(bytes)),
            // A secret file too long to compare could be this one.
            FileOnDisk::TooLarge => longest > MAX_SECRET_BYTES,
            FileOnDisk::Missing | FileOnDisk::NotAFile | FileOnDisk::Unreadable => false,
        };
        if holds_secret {
            moved.insert(row.path);
        }
    }
    Ok(moved)
}

fn without_carriage_returns(mut bytes: Vec<u8>) -> Vec<u8> {
    bytes.retain(|byte| *byte != b'\r');
    bytes
}

pub(in super::super) enum FileOnDisk {
    Missing,
    /// See [`Withheld::NotAFile`].
    NotAFile,
    TooLarge,
    Unreadable,
    Read(Vec<u8>),
}

/// The file's bytes when it is a plain file of the folder that no link leads to.
pub(in super::super) fn read_without_links(
    vault_dir: &Path,
    file: &Path,
    max_bytes: u64,
) -> FileOnDisk {
    let metadata = match fs::symlink_metadata(file) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return FileOnDisk::Missing,
        Err(_) => return FileOnDisk::Unreadable,
    };
    if !metadata.is_file() || !is_reached_without_links(vault_dir, file) {
        return FileOnDisk::NotAFile;
    }
    if metadata.len() > max_bytes {
        return FileOnDisk::TooLarge;
    }
    let confined = VaultRoot::open(vault_dir)
        .ok()
        .and_then(|vault| vault.confined_file(file.strip_prefix(vault_dir).ok()?));
    let Some(confined) = confined else {
        return FileOnDisk::NotAFile;
    };
    match confined.read_snapshot() {
        Ok(Some(snapshot)) => FileOnDisk::Read(snapshot.bytes),
        Ok(None) => FileOnDisk::Missing,
        Err(_) => FileOnDisk::Unreadable,
    }
}

/// A link on the way leads to a file whose real name was never checked, inside the folder too.
pub(in super::super) fn is_reached_without_links(vault_dir: &Path, file: &Path) -> bool {
    let mut place = vault_dir.to_path_buf();
    file.strip_prefix(vault_dir)
        .ok()
        .and_then(Path::parent)
        .is_some_and(|folders| {
            folders.components().all(|folder| {
                place.push(folder);
                fs::symlink_metadata(&place).is_ok_and(|found| found.is_dir())
            })
        })
}
