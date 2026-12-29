//! The history of the branch that is checked out, of every file: what came onto it, a page at a time,
//! or the commits of any branch that say what a person looks for.

#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

use brought::{brought_by_merges, place_found};
use name_match::{NameQuery, normalize_for_match};
use serde::Serialize;

use super::repo::{find_repo_root, read_head, valid_hash};
use super::runner::{run_git_while, run_git_with_input};
use atlas_contract::coded_error::coded;
use atlas_contract::{Count, wire};
use granted_vault::GrantedVault;

mod brought;
pub(super) mod opened;
#[cfg(test)]
mod tests;

pub(crate) const PAGE: usize = 200;
/// The letters of a commit's name, where Git names by SHA-256.
pub(crate) const LONGEST_HASH: usize = 64;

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

#[wire(output)]
#[derive(Debug, Clone)]
pub struct GitPastCommit {
    pub(crate) hash: String,
    short_hash: String,
    subject: String,
    author: String,
    iso_time: String,
    merge: bool,
    /// How many commits, merges aside, a merge brought onto the branch. `None` for any other commit,
    /// and where that is not asked.
    pub(crate) brought: Option<Count>,
    /// The merge that brought it, for a commit a search found that was not made on the branch itself.
    brought_by: Option<BroughtBy>,
    /// The title of the pull request, where GitHub's own subject only names its number and branch.
    pull_request_title: Option<String>,
    tags: Vec<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BroughtBy {
    hash: String,
    subject: String,
    /// How many commits it brought, merges aside.
    brought: Count,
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
            brought_by: None,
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
    let is_title = |line: &&str| {
        let names_helper = line
            .get(.."co-authored-by:".len())
            .is_some_and(|start| start.eq_ignore_ascii_case("co-authored-by:"));
        !line.is_empty() && !names_helper
    };
    let title = body.lines().map(str::trim).find(is_title)?;
    Some(title.to_string())
}

/// Newest first, 200 at a time: the commits made on the branch and the merges into it, or with a
/// `query` every commit of the history that a search finds. `from` is what the first page answered,
/// `skip` the commits already shown. A `query` without `from` looks through every branch, for the
/// history that a person searches draws them all. `null` outside a repository.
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
        let from = from.filter(|from| !from.is_empty());
        let reach = if from.is_none() {
            Reach::EveryBranch
        } else {
            Reach::From
        };
        let from = match from {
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
        let (commits, more) = read_page(&repo_root, &from, reach, skip, query.as_ref())?;
        Ok(Some(GitRepositoryHistory {
            from,
            commits,
            more,
        }))
    })
}

/// Whose commits a search looks through.
#[derive(Clone, Copy)]
enum Reach {
    /// Those that the commit it starts from holds.
    From,
    /// Those of every branch too, here and on a remote.
    EveryBranch,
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

/// The commits that `merge` brought onto the branch after `skip`, and whether there are more; `None`
/// outside a repository.
pub(crate) fn merged_commits(
    vault: &GrantedVault,
    merge: &str,
    skip: u32,
    limit: Duration,
) -> Result<Option<(Vec<GitPastCommit>, bool)>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(None);
    };
    if !valid_hash(merge) {
        return Err(coded("git-command-failed", "not a commit"));
    }
    let skip = usize::try_from(skip).unwrap_or(usize::MAX);
    let before = format!("^{merge}^1");
    let revisions = [before.as_str(), merge];
    read_bounded(&repo_root, "--no-merges", skip, &revisions, Some(limit)).map(Some)
}

/// The page after `skip`, and whether there is another.
fn read_page(
    repo_root: &Path,
    from: &str,
    reach: Reach,
    skip: usize,
    query: Option<&Query>,
) -> Result<(Vec<GitPastCommit>, bool), String> {
    if let Some(query) = query {
        return search(repo_root, from, reach, skip, query);
    }
    let (mut commits, more) = read_bounded(repo_root, "--first-parent", skip, &[from], None)?;
    brought_by_merges(repo_root, &mut commits);
    Ok((commits, more))
}

/// The page after `skip` of what Git itself picks from `revisions`.
fn read_bounded(
    repo_root: &Path,
    pick: &str,
    skip: usize,
    revisions: &[&str],
    limit: Option<Duration>,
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
        limit,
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
    reach: Reach,
    skip: usize,
    query: &Query,
) -> Result<(Vec<GitPastCommit>, bool), String> {
    let every: &[&str] = match reach {
        Reach::From => &[],
        Reach::EveryBranch => &["--branches", "--remotes"],
    };
    let args = [
        &["log", "--encoding=UTF-8", COMMIT_FORMAT],
        every,
        &["--end-of-options", from, "--"],
    ]
    .concat();
    let mut left_to_skip = skip;
    let mut commits = Vec::new();
    let mut merges = HashMap::new();
    read_records(repo_root, &args, None, |record| {
        let Some(read) = GitPastCommit::read(record) else {
            return true;
        };
        if read.commit.merge {
            let GitPastCommit { hash, subject, .. } = &read.commit;
            merges.insert(hash.clone(), subject.clone());
        }
        if !query.finds(&read) {
            return true;
        }
        if left_to_skip > 0 {
            left_to_skip -= 1;
            return true;
        }
        commits.push(read.commit);
        commits.len() <= PAGE
    })?;
    let (mut commits, more) = cut_to_a_page(commits);
    place_found(repo_root, from, &mut commits, &merges);
    Ok((commits, more))
}

fn cut_to_a_page(mut commits: Vec<GitPastCommit>) -> (Vec<GitPastCommit>, bool) {
    let more = commits.len() > PAGE;
    commits.truncate(PAGE);
    (commits, more)
}

/// These commits by their names, in no order. Their names go in by `git`'s own input, which no command
/// line's length limits. One that is not here is an error.
pub(crate) fn commits_named(repo_root: &Path, hashes: &str) -> Result<Vec<GitPastCommit>, String> {
    if hashes.is_empty() {
        return Ok(Vec::new());
    }
    let args = [
        "log",
        "--no-walk=unsorted",
        "--encoding=UTF-8",
        COMMIT_FORMAT,
        "--stdin",
    ];
    let printed = run_git_with_input(repo_root, &args, hashes.as_bytes())?;
    if !printed.success() {
        return Err(coded("git-command-failed", "git log"));
    }
    let mut commits = Vec::new();
    Records::default().take(&printed.stdout, &mut |record| {
        commits.extend(GitPastCommit::read(record).map(|read| read.commit));
        true
    });
    Ok(commits)
}

/// Gives each commit of [`COMMIT_FORMAT`] to `read` as Git prints it, until `read` wants no more: then
/// Git is ended.
fn read_records(
    repo_root: &Path,
    args: &[&str],
    limit: Option<Duration>,
    mut read: impl FnMut(&[String]) -> bool,
) -> Result<(), String> {
    let mut records = Records::default();
    let is_read = run_git_while(repo_root, args, limit, |printed| {
        records.take(printed, &mut read)
    })?;
    if is_read {
        Ok(())
    } else {
        Err(coded("git-command-failed", "git log"))
    }
}

/// What Git printed of [`COMMIT_FORMAT`] so far, of the commit that is not whole yet.
#[derive(Default)]
struct Records {
    record: Vec<String>,
    field: Vec<u8>,
}

impl Records {
    /// Whether `read` wants more.
    fn take(&mut self, printed: &[u8], read: &mut impl FnMut(&[String]) -> bool) -> bool {
        for part in printed.split_inclusive(|byte| *byte == 0) {
            self.field.extend_from_slice(part);
            // The rest of the field comes with the next part, and after the last record a line feed.
            if self.field.pop_if(|last| *last == 0).is_none() {
                break;
            }
            let text = String::from_utf8_lossy(&self.field);
            // A line feed parts a record from the one before.
            let text = if self.record.is_empty() {
                text.trim_start_matches('\n')
            } else {
                &text
            };
            self.record.push(text.to_string());
            self.field.clear();
            if self.record.len() == COMMIT_FIELDS {
                let wants_more = read(&self.record);
                self.record.clear();
                if !wants_more {
                    return false;
                }
            }
        }
        true
    }
}
