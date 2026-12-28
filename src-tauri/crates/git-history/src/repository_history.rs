//! The history of the branch that is checked out, of every file: what came onto it, a page at a time,
//! or the commits that say what a person looks for.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::path::Path;

use brought::brought_by_merges;
use name_match::{NameQuery, normalize_for_match};
use serde::Serialize;

use super::repo::{find_repo_root, read_head, valid_hash};
use super::runner::run_git_while;
use atlas_contract::coded_error::coded;
use granted_vault::GrantedVault;

mod brought;
pub(super) mod opened;
#[cfg(test)]
mod tests;

const PAGE: usize = 200;

/// The shortest start of a hash that a search looks for: Git's own shortest. Many words of two and
/// three letters are the start of some hash.
const SHORTEST_HASH: usize = 4;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitRepositoryHistory {
    /// The commit that the first page starts at, for the next pages to start at too: they stay whole
    /// when a commit is made meanwhile. Empty before the first commit.
    from: String,
    commits: Vec<GitPastCommit>,
    more: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPastCommit {
    hash: String,
    short_hash: String,
    subject: String,
    author: String,
    iso_time: String,
    merge: bool,
    /// How many commits, merges aside, a merge brought onto the branch. `None` for any other commit,
    /// and where that is not asked.
    brought: Option<usize>,
    /// The title of the pull request, where GitHub's own subject only names its number and branch.
    pull_request_title: Option<String>,
    tags: Vec<String>,
}

/// The fields of [`GitPastCommit::read`], each ended by a NUL, which no message can hold.
const COMMIT_FORMAT: &str =
    "--format=tformat:%H%x00%h%x00%P%x00%an%x00%cI%x00%s%x00%ae%x00%D%x00%b%x00";
const COMMIT_FIELDS: usize = 9;

/// A commit, with what a reader of it needs besides.
struct ReadCommit<'a> {
    commit: GitPastCommit,
    /// As `%P` gives them.
    parents: &'a str,
    email: &'a str,
    body: &'a str,
}

impl GitPastCommit {
    fn read(fields: &[String]) -> Option<ReadCommit<'_>> {
        let [
            hash,
            short_hash,
            parents,
            author,
            iso_time,
            subject,
            email,
            refs,
            body,
        ] = fields
        else {
            return None;
        };
        let commit = Self {
            hash: hash.clone(),
            short_hash: short_hash.clone(),
            subject: subject.clone(),
            author: author.clone(),
            iso_time: iso_time.clone(),
            merge: parents.split_whitespace().count() > 1,
            brought: None,
            pull_request_title: pull_request_title(subject, body),
            // No name of a reference holds a space.
            tags: refs
                .split(", ")
                .filter_map(|name| name.strip_prefix("tag: "))
                .map(str::to_string)
                .collect(),
        };
        Some(ReadCommit {
            commit,
            parents,
            email,
            body,
        })
    }
}

fn pull_request_title(subject: &str, body: &str) -> Option<String> {
    subject.strip_prefix("Merge pull request #")?;
    let title = body.lines().map(str::trim).find(|line| !line.is_empty())?;
    Some(title.to_string())
}

/// Newest first, 200 at a time: the commits made on the branch and the merges into it, or with a
/// `query` every commit of the history that a search finds. `from` is what the first page answered,
/// `skip` the commits already shown. `null` outside a repository.
#[tauri::command(async)]
pub fn git_repository_history(
    vault_path: String,
    from: Option<String>,
    skip: u32,
    query: Option<String>,
) -> Result<Option<GitRepositoryHistory>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(repo_root) = find_repo_root(&GrantedVault::named_or_code(&vault_path)?)? else {
            return Ok(None);
        };
        let from = match from.filter(|from| !from.is_empty()) {
            Some(from) if valid_hash(&from) => Some(from),
            Some(_) => return Err(coded("git-command-failed", "not a commit")),
            None => read_head(&repo_root)?,
        };
        let Some(from) = from else {
            return Ok(Some(GitRepositoryHistory {
                from: String::new(),
                commits: Vec::new(),
                more: false,
            }));
        };
        let skip = usize::try_from(skip).unwrap_or(usize::MAX);
        let query = Query::new(query.as_deref().unwrap_or_default());
        let (commits, more) = read_page(&repo_root, &from, skip, query.as_ref())?;
        Ok(Some(GitRepositoryHistory {
            from,
            commits,
            more,
        }))
    })
}

/// What a person looks for: the words as typed, whatever their case and line breaks.
struct Query {
    words: NameQuery,
    hash: Option<String>,
}

impl Query {
    fn new(typed: &str) -> Option<Self> {
        let words = NameQuery::new(typed);
        let typed = words.normalized().to_string();
        let is_hash = typed.len() >= SHORTEST_HASH && typed.bytes().all(|b| b.is_ascii_hexdigit());
        (!typed.is_empty()).then_some(Self {
            words,
            hash: is_hash.then_some(typed),
        })
    }

    /// In the subject and body as one text, in the author's name and email, or at the start of the
    /// hash.
    fn finds(&self, read: &ReadCommit<'_>) -> bool {
        let ReadCommit {
            commit,
            email,
            body,
            ..
        } = read;
        let is_in = |text: &str| self.words.is_in(&normalize_for_match(text));
        self.hash
            .as_ref()
            .is_some_and(|hash| commit.hash.starts_with(hash))
            || is_in(&format!("{}\n{body}", commit.subject))
            || is_in(&format!("{} <{email}>", commit.author))
    }
}

/// The commits that a merge brought onto the branch, newest first, 200 at a time after `skip`, without
/// the merges among them. `null` outside a repository.
#[tauri::command(async)]
pub fn git_merged_commits(
    vault_path: String,
    merge: String,
    skip: u32,
) -> Result<Option<GitMergedCommits>, String> {
    actor_kit::blocking::in_place(|| {
        let Some(repo_root) = find_repo_root(&GrantedVault::named_or_code(&vault_path)?)? else {
            return Ok(None);
        };
        if !valid_hash(&merge) {
            return Err(coded("git-command-failed", "not a commit"));
        }
        let skip = usize::try_from(skip).unwrap_or(usize::MAX);
        let before = format!("^{merge}^1");
        let (commits, more) = read_bounded(&repo_root, "--no-merges", skip, &[&before, &merge])?;
        Ok(Some(GitMergedCommits { commits, more }))
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitMergedCommits {
    commits: Vec<GitPastCommit>,
    more: bool,
}

/// The page after `skip`, and whether there is another.
fn read_page(
    repo_root: &Path,
    from: &str,
    skip: usize,
    query: Option<&Query>,
) -> Result<(Vec<GitPastCommit>, bool), String> {
    if let Some(query) = query {
        return search(repo_root, from, skip, query);
    }
    let (mut commits, more) = read_bounded(repo_root, "--first-parent", skip, &[from])?;
    brought_by_merges(repo_root, &mut commits)?;
    Ok((commits, more))
}

/// The page after `skip` of what Git itself picks from `revisions`.
fn read_bounded(
    repo_root: &Path,
    pick: &str,
    skip: usize,
    revisions: &[&str],
) -> Result<(Vec<GitPastCommit>, bool), String> {
    let skip = format!("--skip={skip}");
    let count = format!("--max-count={}", PAGE + 1);
    let options = [
        "log",
        "--encoding=UTF-8",
        COMMIT_FORMAT,
        pick,
        &skip,
        &count,
        "--end-of-options",
    ];
    let mut commits = Vec::new();
    read_records(
        repo_root,
        &[&options, revisions, &["--"]].concat(),
        |record| {
            commits.extend(GitPastCommit::read(record).map(|read| read.commit));
            true
        },
    )?;
    Ok(cut_to_a_page(commits))
}

/// Reads the history from its start until the page is full, and holds one commit at a time.
fn search(
    repo_root: &Path,
    from: &str,
    skip: usize,
    query: &Query,
) -> Result<(Vec<GitPastCommit>, bool), String> {
    let args = [
        "log",
        "--encoding=UTF-8",
        COMMIT_FORMAT,
        "--end-of-options",
        from,
        "--",
    ];
    let mut left_to_skip = skip;
    let mut commits = Vec::new();
    read_records(repo_root, &args, |record| {
        let Some(read) = GitPastCommit::read(record).filter(|read| query.finds(read)) else {
            return true;
        };
        if left_to_skip > 0 {
            left_to_skip -= 1;
            return true;
        }
        commits.push(read.commit);
        commits.len() <= PAGE
    })?;
    Ok(cut_to_a_page(commits))
}

fn cut_to_a_page(mut commits: Vec<GitPastCommit>) -> (Vec<GitPastCommit>, bool) {
    let more = commits.len() > PAGE;
    commits.truncate(PAGE);
    (commits, more)
}

/// Gives each commit of [`COMMIT_FORMAT`] to `read` as Git prints it, until `read` wants no more: then
/// Git is ended.
fn read_records(
    repo_root: &Path,
    args: &[&str],
    mut read: impl FnMut(&[String]) -> bool,
) -> Result<(), String> {
    let mut record: Vec<String> = Vec::with_capacity(COMMIT_FIELDS);
    let mut field = Vec::new();
    let is_read = run_git_while(repo_root, args, |printed| {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            field.extend_from_slice(part);
            // The rest of the field comes with the next part, and after the last record a line feed.
            if field.pop_if(|last| *last == 0).is_none() {
                break;
            }
            let text = String::from_utf8_lossy(&field);
            // A line feed parts a record from the one before.
            let text = if record.is_empty() {
                text.trim_start_matches('\n')
            } else {
                &text
            };
            record.push(text.to_string());
            field.clear();
            if record.len() == COMMIT_FIELDS {
                let wants_more = read(&record);
                record.clear();
                if !wants_more {
                    return false;
                }
            }
        }
        true
    })?;
    if is_read {
        Ok(())
    } else {
        Err(coded("git-command-failed", "git log"))
    }
}
