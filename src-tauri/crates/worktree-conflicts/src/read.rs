//! One read: the branches open in worktrees, every pair of them that shares a file, and each with
//! the base branch, tried by Git's own merge.

use std::collections::HashSet;
use std::ffi::OsString;
use std::path::Path;
use std::time::Instant;

use hardened_git::CommitId;

use crate::branches::{branch_changes, commit_facts};
use crate::detail::Sides;
use crate::git::{in_parallel, Git, GitVersion, Limits};
use crate::kept::{CommitPair, Kept};
use crate::pairs::{belongs_to_base, files_of_pair, order, shared, Branch, Other, Shared};
use crate::payload::{
    CleanPair, ConflictPair, ConflictSide, Conflicts, UntriedPair, UntriedReason,
};
use crate::trial::{try_merge, TrialObjects, Verdict};
use crate::worktrees::{common_folder, present_worktrees, read_folder, Worktree};

/// `merge-tree --write-tree` came with this version.
const OLDEST_GIT: (u32, u32) = (2, 38);
const LISTS_WITH_NUL: (u32, u32) = (2, 36);

/// The branch work is merged into, and the reference it is measured at.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Base {
    pub branch: String,
    pub reference: String,
}

/// An agent program at work in a worktree, by the path Git lists it under.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    pub worktree: String,
    pub tool: String,
}

/// One hardened Git read: what it printed when it exited 0.
pub type TextRead<'a> = dyn Fn(&[&str]) -> Option<String> + 'a;

pub struct Request<'a> {
    /// The top folder of one of the repository's worktrees.
    pub root: &'a Path,
    /// The environment every run starts from.
    pub environment: Vec<(OsString, OsString)>,
    /// An empty folder for the objects of this read's trial merges; the caller removes it.
    pub trial_folder: &'a Path,
    pub find_base: &'a dyn Fn(&TextRead<'_>) -> Option<Base>,
    pub agents: &'a [Agent],
    /// Whether a path names a file that looks like it holds secrets.
    pub holds_secrets: &'a (dyn Fn(&str) -> bool + Sync),
    pub now_ms: i64,
    pub limits: Limits,
}

/// What a read started.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cost {
    pub git_runs: usize,
    pub trial_merges: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    pub conflicts: Conflicts,
    pub cost: Cost,
}

/// Compares the branches. Pairs of commits in `kept` are not tried again; afterwards it holds only
/// the ones this read met.
pub fn read(request: &Request<'_>, kept: &mut Kept) -> Outcome {
    let git = Git::new(
        request.root,
        request.environment.clone(),
        request.limits,
        Instant::now(),
    );
    let name = request.root.file_name().unwrap_or_default();
    let repository = name.to_string_lossy().into_owned();
    let conflicts = match compare(request, &git, kept) {
        Ok(conflicts) => conflicts,
        Err(Stop::OneWorktree) => Conflicts::OneWorktree,
        Err(Stop::OldGit(version)) => Conflicts::OldGit { version },
        Err(Stop::NoBase) if !git.left_a_run_unanswered() => Conflicts::NoBase { repository },
        Err(Stop::NoBase | Stop::Failed) => Conflicts::Failed { repository },
    };
    Outcome {
        conflicts,
        cost: Cost {
            git_runs: git.runs(),
            trial_merges: git.trials(),
        },
    }
}

enum Stop {
    OneWorktree,
    OldGit(String),
    NoBase,
    Failed,
}

fn compare(request: &Request<'_>, git: &Git, kept: &mut Kept) -> Result<Conflicts, Stop> {
    let printed = git.text(&["--version"]).ok_or(Stop::Failed)?;
    let version = GitVersion::parse(&printed).ok_or(Stop::Failed)?;
    let lists_nul = version.is_at_least(LISTS_WITH_NUL.0, LISTS_WITH_NUL.1);
    let worktrees = present_worktrees(git, lists_nul).ok_or(Stop::Failed)?;
    if worktrees.len() < 2 {
        return Err(Stop::OneWorktree);
    }
    if !version.is_at_least(OLDEST_GIT.0, OLDEST_GIT.1) {
        return Err(Stop::OldGit(version.text));
    }
    let base = (request.find_base)(&|args| git.text(args)).ok_or(Stop::NoBase)?;
    let commit = format!("{}^{{commit}}", base.reference);
    let base_head = git
        .text(&["rev-parse", "--verify", "--quiet", &commit])
        .and_then(|printed| CommitId::new(&printed))
        .ok_or(Stop::Failed)?;
    let branches = read_branches(request, git, &base, &base_head, worktrees, kept)?;
    let pairs = every_pair(&branches, &base_head);
    let cut_off = try_pairs(request, git, &pairs, kept)?;
    let of_base = base_side(git, &base, &base_head).ok_or(Stop::Failed)?;
    let rows = rows(request, &of_base, &pairs, kept, &cut_off);
    kept.verdicts
        .retain(|commits, _| pairs.iter().any(|pair| pair.commits == *commits));
    Ok(Conflicts::Read {
        read_at_ms: request.now_ms,
        base: base.branch,
        branches: branches.len(),
        pairs: rows.pairs,
        clean: rows.clean,
        untried: rows.untried,
    })
}

/// The branches with commits of their own, by name.
fn read_branches(
    request: &Request<'_>,
    git: &Git,
    base: &Base,
    base_head: &CommitId,
    worktrees: Vec<Worktree>,
    kept: &mut Kept,
) -> Result<Vec<Branch>, Stop> {
    let common = common_folder(git).ok_or(Stop::Failed)?;
    let candidates: Vec<(Worktree, CommitId)> = worktrees
        .into_iter()
        .filter(|worktree| worktree.branch.as_deref() != Some(base.branch.as_str()))
        .filter_map(|worktree| {
            let head = worktree.head.clone()?;
            Some((worktree, head))
        })
        .collect();
    let known = &kept.branches;
    let read = in_parallel(&candidates, |(worktree, head)| {
        let changes = match known.get(&(base_head.clone(), head.clone())) {
            Some(changes) => changes.clone(),
            None => branch_changes(git, base_head, head)?,
        };
        let folder = if changes.has_own_commits {
            read_folder(git, &worktree.path, &common)
        } else {
            None
        };
        Some((changes, folder))
    });
    let mut branches = Vec::new();
    let mut met = HashSet::new();
    for ((worktree, head), read) in candidates.into_iter().zip(read) {
        let (changes, folder) = read.ok_or(Stop::Failed)?;
        let commits = (base_head.clone(), head.clone());
        met.insert(commits.clone());
        kept.branches.insert(commits, changes.clone());
        if !changes.has_own_commits {
            continue;
        }
        let path = worktree.shown_path();
        let agent = request.agents.iter().find(|agent| agent.worktree == path);
        branches.push(Branch {
            worktree,
            head,
            changes,
            folder,
            agent: agent.map(|agent| agent.tool.clone()),
        });
    }
    kept.branches.retain(|commits, _| met.contains(commits));
    branches.sort_by_key(Branch::key);
    Ok(branches)
}

struct Pair<'a> {
    a: &'a Branch,
    other: Other<'a>,
    commits: CommitPair,
    shared: Shared<'a>,
}

impl Pair<'_> {
    /// The base branch moves with every merge, so it does not say how new a pair is.
    fn newest_ms(&self) -> i64 {
        let a = self.a.changes.committed_at_ms;
        self.branch_b()
            .map_or(a, |b| a.max(b.changes.committed_at_ms))
    }

    fn branch_b(&self) -> Option<&Branch> {
        match self.other {
            Other::Branch(b) => Some(b),
            Other::Base => None,
        }
    }

    fn cannot_be_read(&self) -> bool {
        self.a.folder.is_none() || self.branch_b().is_some_and(|b| b.folder.is_none())
    }
}

/// Every two branches and every branch with the base branch, newest commits first.
fn every_pair<'a>(branches: &'a [Branch], base_head: &CommitId) -> Vec<Pair<'a>> {
    let mut pairs: Vec<Pair<'a>> = Vec::new();
    for (index, a) in branches.iter().enumerate() {
        let others = branches.iter().skip(index + 1).map(Other::Branch);
        for other in others.chain([Other::Base]) {
            let head = match other {
                Other::Branch(b) => &b.head,
                Other::Base => base_head,
            };
            pairs.push(Pair {
                a,
                other,
                commits: (a.head.clone(), head.clone()),
                shared: shared(a, other),
            });
        }
    }
    pairs.sort_by_key(|pair| std::cmp::Reverse(pair.newest_ms()));
    pairs
}

/// Tries the pairs that share a committed file and have no kept verdict, up to the limit, and
/// answers the ones that were cut off: they leave no verdict, so the next read tries them again.
fn try_pairs(
    request: &Request<'_>,
    git: &Git,
    pairs: &[Pair<'_>],
    kept: &mut Kept,
) -> Result<HashSet<CommitPair>, Stop> {
    let mut wanted: Vec<&Pair<'_>> = Vec::new();
    for pair in pairs {
        let is_shared = matches!(pair.shared, Shared::Committed(_)) && !pair.cannot_be_read();
        let is_known = kept.verdicts.contains_key(&pair.commits)
            || wanted.iter().any(|known| known.commits == pair.commits);
        if is_shared && !is_known {
            wanted.push(pair);
        }
    }
    wanted.truncate(request.limits.trials);
    if wanted.is_empty() {
        return Ok(HashSet::new());
    }
    let objects = TrialObjects::new(git, request.trial_folder).ok_or(Stop::Failed)?;
    let verdicts = in_parallel(&wanted, |pair| {
        let sides = Sides {
            a: &pair.commits.0,
            b: &pair.commits.1,
            changes_a: &pair.a.changes.by_branch,
            changes_b: match pair.other {
                Other::Branch(b) => &b.changes.by_branch,
                Other::Base => &pair.a.changes.by_base,
            },
            holds_secrets: request.holds_secrets,
        };
        try_merge(git, &objects, &sides)
    });
    let mut cut_off = HashSet::new();
    for (pair, verdict) in wanted.iter().zip(verdicts) {
        match verdict {
            Ok(verdict) => {
                kept.verdicts.insert(pair.commits.clone(), verdict);
            }
            Err(_) => {
                cut_off.insert(pair.commits.clone());
            }
        }
    }
    Ok(cut_off)
}

fn base_side(git: &Git, base: &Base, head: &CommitId) -> Option<ConflictSide> {
    let (committed_at_ms, short_head) = commit_facts(git, head)?;
    Some(ConflictSide {
        branch: base.branch.clone(),
        path: None,
        head: short_head,
        committed_at_ms,
        agent: None,
        in_progress: false,
        uncommitted_files: 0,
    })
}

#[derive(Default)]
struct Rows {
    pairs: Vec<ConflictPair>,
    clean: Vec<CleanPair>,
    untried: Vec<UntriedPair>,
}

fn rows(
    request: &Request<'_>,
    of_base: &ConflictSide,
    pairs: &[Pair<'_>],
    kept: &Kept,
    cut_off: &HashSet<CommitPair>,
) -> Rows {
    let mut rows = Rows::default();
    for pair in pairs {
        let a = pair.a;
        let (b_name, b_key) = match pair.other {
            Other::Branch(b) => (b.name(), b.key()),
            Other::Base => (of_base.branch.clone(), of_base.branch.clone()),
        };
        // No branch name holds `..`, so the two names cannot run together.
        let id = format!("{}...{b_key}", a.key());
        let untried = |files: &[&Vec<u8>], reason, branch| UntriedPair {
            id: id.clone(),
            a: a.name(),
            b: b_name.clone(),
            files: shown(files),
            reason,
            branch,
        };
        let clean = |files: &[&Vec<u8>]| CleanPair {
            id: id.clone(),
            a: a.name(),
            b: b_name.clone(),
            files: shown(files),
        };
        let files = match &pair.shared {
            _ if pair.cannot_be_read() => {
                let files = match &pair.shared {
                    Shared::Nothing => &[][..],
                    Shared::Committed(files) | Shared::Uncommitted(files, _) => files,
                };
                rows.untried
                    .push(untried(files, UntriedReason::Failed, None));
                continue;
            }
            Shared::Nothing => continue,
            Shared::Uncommitted(files, branch) => {
                let reason = UntriedReason::Uncommitted;
                rows.untried
                    .push(untried(files, reason, Some(branch.clone())));
                continue;
            }
            Shared::Committed(files) => files,
        };
        let stopped_on = match kept.verdicts.get(&pair.commits) {
            None => {
                let reason = if cut_off.contains(&pair.commits) {
                    UntriedReason::Failed
                } else {
                    UntriedReason::Limit
                };
                rows.untried.push(untried(files, reason, None));
                continue;
            }
            Some(Verdict::Failed) => {
                rows.untried
                    .push(untried(files, UntriedReason::Failed, None));
                continue;
            }
            Some(Verdict::Clean) => {
                rows.clean.push(clean(files));
                continue;
            }
            Some(Verdict::Collides(stopped_on)) => stopped_on,
        };
        let told_here: Vec<_> = stopped_on
            .iter()
            .filter(|file| match pair.other {
                Other::Branch(b) => !belongs_to_base(a, b, &file.path),
                Other::Base => true,
            })
            .collect();
        if told_here.is_empty() {
            rows.clean.push(clean(files));
            continue;
        }
        let names = files_of_pair(files, &told_here);
        let b = match pair.other {
            Other::Branch(b) => b.side(&names),
            Other::Base => of_base.clone(),
        };
        let quiet = [Some(a), pair.branch_b()]
            .into_iter()
            .flatten()
            .filter(|branch| branch.is_quiet(request.now_ms))
            .map(Branch::name)
            .collect();
        rows.pairs.push(ConflictPair {
            id,
            a: a.side(&names),
            b,
            b_is_base: matches!(pair.other, Other::Base),
            quiet,
            files: told_here.iter().map(|file| file.shown.clone()).collect(),
        });
    }
    order(&mut rows.pairs);
    rows
}

fn shown(paths: &[&Vec<u8>]) -> Vec<String> {
    paths
        .iter()
        .map(|path| String::from_utf8_lossy(path).into_owned())
        .collect()
}
