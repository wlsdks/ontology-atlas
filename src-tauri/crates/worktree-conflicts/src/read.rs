//! One read: the branches open in worktrees, every pair of them and each with the base branch, tried
//! by Git's own merge. Git can stop on two branches that changed no file in common (a moved folder
//! and a new file in it, a file and a folder of one name), so only its answer rules a pair out.

use std::collections::{BTreeSet, HashSet};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::Instant;

use confined_files::real_path;
use hardened_git::CommitId;

use crate::branches::{branch_changes, commit_facts};
use crate::detail::{NamedFile, Sides};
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
        &for_git(request.root),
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

/// `folder` as Git takes it. Windows spells a real path `\\?\C:\...`, and Git started in one or
/// handed one answers with folders it then cannot open, so no collision would be found.
fn for_git(folder: &Path) -> PathBuf {
    real_path(folder).unwrap_or_else(|_| folder.to_path_buf())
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
    let of_base = base_side(git, &base, &base_head).ok_or(Stop::Failed)?;
    let pairs = every_pair(&branches, &base, &base_head);
    try_pairs(request, git, &pairs, kept)?;
    let rows = rows(request, &of_base, &base_head, &pairs, kept);
    let met: HashSet<&CommitPair> = pairs.iter().map(|pair| &pair.commits).collect();
    kept.verdicts.retain(|commits, _| met.contains(commits));
    let waits = |id: &String| rows.untried.iter().any(|row| row.id == *id);
    kept.colliding.retain(waits);
    let colliding = rows.pairs.iter().map(|pair| pair.id.clone());
    kept.colliding.extend(colliding);
    Ok(Conflicts::Read {
        read_at_ms: request.now_ms,
        base: base.branch,
        branches: branches.len(),
        compared: rows.compared.into_iter().collect(),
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
    id: String,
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

    fn is_merged_already(&self) -> bool {
        matches!(self.other, Other::Base) && self.a.changes.has_the_base
    }

    fn cannot_be_read(&self) -> bool {
        self.a.folder.is_none() || self.branch_b().is_some_and(|b| b.folder.is_none())
    }
}

/// Every two branches and every branch with the base branch, newest commits first.
fn every_pair<'a>(branches: &'a [Branch], base: &Base, base_head: &CommitId) -> Vec<Pair<'a>> {
    let mut pairs: Vec<Pair<'a>> = Vec::new();
    for (index, a) in branches.iter().enumerate() {
        let others = branches.iter().skip(index + 1).map(Other::Branch);
        for other in others.chain([Other::Base]) {
            let (key, head) = match other {
                Other::Branch(b) => (b.key(), &b.head),
                Other::Base => (base.branch.clone(), base_head),
            };
            pairs.push(Pair {
                // No branch name holds `..`, so the two names cannot run together.
                id: format!("{}...{key}", a.key()),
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

/// Tries the pairs without a kept verdict, up to the limit: first the ones last seen to collide, so
/// a new commit does not lose them, then the ones that share a file, with the base branch before the
/// others, whose rows then do not repeat it. A pair the limit or the read's time leaves out gets no
/// verdict, so the next read goes on with it.
fn try_pairs(
    request: &Request<'_>,
    git: &Git,
    pairs: &[Pair<'_>],
    kept: &mut Kept,
) -> Result<(), Stop> {
    let mut met = HashSet::new();
    let mut wanted: Vec<&Pair<'_>> = pairs
        .iter()
        .filter(|pair| !pair.cannot_be_read() && !pair.is_merged_already())
        .filter(|pair| !kept.verdicts.contains_key(&pair.commits) && met.insert(&pair.commits))
        .collect();
    wanted.sort_by_key(|pair| {
        if kept.colliding.contains(&pair.id) {
            0
        } else if !matches!(pair.shared, Shared::Committed(_)) {
            3
        } else if matches!(pair.other, Other::Base) {
            1
        } else {
            2
        }
    });
    wanted.truncate(request.limits.trials);
    if wanted.is_empty() {
        return Ok(());
    }
    let objects = TrialObjects::new(git, &for_git(request.trial_folder)).ok_or(Stop::Failed)?;
    let verdicts = in_parallel(&wanted, |pair| {
        let sides = Sides {
            a: &pair.commits.0,
            b: &pair.commits.1,
            holds_secrets: request.holds_secrets,
        };
        match try_merge(git, &objects, &sides) {
            Ok(verdict) => Some(verdict),
            Err(_) if git.is_out_of_time() => None,
            Err(_) => Some(Verdict::Failed),
        }
    });
    for (pair, verdict) in wanted.iter().zip(verdicts) {
        if let Some(verdict) = verdict {
            kept.verdicts.insert(pair.commits.clone(), verdict);
        }
    }
    Ok(())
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
    compared: BTreeSet<String>,
    pairs: Vec<ConflictPair>,
    clean: Vec<CleanPair>,
    untried: Vec<UntriedPair>,
}

/// What one pair's commits, folders and trial merge say about it.
enum Found<'a> {
    Collides(Vec<&'a NamedFile>),
    Clean,
    Untried(UntriedReason, Option<String>),
}

fn found<'a>(pair: &Pair<'_>, base_head: &CommitId, kept: &'a Kept) -> Found<'a> {
    if pair.cannot_be_read() {
        return Found::Untried(UntriedReason::Failed, None);
    }
    let a = pair.a;
    let told_here = |file: &&NamedFile| {
        let Other::Branch(b) = pair.other else {
            return true;
        };
        let stops_at_base = |branch: &Branch| {
            let commits = (branch.head.clone(), base_head.clone());
            let verdict = kept.verdicts.get(&commits);
            matches!(verdict, Some(Verdict::Collides(files)) if files.iter().any(|it| it.path == file.path))
        };
        !belongs_to_base(a, b, &file.path, &stops_at_base)
    };
    match kept.verdicts.get(&pair.commits) {
        Some(Verdict::Failed) => return Found::Untried(UntriedReason::Failed, None),
        Some(Verdict::Collides(files)) => {
            let files: Vec<_> = files.iter().filter(told_here).collect();
            if !files.is_empty() {
                return Found::Collides(files);
            }
        }
        Some(Verdict::Clean) => {}
        None if pair.is_merged_already() => {}
        None => {
            if !matches!(pair.shared, Shared::Uncommitted(..)) {
                return Found::Untried(UntriedReason::Limit, None);
            }
        }
    }
    match &pair.shared {
        Shared::Uncommitted(_, branch) => {
            Found::Untried(UntriedReason::Uncommitted, Some(branch.clone()))
        }
        _ => Found::Clean,
    }
}

fn rows(
    request: &Request<'_>,
    of_base: &ConflictSide,
    base_head: &CommitId,
    pairs: &[Pair<'_>],
    kept: &Kept,
) -> Rows {
    let mut rows = Rows::default();
    for pair in pairs {
        let a = pair.a;
        let id = pair.id.clone();
        let b_name = || match pair.other {
            Other::Branch(b) => b.name(),
            Other::Base => of_base.branch.clone(),
        };
        let files = match &pair.shared {
            Shared::Nothing => &[][..],
            Shared::Committed(files) | Shared::Uncommitted(files, _) => files,
        };
        let told = match found(pair, base_head, kept) {
            Found::Untried(reason, branch) => {
                rows.untried.push(UntriedPair {
                    id,
                    a: a.name(),
                    b: b_name(),
                    files: shown(files),
                    reason,
                    branch,
                });
                continue;
            }
            Found::Clean => {
                rows.compared.extend([a.name(), b_name()]);
                if !files.is_empty() {
                    rows.clean.push(CleanPair {
                        id,
                        a: a.name(),
                        b: b_name(),
                        files: shown(files),
                    });
                }
                continue;
            }
            Found::Collides(told) => told,
        };
        rows.compared.extend([a.name(), b_name()]);
        let names = files_of_pair(files, &told);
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
            files: told.iter().map(|file| file.shown.clone()).collect(),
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
