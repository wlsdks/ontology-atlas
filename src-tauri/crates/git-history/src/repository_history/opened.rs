//! One commit of the history, opened: its message, its author and its files.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;

use super::super::repo::{find_repo_root, valid_hash};
use super::super::runner::{run_git, run_git_with_input};
use super::{COMMIT_FORMAT, GitPastCommit, ReadCommit, read_records};
use crate::classify::refused_by_git;
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;
use hardened_git::MessageBody;
use shown_changes::named_commit::NamedCommit;
use shown_changes::withheld::{DiffedFile, GuardedChange, RENAMES, UNPAIRED};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOpenedCommit {
    #[serde(flatten)]
    commit: GitPastCommit,
    author_email: String,
    /// The message below its subject, without its trailers. Of a merge that says nothing itself and
    /// brought one commit, that commit's.
    body: String,
    /// The body was longer than one answer holds.
    body_cut: bool,
    /// The names of `Co-authored-by`, without their addresses and without the author's.
    co_authors: Vec<String>,
    /// A shallow clone left the parent out, so what the commit changed is not known: `paths` is
    /// empty.
    parent_not_fetched: bool,
    /// Against the first parent; of a stash its untracked files too.
    paths: Vec<GitCommitPath>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitPath {
    /// From the top of the repository.
    path: String,
    old_path: Option<String>,
    change: PathChange,
    /// Lines; `None` for a file without lines, a commit of another repository, a file whose text is
    /// not on this computer, and one that may hold a secret.
    added: Option<usize>,
    removed: Option<usize>,
    /// Its text is withheld: its name, or the one it had before this commit, says that it holds a
    /// secret, or Git could not tell.
    secret: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
enum PathChange {
    Added,
    Modified,
    Deleted,
    Renamed,
}

/// `null` outside a repository, and of a commit this repository does not hold.
#[tauri::command(async)]
pub fn git_repository_commit(
    vault_path: String,
    commit: String,
) -> Result<Option<GitOpenedCommit>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(repo_root) = find_repo_root(&GrantedVault::named_or_code(&vault_path)?)? else {
            return Ok(None);
        };
        // Arrives as an argument, so a string that looks like an option is refused.
        if !valid_hash(&commit) {
            return Err(coded("git-command-failed", "not a commit"));
        }
        open_commit(&repo_root, &commit).map(Some).or_else(|why| {
            match is_missing(&repo_root, &commit) {
                Ok(true) => Ok(None),
                _ => Err(why),
            }
        })
    })
}

fn is_missing(repo_root: &Path, hash: &str) -> Result<bool, String> {
    let told = run_git_with_input(repo_root, &["cat-file", "--batch-check"], hash.as_bytes())?;
    Ok(told.stdout.trim_ascii_end().ends_with(b" missing"))
}

fn open_commit(repo_root: &Path, hash: &str) -> Result<GitOpenedCommit, String> {
    let commit = format!("{hash}^{{commit}}");
    let mut record = Vec::new();
    read_records(
        repo_root,
        &[
            "log",
            "--no-walk",
            "--encoding=UTF-8",
            COMMIT_FORMAT,
            "--end-of-options",
            &commit,
            "--",
        ],
        None,
        |read| {
            record = read.to_vec();
            true
        },
    )?;
    let ReadCommit {
        commit,
        parents,
        email,
        body,
    } = GitPastCommit::read(&record).ok_or_else(|| coded("git-command-failed", "not a commit"))?;
    let mut message = MessageBody::read(body, &commit.author);
    message.text = without_subject(&message.text, &commit).to_string();
    if commit.merge && message.text.is_empty() {
        let merged = only_message_merged(repo_root, &commit)?;
        (message.text, message.cut) = (merged.text, merged.cut);
        for name in merged.co_authors {
            if !message.co_authors.contains(&name) {
                message.co_authors.push(name);
            }
        }
    }
    let named = NamedCommit::new(&commit.hash, parents);
    let parent_not_fetched = named.first_parent.is_none() && names_a_parent(repo_root, &named)?;
    // Without its parent it has no change to tell.
    let change = if parent_not_fetched {
        GuardedChange::default()
    } else {
        GuardedChange::of_commit(repo_root, ".", &named)?
    };
    let mut paths = if parent_not_fetched {
        Vec::new()
    } else {
        changed_paths(repo_root, &named, &change)?
    };
    if let Some(untracked) = named.untracked_in_stash(repo_root)? {
        let added = GuardedChange::of_untracked(repo_root, &untracked, &change)?;
        let mut added = changed_paths(repo_root, &untracked, &added)?;
        added.retain(|file| paths.iter().all(|listed| listed.path != file.path));
        paths.append(&mut added);
    }
    Ok(GitOpenedCommit {
        author_email: email.to_string(),
        body: message.text,
        body_cut: message.cut,
        co_authors: message.co_authors,
        parent_not_fetched,
        paths,
        commit,
    })
}

/// The body without a first line that only says the commit's title again, as GitHub writes both from one.
fn without_subject<'a>(body: &'a str, commit: &GitPastCommit) -> &'a str {
    let (first, rest) = body.split_once('\n').unwrap_or((body, ""));
    let subject = commit.subject.as_str();
    let title = subject
        .rsplit_once(" (#")
        .map_or(subject, |(title, _)| title);
    let first = first.trim_end();
    if first == subject || first == title || Some(first) == commit.pull_request_title.as_deref() {
        rest.trim_start_matches('\n')
    } else {
        body
    }
}

/// What the one commit a merge brought says, where the merge itself says nothing: they are one change.
fn only_message_merged(repo_root: &Path, merge: &GitPastCommit) -> Result<MessageBody, String> {
    let before = format!("^{}^1", merge.hash);
    let options = ["log", "--encoding=UTF-8", COMMIT_FORMAT, "--no-merges"];
    let range = [
        "--max-count=2",
        "--end-of-options",
        &before,
        &merge.hash,
        "--",
    ];
    let mut messages = Vec::new();
    let args = [&options[..], &range].concat();
    read_records(repo_root, &args, None, |record| {
        messages.extend(GitPastCommit::read(record).map(|read| {
            let mut message = MessageBody::read(read.body, &merge.author);
            message.text = without_subject(&message.text, &read.commit).to_string();
            message
        }));
        true
    })?;
    Ok(match messages.len() {
        1 => messages.remove(0),
        _ => MessageBody::default(),
    })
}

/// Whether the commit itself names a parent. `git log` hides one that a shallow clone left out.
fn names_a_parent(repo_root: &Path, commit: &NamedCommit) -> Result<bool, String> {
    let read = run_git(repo_root, &["cat-file", "commit", &commit.hash])?;
    if !read.success {
        return Err(refused_by_git(&read.stderr));
    }
    let mut header = read.stdout.lines().take_while(|line| !line.is_empty());
    Ok(header.any(|line| line.starts_with("parent ")))
}

fn changed_paths(
    repo_root: &Path,
    commit: &NamedCommit,
    change: &GuardedChange,
) -> Result<Vec<GitCommitPath>, String> {
    let pairs: &[&str] = if change.is_unpaired {
        &UNPAIRED
    } else {
        &RENAMES
    };
    let mut lines = line_counts(repo_root, commit, pairs)?;
    let row = |file: &DiffedFile| {
        let (path, old_path) = match file.names.as_slice() {
            [path] => (path, None),
            [old, path] => (path, Some(old)),
            _ => return None,
        };
        let secret = file
            .names
            .iter()
            .any(|name| change.withheld().contains(name));
        let (added, removed) = lines.remove(path).filter(|_| !secret).unwrap_or_default();
        Some(GitCommitPath {
            path: path.clone(),
            old_path: old_path.cloned(),
            change: match file.code.chars().next() {
                Some('A') => PathChange::Added,
                Some('D') => PathChange::Deleted,
                Some('R') => PathChange::Renamed,
                _ => PathChange::Modified,
            },
            added,
            removed,
            secret,
        })
    };
    Ok(change.files.iter().filter_map(row).collect())
}

/// Lines added and removed.
type Lines = (Option<usize>, Option<usize>);

/// The lines of each file, by the file's name after the commit. A file without lines has neither;
/// all are missing where a partial clone lacks a text.
fn line_counts(
    repo_root: &Path,
    commit: &NamedCommit,
    pairs: &[&str],
) -> Result<HashMap<String, Lines>, String> {
    let log = [
        "-c",
        "log.showRoot=true",
        "log",
        "--no-walk",
        "--diff-merges=first-parent",
        "--format=",
        "--numstat",
        "-z",
        "--ignore-submodules=all",
    ];
    let out = run_git(repo_root, &[&log, pairs, &[&commit.hash, "--"]].concat())?;
    let mut counts = HashMap::new();
    if !out.success {
        return Ok(counts);
    }
    // `<added> TAB <removed> TAB <name> NUL`, or for a rename an empty name, then `<old> NUL <new> NUL`.
    let mut tokens = out.stdout.split('\0');
    while let Some(token) = tokens.next() {
        let mut parts = token.trim_start_matches('\n').splitn(3, '\t');
        let (Some(added), Some(removed), Some(name)) = (parts.next(), parts.next(), parts.next())
        else {
            continue;
        };
        let name = if name.is_empty() {
            tokens.nth(1).unwrap_or_default()
        } else {
            name
        };
        let count = (added.parse().ok(), removed.parse().ok());
        counts.insert(name.to_string(), count);
    }
    Ok(counts)
}
