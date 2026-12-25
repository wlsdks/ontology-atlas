//! What the two sides of a conflict are called, and the commands that end an act Atlas does not.

use std::fs;
use std::path::Path;

use hardened_git::OperationInProgress;
use serde::Serialize;

use super::stopped::{Stopped, prepared_message};
use crate::repo::get_current_branch;
use crate::runner::run_git;
use atlas_contract::coded_error::coded;
use git_review::repository_files::printed;
use shown_changes::held_files::readable;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NamedCommit {
    /// Its short form.
    hash: String,
    subject: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct GitStoppedSides {
    here: AlreadyHere,
    applied: BeingApplied,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct AlreadyHere {
    /// A branch, `None` when none ends at the commit.
    name: Option<String>,
    commit: Option<NamedCommit>,
    /// The person's own commits that a rebase has put on it so far.
    already: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct BeingApplied {
    /// The branch being moved.
    name: Option<String>,
    commit: Option<NamedCommit>,
    /// The side is the text from before the commit.
    undone: bool,
}

impl GitStoppedSides {
    /// What is being applied, in one name.
    pub(super) fn from(&self) -> Option<String> {
        let commit = self.applied.commit.as_ref();
        let commit = commit.map(|it| format!("{} {}", it.hash, it.subject));
        self.applied.name.clone().or(commit)
    }

    /// `None` where no commit is applied: a merge, a bisect, mailed patches, or a list alone.
    pub(super) fn read(repo_root: &Path, stopped: &Stopped) -> Result<Option<Self>, String> {
        if stopped.operation == OperationInProgress::Rebase {
            return rebase(repo_root, stopped).map(Some);
        }
        let Some(id) = applied_commit(repo_root, stopped.operation)? else {
            return Ok(None);
        };
        Ok(Some(Self {
            here: AlreadyHere {
                name: get_current_branch(repo_root)?,
                commit: named(repo_root, &stopped.head)?,
                already: 0,
            },
            applied: BeingApplied {
                name: None,
                commit: named(repo_root, &id)?,
                undone: stopped.operation == OperationInProgress::Revert,
            },
        }))
    }
}

/// What is being merged: a branch, the one the prepared message names first, or a commit.
pub(super) fn merged_from(repo_root: &Path, stopped: &Stopped) -> Result<Option<String>, String> {
    let (message, _) = prepared_message(&stopped.git_dir);
    let mut from = Vec::new();
    for id in &stopped.heads {
        let names = branches_ending_at(repo_root, id)?;
        let is_named = |name: &&String| message.contains(&format!("'{}'", short(name)));
        let name = names.iter().find(is_named).or_else(|| names.first());
        from.push(match name {
            Some(name) => short(name),
            None => named(repo_root, id)?
                .map_or_else(String::new, |it| format!("{} {}", it.hash, it.subject)),
        });
    }
    Ok(Some(from.join(", ")).filter(|from| !from.is_empty()))
}

/// Git's own words for its sides are turned round here: "ours" is the branch it goes onto.
fn rebase(repo_root: &Path, stopped: &Stopped) -> Result<GitStoppedSides, String> {
    // Of the two folders Git keeps a rebase in, one stands.
    let note = |name: &str| {
        ["rebase-merge", "rebase-apply"].iter().find_map(|folder| {
            let text = fs::read_to_string(stopped.git_dir.join(folder).join(name)).ok()?;
            Some(text.trim().to_string())
        })
    };
    let onto = note("onto").ok_or_else(|| coded("git-command-failed", "rebase: no onto"))?;
    let moved = note("head-name");
    let moved = moved.as_deref().filter(|name| name.starts_with("refs/"));
    let range = format!("{onto}..{}", stopped.head);
    let already = printed(repo_root, &["rev-list", "--count", &range, "--"], b"")?;
    let applied = applied_commit(repo_root, stopped.operation)?;
    Ok(GitStoppedSides {
        here: AlreadyHere {
            name: goes_onto(repo_root, &onto, moved)?,
            commit: named(repo_root, &onto)?,
            already: readable(&already).trim().parse().unwrap_or(0),
        },
        applied: BeingApplied {
            name: moved.map(short),
            commit: match applied {
                Some(id) => named(repo_root, &id)?,
                None => None,
            },
            undone: false,
        },
    })
}

fn short(reference: &str) -> String {
    let kinds = ["refs/heads/", "refs/remotes/"];
    let short = kinds.iter().find_map(|kind| reference.strip_prefix(kind));
    short.unwrap_or(reference).to_string()
}

/// The commit that is being applied, or undone; `None` where Git has no name for one now.
pub(super) fn applied_commit(
    repo_root: &Path,
    operation: OperationInProgress,
) -> Result<Option<String>, String> {
    let name = match operation {
        OperationInProgress::Rebase => "REBASE_HEAD",
        OperationInProgress::CherryPick => "CHERRY_PICK_HEAD",
        OperationInProgress::Revert => "REVERT_HEAD",
        _ => return Ok(None),
    };
    let of = format!("{name}^{{commit}}");
    let run = run_git(repo_root, &["rev-parse", "--verify", "--quiet", &of])?;
    let id = run.stdout.lines().next().map(str::to_string);
    Ok(id.filter(|_| run.success))
}

fn named(repo_root: &Path, id: &str) -> Result<Option<NamedCommit>, String> {
    let show = ["log", "-1", "--no-decorate", "--format=%h%x00%s", id, "--"];
    let line = readable(&printed(repo_root, &show, b"")?);
    let line = line.trim_end_matches(['\r', '\n']);
    Ok(line.split_once('\0').map(|(hash, subject)| NamedCommit {
        hash: hash.to_string(),
        subject: subject.to_string(),
    }))
}

/// The full names of the branches whose last commit `id` is, this repository's own first.
fn branches_ending_at(repo_root: &Path, id: &str) -> Result<Vec<String>, String> {
    let at = format!("--points-at={id}");
    let folders = ["refs/heads", "refs/remotes"];
    let list = ["for-each-ref", &at, "--format=%(refname)"];
    let names = readable(&printed(repo_root, &[&list[..], &folders].concat(), b"")?);
    let names = names.lines().filter(|name| !name.ends_with("/HEAD"));
    Ok(names.map(str::to_string).collect())
}

/// The branch a rebase puts `moved` onto: the one it follows first.
fn goes_onto(repo_root: &Path, id: &str, moved: Option<&str>) -> Result<Option<String>, String> {
    let mut names = branches_ending_at(repo_root, id)?;
    names.retain(|name| Some(name.as_str()) != moved);
    let followed = match moved {
        Some(moved) => {
            let ask = ["for-each-ref", "--format=%(upstream)", moved];
            readable(&printed(repo_root, &ask, b"")?).trim().to_string()
        }
        None => String::new(),
    };
    let found = names.iter().find(|name| **name == followed);
    Ok(found.or_else(|| names.first()).map(|name| short(name)))
}

/// What ends the act in a terminal: go on, and give it up. With only a list of commits left, giving
/// up keeps what is done. A bisect has no way on but the person's verdict.
pub(super) fn commands(operation: OperationInProgress, is_only_list: bool) -> Vec<String> {
    let act = match operation {
        OperationInProgress::Merge => return Vec::new(),
        OperationInProgress::Bisect => return vec!["git bisect reset".to_string()],
        OperationInProgress::Patches => "am",
        other => other.name(),
    };
    let end = if is_only_list { "--quit" } else { "--abort" };
    ["--continue", end]
        .map(|way| format!("git {act} {way}"))
        .to_vec()
}
