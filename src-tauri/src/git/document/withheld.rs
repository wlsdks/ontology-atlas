//! What no Git read sends: the text of a file whose name says it holds a secret, before or after a
//! rename in the same change, and whatever a link leads to. Such a file is named, never read.

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use hardened_git::{BlobAt, CommitId, RepoPath};
use serde::Serialize;

use super::super::briefing::valid_hash;
use super::super::changes::get_porcelain_status;
use super::super::repo::get_head_hash;
use super::super::runner::{hardened_repository, run_git};
use super::{NamedCommit, is_inside};
use crate::code_reader::HIDDEN;
use crate::code_reader::refusal::path_refusal;
use crate::coded_error::coded;

mod raw_diff;
#[cfg(test)]
mod tests;

pub(in super::super) use raw_diff::DiffedFile;
use raw_diff::{RENAMES, RENAMES_OVER, TEXTS_GONE, moved_names, read_changes};

/// Files named in one run, so a command line stays under Windows's 32,767 characters.
const FILES_PER_RUN: usize = 128;
/// Commits named in one run, for the same reason.
const COMMITS_PER_RUN: usize = 400;
/// Git runs waited for at one time.
const READERS: usize = 12;
/// The most of one secret file that is compared with a changed one; no key file comes near it.
const MAX_SECRET_BYTES: u64 = 1024 * 1024;

/// Ends of the hidden files that have a place for a login: the servers of an agent, a registry, a
/// cluster, a vault's password, and a repository's own settings with the address it fetches from.
const LOGIN_FILES: [&str; 8] = [
    "mcp.json",
    ".codex/config.toml",
    ".docker/config.json",
    ".kube/config",
    ".config/gh/hosts.yml",
    ".vault_pass",
    ".git/config",
    ".git/fetch_head",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(in super::super) enum Withheld {
    SecretName,
    /// A link, a folder or a device where a file was expected.
    NotAFile,
}

/// Whether the name says that the file holds a secret, or cannot be judged. A hidden file that is no
/// secret is none here: a person reads their own change, where the code reader opens any file.
pub(in super::super) fn is_secret_name(path: &str) -> bool {
    match path_refusal(path) {
        None => false,
        Some(HIDDEN) => {
            let lower = path.to_ascii_lowercase();
            LOGIN_FILES.iter().any(|end| lower.ends_with(end))
        }
        Some(_) => true,
    }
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
        let withheld = files
            .iter()
            .filter(|file| file.names.iter().any(|name| is_secret_name(name)))
            .flat_map(|file| file.names.clone())
            .collect();
        Self { files, withheld }
    }

    /// Repository-relative.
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

    /// The secret names that no longer stand over their old text; only then can another file of the
    /// change hold it.
    fn secrets_gone(&self) -> BTreeSet<&str> {
        self.files
            .iter()
            .filter_map(DiffedFile::name_left)
            .filter(|name| is_secret_name(name))
            .collect()
    }

    /// The name `path` had before this change, as Git pairs them.
    pub(in super::super) fn renamed_from(&self, path: &str) -> Option<&str> {
        self.files.iter().find_map(|file| file.old_name_of(path))
    }

    /// `commit` against its first parent.
    pub(in super::super) fn of_commit(
        repo_root: &Path,
        vault_spec: &str,
        commit: &NamedCommit,
    ) -> Result<Self, String> {
        let shown = [&LOG_OF_FILES[..], &["--no-walk"], &RENAMES].concat();
        let read = read_changes(repo_root, &shown, &[&commit.hash], &[])?;
        let mut change = Self::of(read.into_iter().next().unwrap_or_default().files);
        if commit.is_merge || !change.secrets_gone().is_empty() {
            let moved = moved_by_commits(repo_root, vault_spec, std::slice::from_ref(commit))?;
            change.withheld.extend(moved.into_iter().flatten());
        }
        Ok(change)
    }

    /// What no commit holds yet. A file is withheld too when Git's index renamed it from a secret
    /// name, whatever was written since, and when it holds the bytes a secret file no longer does. An
    /// open merge withholds what the finished one will.
    pub(in super::super) fn uncommitted(
        repo_root: &Path,
        vault_dir: &Path,
        vault_spec: &str,
    ) -> Result<Self, String> {
        let read = |options: &[&str], ends: &[&str], paths: &[&str]| {
            let change = read_changes(repo_root, options, ends, paths)?
                .into_iter()
                .next();
            Ok::<_, String>(change.unwrap_or_default().files)
        };
        let diff = [&["diff"], &RENAMES[..]].concat();
        let Some(head) = get_head_hash(repo_root) else {
            return Ok(Self::of(read(&diff, &[], &[])?));
        };
        let mut change = Self::of(read(&diff, &["HEAD"], &[])?);
        for branch in branches_being_merged(repo_root)? {
            let brought_in = format!("{head}..{branch}");
            let moved = moves_among(repo_root, vault_spec, &[&brought_in], true)?;
            change.withheld.extend(moved.into_values().flatten());
        }
        let gone = change.secrets_gone();
        if gone.is_empty() {
            return Ok(change);
        }
        let paths = paths_with_folder(&gone, vault_spec);
        let mut moved = moved_on_disk(repo_root, vault_dir, vault_spec, &head, &gone)?;
        for options in [&["diff"][..], &["diff", "--cached"]] {
            let options = [options, &RENAMES_OVER].concat();
            let files = read(&options, &["HEAD"], &paths)?;
            moved.extend(moved_names(&files, &BTreeSet::new()));
        }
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

/// For each commit, the names of the folder that it gave a secret file's text. A merge's are also
/// those of the commits it brought in, whose renames its own diff shows as new files.
pub(in super::super) fn moved_by_commits(
    repo_root: &Path,
    vault_spec: &str,
    commits: &[NamedCommit],
) -> Result<Vec<BTreeSet<String>>, String> {
    let brought_in = |commit: &NamedCommit| {
        let first_parent = commit.first_parent.as_ref()?;
        commit
            .is_merge
            .then(|| format!("{first_parent}..{}", commit.hash))
    };
    let ranges: Vec<Option<String>> = commits.iter().map(brought_in).collect();
    // A range of one merge by its place among the commits; the commits themselves have no range.
    let mut asked: Vec<(Option<usize>, Vec<&str>)> = commits
        .chunks(COMMITS_PER_RUN)
        .map(|commits| {
            (
                None,
                commits.iter().map(|commit| commit.hash.as_str()).collect(),
            )
        })
        .collect();
    let ranges = ranges.iter().enumerate();
    asked.extend(ranges.filter_map(|(at, range)| Some((Some(at), vec![range.as_deref()?]))));

    let places: HashMap<&str, usize> = commits
        .iter()
        .enumerate()
        .map(|(at, commit)| (commit.hash.as_str(), at))
        .collect();
    let mut moved = vec![BTreeSet::new(); commits.len()];
    for read in read_together(&asked, |(merge, ends)| {
        Ok((
            *merge,
            moves_among(repo_root, vault_spec, ends, merge.is_some())?,
        ))
    }) {
        let (merge, by_hash) = read?;
        for (hash, names) in by_hash {
            let place = merge.or_else(|| places.get(hash.as_str()).copied());
            if let Some(commit) = place.and_then(|at| moved.get_mut(at)) {
                commit.extend(names);
            }
        }
    }
    Ok(moved)
}

/// The commits that a merge which has not ended brings in.
fn branches_being_merged(repo_root: &Path) -> Result<Vec<String>, String> {
    let place = run_git(repo_root, &["rev-parse", "--git-path", "MERGE_HEAD"])?;
    if !place.success {
        return Err(coded("git-command-failed", place.stderr));
    }
    let file = repo_root.join(place.stdout.trim_end_matches(['\r', '\n']));
    match fs::read_to_string(file) {
        Ok(branches) => {
            let named = branches.lines().filter(|branch| valid_hash(branch));
            Ok(named.map(str::to_string).collect())
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(coded("git-command-failed", error)),
    }
}

/// `read` of each item, [`READERS`] at a time: each waits for its own Git.
fn read_together<T: Sync, R: Send>(
    items: &[T],
    read: impl Fn(&T) -> Result<R, String> + Sync,
) -> Vec<Result<R, String>> {
    let read = &read;
    let share = items.len().div_ceil(READERS).max(1);
    std::thread::scope(|scope| {
        let readers: Vec<_> = items
            .chunks(share)
            .map(|items| scope.spawn(move || items.iter().map(read).collect::<Vec<_>>()))
            .collect();
        let stopped = |_| vec![Err(coded("git-command-failed", "a reader stopped"))];
        readers
            .into_iter()
            .flat_map(|reader| reader.join().unwrap_or_else(stopped))
            .collect()
    })
}

/// By hash, the names each of the commits `ends` gave a secret file's text, in a range also through
/// a rename of a rename. Only the commits that take such a text from its name are read for renames.
fn moves_among(
    repo_root: &Path,
    vault_spec: &str,
    ends: &[&str],
    is_range: bool,
) -> Result<HashMap<String, BTreeSet<String>>, String> {
    let walk: &[&str] = if is_range { &[] } else { &["--no-walk"] };
    let list = [&LOG_OF_FILES[..], walk, &TEXTS_GONE].concat();
    let texts_gone = read_changes(repo_root, &list, ends, &[])?;
    let pair = [&LOG_OF_FILES[..], &["--no-walk"], &RENAMES_OVER].concat();
    let mut read: HashMap<String, Vec<DiffedFile>> = HashMap::new();
    let mut followed = BTreeSet::new();
    loop {
        let mut gone = BTreeSet::new();
        let mut hashes = Vec::new();
        for change in &texts_gone {
            let mut secret = change
                .files
                .iter()
                .filter_map(DiffedFile::name_left)
                .filter(|name| followed.contains(*name) || is_secret_name(name))
                .peekable();
            if !read.contains_key(&change.hash) && secret.peek().is_some() {
                hashes.push(change.hash.as_str());
                gone.extend(secret);
            }
        }
        let paths = paths_with_folder(&gone, vault_spec);
        for hashes in hashes.chunks(COMMITS_PER_RUN) {
            // One that Git leaves out holds nothing of the folder, and is asked no second time.
            read.extend(hashes.iter().map(|hash| ((*hash).to_string(), Vec::new())));
            let changes = read_changes(repo_root, &pair, hashes, &paths)?;
            read.extend(
                changes
                    .into_iter()
                    .map(|change| (change.hash, change.files)),
            );
        }
        let known = followed.len();
        if is_range {
            for files in read.values() {
                followed.extend(moved_names(files, &followed));
            }
        }
        if hashes.is_empty() && followed.len() == known {
            let moved = |(hash, files): (String, Vec<_>)| (hash, moved_names(&files, &followed));
            return Ok(read.into_iter().map(moved).collect());
        }
    }
}

/// Where a file that is gone could have been moved in the folder. Past what one command line holds
/// the whole repository is asked.
fn paths_with_folder<'a>(gone: &BTreeSet<&'a str>, vault_spec: &'a str) -> Vec<&'a str> {
    if vault_spec == "." || gone.len() > FILES_PER_RUN {
        return Vec::new();
    }
    gone.iter().copied().chain([vault_spec]).collect()
}

/// The folder's changed files that hold exactly the last committed bytes of a file of `gone`, as a
/// move Git was not told of leaves them.
fn moved_on_disk(
    repo_root: &Path,
    vault_dir: &Path,
    vault_spec: &str,
    head: &str,
    gone: &BTreeSet<&str>,
) -> Result<BTreeSet<String>, String> {
    let failed = |error| coded("git-command-failed", error);
    let gone: Vec<BlobAt> = gone
        .iter()
        .filter_map(|path| {
            let (commit, path) = CommitId::new(head).zip(RepoPath::from_parts(path.split('/')))?;
            Some(BlobAt { commit, path })
        })
        .collect();
    let repository = hardened_repository(repo_root);
    let sizes = repository.blob_sizes(&gone).map_err(failed)?;
    let longest = sizes.iter().flatten().copied().max().unwrap_or_default();
    if longest == 0 {
        return Ok(BTreeSet::new());
    }
    let compared: Vec<BlobAt> = gone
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
