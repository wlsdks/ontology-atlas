//! What a repository names: where `HEAD` stands, its branches, remote branches, tags and stashes, and
//! the worktrees and submodules beside them.

use std::cmp::Reverse;
use std::path::Path;
use std::time::Duration;

use atlas_contract::coded_error::coded;
use atlas_contract::{Budget, Count, Moment, wire};

use granted_vault::GrantedSource;

use super::repo::{checked_out_ref, find_repo_root, read_head, repository_of_code};
use super::runner::{run_git_while, run_git_with_input};

pub(crate) mod landed;
mod named;
pub(crate) mod past_default;
mod stashes;
mod submodules;
#[cfg(test)]
mod tests;
mod worktrees;

/// Of the branches, of each remote's branches and of the tags.
const MOST_NAMED: usize = 1_000;
/// Of the remotes, stashes, worktrees and submodules.
const MOST_BESIDE: usize = 200;

#[wire(output)]
#[derive(Debug)]
pub(crate) struct ListedRefs {
    head: HeadPlace,
    /// The checked-out one first, then the newest commit first.
    branches: Vec<LocalBranch>,
    remotes: Vec<RemoteBranches>,
    /// Newest first. A tag that names no commit is left out.
    tags: Vec<CommitTag>,
    /// Newest first.
    stashes: Vec<Stash>,
    /// This one first, then as Git lists them. A bare repository is none.
    worktrees: Vec<ListedWorktree>,
    submodules: Vec<Submodule>,
    left_out: LeftOut,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum HeadPlace {
    Branch {
        name: String,
        /// `null` before the first commit, when `branches` does not hold it.
        hash: Option<String>,
    },
    Detached {
        hash: String,
    },
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct LocalBranch {
    name: String,
    hash: String,
    /// The first line of its newest commit's message.
    subject: String,
    committed_at: Option<Moment>,
    upstream: Option<Upstream>,
    is_current: bool,
    /// The folder of another worktree that has it checked out.
    open_in: Option<String>,
    /// That worktree's id, as `git_agents_here` says it; `null` where Git's own records do not admit it.
    open_in_worktree_id: Option<WorktreeId>,
}

/// `main` for the main checkout, else one of a linked worktree.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorktreeId(String);

/// The branch this one follows, as of the last fetch: `origin/main`, or a bare name for a local one.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Upstream {
    Held {
        name: String,
        /// `null` where Git took too long to count, and where a shallow clone lacks some of them.
        apart: Option<Apart>,
    },
    Gone {
        name: String,
    },
}

/// The commits that only one of the two has.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Apart {
    ahead: Count,
    behind: Count,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct RemoteBranches {
    name: String,
    /// Newest first.
    branches: Vec<RemoteBranch>,
    /// Past the most that are listed, and those whose commit this computer lacks.
    left_out: Count,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct RemoteBranch {
    /// Without the remote's.
    name: String,
    hash: String,
    subject: String,
    committed_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct CommitTag {
    name: String,
    /// Of the commit, also where the tag is an object of its own.
    hash: String,
    /// When the tag was made, where it says so, else when the commit was.
    made_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Stash {
    hash: String,
    /// What the person called it, else the subject of the commit it was made on.
    message: String,
    is_named: bool,
    /// `null` where it was made on a detached head.
    branch: Option<String>,
    made_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct ListedWorktree {
    /// As `git_agents_here` says it; `null` where Git's own records do not admit the folder.
    id: Option<WorktreeId>,
    path: String,
    folder_name: String,
    /// `null` when its head is detached.
    branch: Option<String>,
    /// `null` before the first commit.
    hash: Option<String>,
    is_this: bool,
    is_missing: bool,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Submodule {
    path: String,
    /// The commit it is set to, whatever is checked out in it.
    hash: String,
}

/// How many of each are past the most that are listed, with the branches and tags whose object this
/// computer lacks.
#[wire(output)]
#[derive(Debug)]
pub(crate) struct LeftOut {
    branches: Count,
    remotes: Count,
    tags: Count,
    stashes: Count,
    worktrees: Count,
    submodules: Count,
}

/// Counting grows with the followed branches times the commits between, so a long history would hold
/// the names back with it: 500 old branches behind 30,000 commits took 1.1 s.
pub(crate) const COUNTING_LIMIT: Duration = Duration::from_secs(2);

/// `granted` is a folder the person opened or connected. `None` outside a repository.
pub(crate) fn repository_refs(
    granted: &Path,
    budget: &Budget,
) -> Result<Option<ListedRefs>, String> {
    find_repo_root(granted)?
        .map(|repo_root| refs_in(&repo_root, budget))
        .transpose()
}

/// [`repository_refs`] of a connected code folder, for a start of work: only of a repository that is the
/// folder's own, and without a branch no start can take, as one that Git would read as an option.
pub(crate) fn refs_of_code(
    folder: &GrantedSource,
    budget: &Budget,
) -> Result<Option<ListedRefs>, String> {
    let Some(repo_root) = repository_of_code(folder)? else {
        return Ok(None);
    };
    let mut refs = refs_in(&repo_root, budget)?;
    refs.branches.retain(|branch| !branch.name.starts_with('-'));
    for remote in &mut refs.remotes {
        remote
            .branches
            .retain(|branch| !branch.name.starts_with('-'));
    }
    Ok(Some(refs))
}

fn refs_in(repo_root: &Path, budget: &Budget) -> Result<ListedRefs, String> {
    let git = Asked { repo_root, budget };
    let mut worktrees = worktrees::listed(&git)?;
    let named::Named {
        mut branches,
        mut remotes,
        mut tags,
        has_stash,
        broken_branches,
        broken_tags,
    } = named::read(&git, &worktrees, COUNTING_LIMIT)?;
    let mut stashes = if has_stash {
        stashes::listed(&git)?
    } else {
        Vec::new()
    };
    let mut submodules = submodules::listed(&git)?;
    Ok(ListedRefs {
        head: head_place(repo_root, &branches)?,
        left_out: LeftOut {
            branches: cut_to(&mut branches, MOST_NAMED, broken_branches),
            remotes: cut_to(&mut remotes, MOST_BESIDE, 0),
            tags: cut_to(&mut tags, MOST_NAMED, broken_tags),
            stashes: cut_to(&mut stashes, MOST_BESIDE, 0),
            worktrees: cut_to(&mut worktrees, MOST_BESIDE, 0),
            submodules: cut_to(&mut submodules, MOST_BESIDE, 0),
        },
        branches,
        remotes,
        tags,
        stashes,
        worktrees,
        submodules,
    })
}

fn head_place(repo_root: &Path, branches: &[LocalBranch]) -> Result<HeadPlace, String> {
    if let Some(current) = branches.iter().find(|branch| branch.is_current) {
        return Ok(HeadPlace::Branch {
            name: current.name.clone(),
            hash: Some(current.hash.clone()),
        });
    }
    let hash = read_head(repo_root)?;
    let branch = checked_out_ref(repo_root)?;
    match (branch, hash) {
        (Some(full), hash) => Ok(HeadPlace::Branch {
            name: full.strip_prefix("refs/heads/").unwrap_or(&full).into(),
            hash,
        }),
        (None, Some(hash)) => Ok(HeadPlace::Detached { hash }),
        (None, None) => Err(coded("git-command-failed", "HEAD")),
    }
}

/// How many are left out, with `broken` that never came into `rows`.
fn cut_to<T>(rows: &mut Vec<T>, most: usize, broken: usize) -> Count {
    let left_out = rows.len().saturating_sub(most);
    rows.truncate(most);
    Count::of((left_out + broken) as u64)
}

/// As `%(…date:unix)` and `%ct` print it.
fn moment_of(unix_seconds: &str) -> Option<Moment> {
    let seconds: i64 = unix_seconds.parse().ok()?;
    Moment::at_epoch_ms(seconds.checked_mul(1_000)?)
}

/// Newest first; what has no time comes last.
fn newest_first<T>(rows: &mut [T], at: impl Fn(&T) -> Option<Moment>) {
    rows.sort_by_key(|row| Reverse(at(row)));
}

/// The repository as this answer's questions reach it, all within its time.
pub(crate) struct Asked<'a> {
    pub(crate) repo_root: &'a Path,
    pub(crate) budget: &'a Budget,
}

impl Asked<'_> {
    /// What Git prints comes to `take` in parts; `false` where Git refused.
    fn stream(
        &self,
        args: &[&str],
        limit: Option<Duration>,
        mut take: impl FnMut(&[u8]),
    ) -> Result<bool, String> {
        let left = self.budget.left();
        let left = left.map_err(|_| coded("git-read-timeout", ""))?;
        let limit = limit.map_or(left, |limit| limit.min(left));
        run_git_while(self.repo_root, args, Some(limit), |printed| {
            take(printed);
            true
        })
    }

    /// `None` where Git refused.
    pub(crate) fn answer(
        &self,
        args: &[&str],
        limit: Option<Duration>,
    ) -> Result<Option<String>, String> {
        let mut printed = Vec::new();
        let is_answered = self.stream(args, limit, |part| printed.extend_from_slice(part))?;
        Ok(is_answered.then(|| String::from_utf8_lossy(&printed).into_owned()))
    }

    /// `None` where Git took longer than `limit`; a refusal is an error.
    fn in_time(&self, args: &[&str], limit: Duration) -> Result<Option<String>, String> {
        match self.answer(args, Some(limit)) {
            Err(error) if error.starts_with("git-read-timeout") => Ok(None),
            answer => answer?.ok_or_else(|| refused(args)).map(Some),
        }
    }

    pub(crate) fn printed(&self, args: &[&str]) -> Result<String, String> {
        self.answer(args, None)?.ok_or_else(|| refused(args))
    }

    /// Each ref below `folders` as `options` print it. Git refuses them all for one that names an object
    /// this computer lacks, so then those are left out.
    pub(crate) fn names(&self, options: &[&str], folders: &[&str]) -> Result<ListedNames, String> {
        let list = |left_out: &[&str]| {
            let args = [&["for-each-ref"], options, left_out, folders].concat();
            self.answer(&args, None)
        };
        if let Some(rows) = list(&[])? {
            let broken = Vec::new();
            return Ok(ListedNames { rows, broken });
        }
        let names = [
            &["for-each-ref", "--format=%(objectname) %(refname)"],
            folders,
        ]
        .concat();
        let names = self.printed(&names)?;
        let names: Vec<_> = names
            .lines()
            .filter_map(|row| row.split_once(' '))
            .collect();
        let hashes: String = names.iter().flat_map(|(hash, _)| [*hash, "\n"]).collect();
        let is_here = ["cat-file", "--batch-check"];
        let told = run_git_with_input(self.repo_root, &is_here, hashes.as_bytes())?;
        let told = String::from_utf8_lossy(&told.stdout);
        let broken = names.iter().zip(told.lines());
        let broken = broken.filter(|(_, told)| told.ends_with(" missing"));
        let broken: Vec<String> = broken.map(|((_, name), _)| (*name).to_string()).collect();
        let left_out = excluding(broken.iter().map(String::as_str));
        let left_out: Vec<&str> = left_out.iter().map(String::as_str).collect();
        let rows = list(&left_out)?.ok_or_else(|| refused(&["for-each-ref"]))?;
        Ok(ListedNames { rows, broken })
    }

    pub(crate) fn is_shallow(&self) -> Result<bool, String> {
        let printed = self.printed(&["rev-parse", "--is-shallow-repository"])?;
        Ok(printed.trim() == "true")
    }

    /// In a shallow clone, whether the commits that only one of `one` and `other` has reach the place
    /// where the history was cut, so that a count of them says too little or too much. A first commit
    /// looks the same there. `true` too where Git could not tell in time.
    fn is_cut_between(&self, one: &str, other: &str, limit: Duration) -> bool {
        let apart = format!("{one}...{other}");
        let first = ["rev-list", "--max-parents=0", "--max-count=1"];
        let args = [&first[..], &["--end-of-options", &apart, "--"]].concat();
        !matches!(self.in_time(&args, limit), Ok(Some(found)) if found.is_empty())
    }
}

pub(crate) struct ListedNames {
    rows: String,
    /// The full names of those left out.
    pub(crate) broken: Vec<String>,
}

pub(crate) fn excluding<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    names.map(|name| format!("--exclude={name}")).collect()
}

fn refused(args: &[&str]) -> String {
    coded("git-command-failed", args.first().unwrap_or(&""))
}
