//! What a branch holds past the default branch, and where it left it.

use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use atlas_contract::coded_error::coded;
use atlas_contract::{Budget, Count, wire};
use granted_vault::GrantedVault;
use shown_changes::held_files::RefNames;

use super::{Asked, ListedNames, MOST_NAMED, excluding, refused};
use crate::base_line::{BaseLine, base_line, is_integration_name};
use crate::repo::{find_repo_root, valid_hash};

/// The commits that some tips hold and the default branch does not.
struct Past {
    places: HashMap<String, usize>,
    commits: Vec<PastCommit>,
}

struct PastCommit {
    /// Those of its parents that are among them too.
    parents: Vec<usize>,
    first_parent: Option<String>,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct PastDefault {
    /// As `repository_refs` lists it, where it is here.
    default_branch: String,
    /// What its numbers are measured against: `origin/main`, or `main` for the local one.
    against: String,
    /// By the name of each local branch that `repository_refs` lists, but the default one: every commit
    /// it holds that the default branch does not, as `git rev-list --count` tells it. `null` where that
    /// took too long, and for one branch where a shallow clone ends before the default branch.
    commits: Option<BTreeMap<String, Option<Count>>>,
    /// Those of them a person most likely keeps though the default branch has all their commits: a
    /// long-lived name such as `develop`, one on the newest commit of `against`, which was most likely
    /// just made, and two that share a file.
    likely_kept: Vec<String>,
}

/// Every number is `null` where Git took too long to count, and where a shallow clone lacks commits it
/// would have to count.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct RefFork {
    default_branch: String,
    /// As in `PastDefault`.
    against: String,
    /// The first commit along first parents that the default branch holds, where a list of the ref's
    /// history leaves its own commits. `null` where it holds all of them, where the two share none and
    /// where that is not known.
    hash: Option<String>,
    /// Every commit that the ref holds and the default branch does not, those its merges brought too:
    /// not the rows before `hash`.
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
        "--sort=-creatordate",
        "--format=%(HEAD)%(objectname) %(refname)",
    ];
    let ListedNames {
        rows: names,
        broken,
    } = git.names(&names, &["refs/heads"])?;
    // `--branches` names them without their folder.
    let broken = broken
        .iter()
        .filter_map(|name| name.strip_prefix("refs/heads/"));
    let left_out = excluding(broken);
    let tips: Vec<&str> = left_out
        .iter()
        .map(String::as_str)
        .chain(["--branches"])
        .collect();
    let is_shallow = git.is_shallow()?;
    let counting = Budget::of(limit);
    let past = Past::read(&git, &tips, &default, limit)?;
    let mut rows: Vec<&str> = names.lines().collect();
    rows.sort_by_key(|row| !row.starts_with('*'));
    let listed: Vec<(&str, &str)> = (rows.into_iter())
        .filter_map(|row| {
            let (tip, name) = row.get(1..)?.split_once(' ')?;
            Some((tip, name.strip_prefix("refs/heads/")?))
        })
        .collect();
    let compared = RefNames::of(&repo_root);
    let mut by_form: HashMap<String, Vec<&str>> = HashMap::new();
    for (_, name) in &listed {
        by_form.entry(compared.form(name)).or_default().push(name);
    }
    let default_branch = match by_form
        .get(&compared.form(&default.branch))
        .map(Vec::as_slice)
    {
        Some([only]) => (*only).to_string(),
        _ => default.branch.clone(),
    };
    let others: Vec<(&str, &str)> = (listed.into_iter())
        .take(MOST_NAMED)
        .filter(|(_, name)| *name != default_branch)
        .collect();
    let is_likely_kept = |(tip, name): &&(&str, &str)| {
        is_integration_name(&name.to_ascii_lowercase())
            || default.tip() == Some(tip)
            || by_form
                .get(&compared.form(name))
                .is_some_and(|all| all.len() > 1)
    };
    let likely_kept = others.iter().filter(is_likely_kept);
    let mut likely_kept: Vec<String> = likely_kept.map(|(_, name)| (*name).to_string()).collect();
    likely_kept.sort_unstable();
    Ok(Measured::FromDefault(PastDefault {
        likely_kept,
        commits: past.and_then(|past| {
            (others.iter())
                .map(|(tip, name)| {
                    counting.left().ok()?;
                    let held = past.held_by(tip);
                    let is_known = !(is_shallow && held.reaches_a_first_commit);
                    Some((name.to_string(), is_known.then(|| Count::of(held.count))))
                })
                .collect()
        }),
        against: read_name(&default.reference),
        default_branch,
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
    let past = Past::read(&git, &["--end-of-options", &commit], &default, left())?;
    let end = past.as_ref().map(|past| past.end_of(hash));
    let held = past.map(|past| past.held_by(hash));
    let behind = [
        "rev-list",
        "--count",
        "--end-of-options",
        &default.reference,
        &format!("^{hash}"),
        "--",
    ];
    Ok(Measured::FromDefault(RefFork {
        hash: end.flatten(),
        commits: held
            .filter(|held| !(is_shallow && held.reaches_a_first_commit))
            .map(|held| Count::of(held.count)),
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

pub(super) fn default_branch(git: &Asked<'_>) -> Option<BaseLine> {
    base_line(&|args: &[&str]| git.answer(args, None).ok().flatten())
}

/// As a person reads the ref.
pub(crate) fn read_name(full_name: &str) -> String {
    let short = full_name
        .strip_prefix("refs/remotes/")
        .or_else(|| full_name.strip_prefix("refs/heads/"));
    short.unwrap_or(full_name).to_string()
}

struct Held {
    count: u64,
    /// One of them has no parent, and in a shallow clone none that is there.
    reaches_a_first_commit: bool,
}

impl Past {
    /// `None` where Git took longer than `limit`.
    fn read(
        git: &Asked<'_>,
        tips: &[&str],
        default: &BaseLine,
        limit: Duration,
    ) -> Result<Option<Self>, String> {
        let not_default = format!("^{}", default.reference);
        let args = [&["rev-list", "--parents"], tips, &[&not_default, "--"]].concat();
        Ok(git.in_time(&args, limit)?.map(|listed| Self::of(&listed)))
    }

    /// `listed` holds a line for each commit: its hash, then its parents'.
    fn of(listed: &str) -> Self {
        let hashes = |row: &str| row.split_whitespace().next().map(str::to_string);
        let places: HashMap<String, usize> = (listed.lines().filter_map(hashes))
            .enumerate()
            .map(|(at, hash)| (hash, at))
            .collect();
        let commit = |row: &str| {
            let parents = || row.split_whitespace().skip(1);
            PastCommit {
                parents: parents().filter_map(|of| places.get(of).copied()).collect(),
                first_parent: parents().next().map(str::to_string),
            }
        };
        Self {
            commits: listed.lines().map(commit).collect(),
            places,
        }
    }

    /// What `tip` holds of them, in a walk linear in that.
    fn held_by(&self, tip: &str) -> Held {
        let mut held = Held {
            count: 0,
            reaches_a_first_commit: false,
        };
        let mut is_seen = vec![false; self.commits.len()];
        let mut open: Vec<usize> = self.places.get(tip).copied().into_iter().collect();
        while let Some(at) = open.pop() {
            let (Some(commit), Some(is_seen)) = (self.commits.get(at), is_seen.get_mut(at)) else {
                continue;
            };
            if std::mem::replace(is_seen, true) {
                continue;
            }
            held.count += 1;
            held.reaches_a_first_commit |= commit.first_parent.is_none();
            open.extend(&commit.parents);
        }
        held
    }

    /// The first commit that is not one of them, on the way from `tip` along first parents.
    fn end_of(&self, tip: &str) -> Option<String> {
        let mut at = *self.places.get(tip)?;
        loop {
            let parent = self.commits.get(at)?.first_parent.as_ref()?;
            match self.places.get(parent) {
                Some(next) => at = *next,
                None => return Some(parent.clone()),
            }
        }
    }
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
