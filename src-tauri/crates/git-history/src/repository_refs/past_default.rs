//! What a branch holds past the default branch, and where it left it.

use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use atlas_contract::coded_error::coded;
use atlas_contract::{Budget, Count, wire};
use granted_vault::GrantedVault;

use super::{Asked, MOST_NAMED, refused};
use crate::base_line::{BaseLine, base_line};
use crate::repo::{find_repo_root, valid_hash};

/// By a commit's hash, its first parent where it has one.
type FirstParents = HashMap<String, Option<String>>;

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct PastDefault {
    default_branch: String,
    /// What its numbers are measured against: `origin/main`, or `main` for the local one.
    against: String,
    /// By the name of each local branch that `repository_refs` lists, but the default one: its commits
    /// along first parents that the default branch does not hold, merges included. `null` where Git took
    /// too long to count, and for one branch where a shallow clone ends before the default branch.
    commits: Option<BTreeMap<String, Option<Count>>>,
}

/// Every number is `null` where Git took too long to count, and where a shallow clone lacks commits it
/// would have to count.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RefFork {
    default_branch: String,
    /// As in `PastDefault`.
    against: String,
    /// The first commit along first parents that the default branch holds. `null` where it holds all of
    /// them or the two share none; `commits` is `null` too where that is not known.
    hash: Option<String>,
    /// The commits before it, merges included.
    commits: Option<Count>,
    /// The commits of the default branch that the ref does not have.
    behind: Option<Count>,
    /// The files that differ from the newest commit both have, so that merging the default branch in
    /// adds none. `null` also where the two share no commit, and where a partial clone lacks their lists.
    changed_files: Option<Count>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Measured<T> {
    FromDefault(T),
    NoDefaultBranch,
    NoRepository,
}

pub(crate) fn commits_past_default(
    vault: &GrantedVault,
    budget: &Budget,
    limit: Duration,
) -> Result<Measured<PastDefault>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(Measured::NoRepository);
    };
    let git = Asked {
        repo_root: &repo_root,
        budget,
    };
    let Some(default) = default_branch(&git) else {
        return Ok(Measured::NoDefaultBranch);
    };
    let names = [
        "for-each-ref",
        "--sort=-creatordate",
        "--format=%(HEAD)%(objectname) %(refname)",
        "refs/heads",
    ];
    let names = git.printed(&names)?;
    let is_shallow = git.is_shallow()?;
    let parents = first_parents_past(&git, &["--branches"], &default, limit)?;
    Ok(Measured::FromDefault(PastDefault {
        commits: parents.map(|parents| {
            let mut counted = HashMap::new();
            let mut rows: Vec<&str> = names.lines().collect();
            rows.sort_by_key(|row| !row.starts_with('*'));
            let tips = rows.into_iter().take(MOST_NAMED).filter_map(|row| {
                let (tip, name) = row.get(1..)?.split_once(' ')?;
                Some((tip, name.strip_prefix("refs/heads/")?))
            });
            tips.filter(|(_, name)| *name != default.branch)
                .map(|(tip, name)| {
                    let chain = chain_of(tip, &parents, &mut counted);
                    let is_known = !(is_shallow && chain.is_to_its_end);
                    (name.to_string(), is_known.then(|| Count::of(chain.length)))
                })
                .collect()
        }),
        against: read_name(&default.reference),
        default_branch: default.branch,
    }))
}

pub(crate) fn ref_fork(
    vault: &GrantedVault,
    hash: &str,
    budget: &Budget,
    limit: Duration,
) -> Result<Measured<RefFork>, String> {
    let Some(repo_root) = find_repo_root(vault)? else {
        return Ok(Measured::NoRepository);
    };
    if !valid_hash(hash) {
        return Err(coded("git-command-failed", "not a commit"));
    }
    let git = Asked {
        repo_root: &repo_root,
        budget,
    };
    let Some(default) = default_branch(&git) else {
        return Ok(Measured::NoDefaultBranch);
    };
    let commit = format!("{hash}^{{commit}}");
    let counting = Budget::of(limit);
    let left = || counting.left().unwrap_or(Duration::ZERO);
    let is_shallow = git.is_shallow()?;
    let is_cut = is_shallow && git.is_cut_between(&default.reference, hash, left());
    let parents = first_parents_past(&git, &["--end-of-options", &commit], &default, left())?;
    let parents = parents.filter(|parents| !(is_shallow && parents.values().any(Option::is_none)));
    let behind = [
        "rev-list",
        "--count",
        "--end-of-options",
        &default.reference,
        &format!("^{hash}"),
        "--",
    ];
    Ok(Measured::FromDefault(RefFork {
        hash: parents.as_ref().and_then(|parents| end_of(hash, parents)),
        commits: parents.map(|parents| Count::of(parents.len() as u64)),
        changed_files: if is_cut {
            None
        } else {
            changed_files(&git, hash, &default, left)
        },
        behind: match git.in_time(&behind, left())? {
            Some(count) if !is_cut => Some(Count::of(
                count.trim().parse().map_err(|_| refused(&behind))?,
            )),
            _ => None,
        },
        against: read_name(&default.reference),
        default_branch: default.branch,
    }))
}

fn default_branch(git: &Asked<'_>) -> Option<BaseLine> {
    base_line(&|args: &[&str]| git.answer(args, None).ok().flatten())
}

/// Every commit along the first parents of `tips` that `default` does not hold; `None` where Git took
/// longer than `limit`.
fn first_parents_past(
    git: &Asked<'_>,
    tips: &[&str],
    default: &BaseLine,
    limit: Duration,
) -> Result<Option<FirstParents>, String> {
    let not_default = format!("^{}", default.reference);
    let options = ["rev-list", "--first-parent", "--parents"];
    let args = [&options[..], tips, &[&not_default, "--"]].concat();
    let listed = git.in_time(&args, limit)?;
    Ok(listed.map(|listed| {
        let rows = listed.lines().filter_map(|row| {
            let mut hashes = row.split(' ').map(str::to_string);
            Some((hashes.next()?, hashes.next()))
        });
        rows.collect()
    }))
}

/// As a person reads the ref.
fn read_name(full_name: &str) -> String {
    let short = full_name
        .strip_prefix("refs/remotes/")
        .or_else(|| full_name.strip_prefix("refs/heads/"));
    short.unwrap_or(full_name).to_string()
}

#[derive(Clone, Copy, Default)]
struct Chain {
    length: u64,
    /// Its last commit has no parent, and in a shallow clone none that is there.
    is_to_its_end: bool,
}

/// The commits on the way from `tip` until none of `parents` is left. `counted` keeps what was walked,
/// so that all tips together take a time linear in `parents`.
fn chain_of<'a>(
    tip: &'a str,
    parents: &'a FirstParents,
    counted: &mut HashMap<&'a str, Chain>,
) -> Chain {
    let mut walked = Vec::new();
    let mut next = Some(tip);
    let mut chain = Chain::default();
    while let Some(hash) = next {
        if let Some(known) = counted.get(hash) {
            chain = *known;
            break;
        }
        let Some(parent) = parents.get(hash) else {
            break;
        };
        walked.push(hash);
        next = parent.as_deref();
        chain.is_to_its_end = next.is_none();
    }
    for hash in walked.into_iter().rev() {
        chain.length += 1;
        counted.insert(hash, chain);
    }
    chain
}

/// The first commit past those of `parents`, on the way from `tip`.
fn end_of(tip: &str, parents: &FirstParents) -> Option<String> {
    let mut at = parents.get(tip)?;
    while let Some(parent) = at {
        match parents.get(parent) {
            Some(next) => at = next,
            None => return Some(parent.clone()),
        }
    }
    None
}

fn changed_files(
    git: &Asked<'_>,
    hash: &str,
    default: &BaseLine,
    left: impl Fn() -> Duration,
) -> Option<Count> {
    let shared = ["merge-base", "--end-of-options", &default.reference, hash];
    // Git refuses where there is none.
    let shared = git.in_time(&shared, left()).ok()??;
    let ends = [shared.trim(), hash, "--"];
    let count = |renames: &str| {
        let files = ["diff-tree", "-r", renames, "-z", "--name-only"];
        let args = [&files[..], &["--end-of-options"], &ends].concat();
        git.in_time(&args, left())
    };
    // Git reads two texts to pair a rename, and a partial clone may lack them: a moved file is two then.
    let files = count("-M").or_else(|_| count("--no-renames")).ok()?;
    files.map(|files| Count::of(files.matches('\0').count() as u64))
}
