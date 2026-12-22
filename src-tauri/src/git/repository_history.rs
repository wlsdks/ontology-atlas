//! The history of the branch that is checked out, of every file: a page at a time, or the commits
//! that say what a person looks for.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::Stdio;

use name_match::{NameQuery, normalize_for_match};
use serde::Serialize;

use super::briefing::valid_hash;
use super::repo::{find_repo_root, get_head_hash};
use super::runner::{git_command, validate_vault_dir};
use crate::coded_error::coded;

pub(crate) mod opened;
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
}

/// The fields of [`GitPastCommit::read`], each ended by a NUL, which no message can hold.
const COMMIT_FORMAT: &str = "%H%x00%h%x00%P%x00%an%x00%cI%x00%s%x00%ae%x00";
const COMMIT_FIELDS: usize = 7;

impl GitPastCommit {
    /// The commit, its parents as `%P` gives them, and its author's email.
    fn read(fields: &[String]) -> Option<(Self, &str, &str)> {
        let [
            hash,
            short_hash,
            parents,
            author,
            iso_time,
            subject,
            email,
            ..,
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
        };
        Some((commit, parents, email))
    }
}

/// Newest first, 200 at a time. `from` is what the first page answered, `skip` the commits already
/// shown, those a search found when `query` is given. `null` outside a repository.
#[tauri::command(async)]
pub fn git_repository_history(
    vault_path: String,
    from: Option<String>,
    skip: u32,
    query: Option<String>,
) -> Result<Option<GitRepositoryHistory>, String> {
    crate::blocking::in_place(|| {
        let Some(repo_root) = find_repo_root(&validate_vault_dir(&vault_path)?)? else {
            return Ok(None);
        };
        let from = match from.filter(|from| !from.is_empty()) {
            Some(from) if valid_hash(&from) => Some(from),
            Some(_) => return Err(coded("git-command-failed", "not a commit")),
            None => get_head_hash(&repo_root),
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
    fn finds(&self, commit: &GitPastCommit, email: &str, body: &str) -> bool {
        let is_in = |text: &str| self.words.is_in(&normalize_for_match(text));
        self.hash
            .as_ref()
            .is_some_and(|hash| commit.hash.starts_with(hash))
            || is_in(&format!("{}\n{body}", commit.subject))
            || is_in(&format!("{} <{email}>", commit.author))
    }
}

/// The page after `skip`, and whether there is another. A search reads the history from its start
/// until the page is full, and holds one commit at a time.
fn read_page(
    repo_root: &Path,
    from: &str,
    skip: usize,
    query: Option<&Query>,
) -> Result<(Vec<GitPastCommit>, bool), String> {
    let (format, fields) = match query {
        None => (format!("--format=tformat:{COMMIT_FORMAT}"), COMMIT_FIELDS),
        Some(_) => (
            format!("--format=tformat:{COMMIT_FORMAT}%b%x00"),
            COMMIT_FIELDS + 1,
        ),
    };
    let bounds = [
        format!("--skip={skip}"),
        format!("--max-count={}", PAGE + 1),
    ];
    let mut args = vec!["log", "--encoding=UTF-8", &format];
    if query.is_none() {
        args.extend(bounds.iter().map(String::as_str));
    }
    args.extend(["--end-of-options", from, "--"]);

    let mut left_to_skip = if query.is_some() { skip } else { 0 };
    let mut commits = Vec::new();
    read_records(repo_root, &args, fields, |record| {
        let Some((commit, _, email)) = GitPastCommit::read(record) else {
            return true;
        };
        if let Some(query) = query {
            let body = record.last().map_or("", String::as_str);
            if !query.finds(&commit, email, body) {
                return true;
            }
        }
        if left_to_skip > 0 {
            left_to_skip -= 1;
            return true;
        }
        commits.push(commit);
        commits.len() <= PAGE
    })?;
    let more = commits.len() > PAGE;
    commits.truncate(PAGE);
    Ok((commits, more))
}

/// Gives `each` record of `fields` texts, each ended by a NUL, to `read` as Git prints it, until
/// `read` wants no more: then Git is ended.
fn read_records(
    repo_root: &Path,
    args: &[&str],
    fields: usize,
    mut read: impl FnMut(&[String]) -> bool,
) -> Result<(), String> {
    let mut git = git_command(repo_root, args)?
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|error| coded("git-not-runnable", error))?;
    let mut is_enough = false;
    if let Some(stdout) = git.stdout.take() {
        let mut stdout = BufReader::new(stdout);
        let mut record: Vec<String> = Vec::with_capacity(fields);
        let mut field = Vec::new();
        while !is_enough {
            field.clear();
            match stdout.read_until(0, &mut field) {
                Ok(length) if length > 0 && field.ends_with(b"\0") => {
                    field.pop();
                }
                // The end, or the line feed after the last record.
                _ => break,
            }
            let text = String::from_utf8_lossy(&field);
            // A line feed parts a record from the one before.
            let text = if record.is_empty() {
                text.trim_start_matches('\n')
            } else {
                &text
            };
            record.push(text.to_string());
            if record.len() == fields {
                is_enough = !read(&record);
                record.clear();
            }
        }
    }
    if is_enough {
        let _ = git.kill();
    }
    let ended = git
        .wait()
        .map_err(|error| coded("git-not-runnable", error))?;
    if is_enough || ended.success() {
        Ok(())
    } else {
        Err(coded("git-command-failed", "git log"))
    }
}
