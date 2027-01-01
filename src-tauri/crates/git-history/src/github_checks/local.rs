//! What this computer's Git says beside GitHub's answer. It asks no remote.

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use atlas_contract::coded_error::coded;
use atlas_contract::{Count, Moment};

use super::answers::{CheckedBranch, Deployments, LONGEST_TITLE, Runs};
use super::origin::origin_at;
use super::shown::{
    BranchChecks, CheckCounts, CheckState, DeployedEnvironment, GithubDeployments, GithubLimit,
    GithubLine, GithubOrigin, GithubRuns, LineCommit,
};
use super::shown_text::shown_text;
use crate::base_line::base_line;
use crate::repository_refs::Asked;
use crate::runner::run_git_with_input;

const LINE_COMMITS: &str = "--max-count=36";
const SHORT_HASH: usize = 8;
/// Of one count: a branch that takes longer is told without it.
const COUNTING_LIMIT: Duration = Duration::from_secs(2);

/// Origin's default branch as of the last fetch.
pub(super) struct DefaultBranch {
    name: String,
    reference: String,
    is_fetched: bool,
}

pub(super) fn origin(git: &Asked<'_>) -> Result<GithubOrigin, String> {
    let told = git.answer(&["remote", "get-url", "origin"], None)?;
    let first = told
        .as_deref()
        .and_then(|addresses| addresses.lines().next());
    Ok(first.map_or(GithubOrigin::None, origin_at))
}

impl DefaultBranch {
    pub(super) fn read(git: &Asked<'_>) -> Option<Self> {
        let ask = |args: &[&str]| git.answer(args, None).ok().flatten();
        let line = base_line(&ask)?;
        let remote = format!("refs/remotes/origin/{}", line.branch);
        let is_fetched = ask(&["rev-parse", "--verify", "--quiet", &remote]).is_some();
        Some(Self {
            name: line.branch,
            is_fetched,
            reference: if is_fetched { remote } else { line.reference },
        })
    }

    pub(super) fn line(&self, git: &Asked<'_>) -> Result<GithubLine, String> {
        let log = [
            "log",
            "--encoding=UTF-8",
            "--first-parent",
            LINE_COMMITS,
            "--format=tformat:%H%x00%ct%x00%s",
            "--end-of-options",
            &self.reference,
            "--",
        ];
        let rows = git.printed(&log)?;
        let commits = rows.lines().filter_map(|row| {
            let mut parts = row.splitn(3, '\0');
            let (hash, seconds, title) = (parts.next()?, parts.next()?, parts.next()?);
            Some(LineCommit {
                hash: hash.into(),
                short_hash: short(hash),
                title: shown_text(title, LONGEST_TITLE),
                at: Moment::at_epoch_ms(seconds.parse::<i64>().ok()?.checked_mul(1_000)?)?,
            })
        });
        Ok(GithubLine {
            branch: shown_text(&self.name, LONGEST_TITLE),
            commits: commits.collect(),
        })
    }

    /// Its commits that `origin` is known to hold.
    pub(super) fn fetched(&self, git: &Asked<'_>) -> Vec<LineCommit> {
        let line = self.is_fetched.then(|| self.line(git));
        line.and_then(Result::ok)
            .map_or_default(|line| line.commits)
    }

    /// The commits after `hash` by first parent; `None` where the branch does not hold it.
    fn after(&self, git: &Asked<'_>, hash: &str) -> Result<Option<Count>, String> {
        let is_held = ["merge-base", "--is-ancestor", hash, &self.reference];
        if git.answer(&is_held, None)?.is_none() {
            return Ok(None);
        }
        let without = format!("^{hash}");
        let count = [
            "rev-list",
            "--count",
            "--first-parent",
            "--end-of-options",
            &self.reference,
            &without,
            "--",
        ];
        Ok(git.printed(&count)?.trim().parse().ok().map(Count::of))
    }
}

fn short(hash: &str) -> String {
    hash.chars().take(SHORT_HASH).collect()
}

/// Those of `hashes` that are commits on this computer.
fn on_this_computer<'a>(
    git: &Asked<'_>,
    hashes: impl Iterator<Item = &'a str>,
) -> Result<HashSet<String>, String> {
    let asked: String = hashes.flat_map(|hash| [hash, "\n"]).collect();
    let told = run_git_with_input(
        git.repo_root,
        &["cat-file", "--batch-check=%(objectname) %(objecttype)"],
        asked.as_bytes(),
    )?;
    if !told.success() {
        return Err(coded("git-command-failed", "cat-file"));
    }
    let told = String::from_utf8_lossy(&told.stdout);
    let commits = told.lines().filter_map(|row| row.strip_suffix(" commit"));
    Ok(commits.map(str::to_string).collect())
}

#[derive(Default)]
struct OwnNames {
    /// The newest commit of each local branch.
    tips: HashMap<String, String>,
    fetched: HashSet<String>,
    tags: HashSet<String>,
}

impl OwnNames {
    fn read(git: &Asked<'_>) -> Result<Self, String> {
        let rows = git.printed(&[
            "for-each-ref",
            "--format=%(objectname) %(refname)",
            "refs/heads",
            "refs/remotes/origin",
            "refs/tags",
        ])?;
        let mut names = Self::default();
        for (hash, name) in rows.lines().filter_map(|row| row.split_once(' ')) {
            if let Some(branch) = name.strip_prefix("refs/heads/") {
                names.tips.insert(branch.into(), hash.into());
            } else if let Some(branch) = name.strip_prefix("refs/remotes/origin/") {
                names.fetched.insert(branch.into());
            } else if let Some(tag) = name.strip_prefix("refs/tags/") {
                names.tags.insert(tag.into());
            }
        }
        Ok(names)
    }

    /// GitHub calls the tag a run was started for its branch.
    fn is_only_a_tag(&self, name: &str) -> bool {
        self.tags.contains(name) && !self.tips.contains_key(name) && !self.fetched.contains(name)
    }
}

/// Some workflows run for a pull request's own ref, which GitHub calls their branch.
fn is_pull_request_ref(name: &str) -> bool {
    name.starts_with("refs/pull/")
}

pub(super) fn runs_here(
    git: &Asked<'_>,
    runs: &Runs,
    default: Option<&DefaultBranch>,
    limit: Option<GithubLimit>,
) -> Result<GithubRuns, String> {
    let names = OwnNames::read(git)?;
    let hashes = runs.branches.iter().map(|branch| branch.hash.as_str());
    let here = on_this_computer(git, hashes)?;
    let on_a_branch: HashSet<&str> = runs
        .branches
        .iter()
        .filter(|branch| !is_pull_request_ref(&branch.name))
        .map(|branch| branch.hash.as_str())
        .collect();
    let mut branches: Vec<BranchChecks> = runs
        .branches
        .iter()
        .filter(|branch| branch.owner.is_some() || !names.is_only_a_tag(&branch.name))
        .filter(|branch| {
            !(is_pull_request_ref(&branch.name) && on_a_branch.contains(branch.hash.as_str()))
        })
        .filter_map(|branch| told(git, runs, branch, &names, &here))
        .filter(|row| {
            let is_default = row.owner.is_none() && default.is_some_and(|own| own.name == row.name);
            !(is_default && row.state == CheckState::Passed)
        })
        .collect();
    branches.sort_by(|a, b| {
        a.state
            .cmp(&b.state)
            .then_with(|| b.started_at.cmp(&a.started_at))
    });
    let counted = |state| {
        Count::of(
            branches
                .iter()
                .filter(|branch| branch.state == state)
                .count() as u64,
        )
    };
    Ok(GithubRuns {
        asked_at: runs.asked_at,
        oldest_run_at: runs.oldest_run_at,
        commits: runs.commits.clone(),
        partly_seen: runs.partly_seen.clone(),
        without_run: runs.without_run.clone(),
        counts: CheckCounts {
            waiting: counted(CheckState::Waiting),
            failed: counted(CheckState::Failed),
            running: counted(CheckState::Running),
        },
        branches,
        limit,
    })
}

fn told(
    git: &Asked<'_>,
    runs: &Runs,
    branch: &CheckedBranch,
    names: &OwnNames,
    here: &HashSet<String>,
) -> Option<BranchChecks> {
    let checks = runs.commits.get(&branch.hash);
    if checks.is_none() && !runs.partly_seen.contains(&branch.hash) {
        return None;
    }
    let state = checks.map_or(CheckState::Unknown, |checks| checks.state);
    let seen = checks.map_or(&[][..], |checks| &checks.runs[..]);
    let on_this_computer = here.contains(&branch.hash);
    let tip = names
        .tips
        .get(&branch.name)
        .filter(|_| branch.owner.is_none() && on_this_computer);
    let passed = seen.iter().filter(|run| run.state == CheckState::Passed);
    let passed = Count::of(passed.count() as u64);
    let mut workflows: Vec<String> = Vec::new();
    for run in seen.iter().filter(|run| run.state == state) {
        if !workflows.contains(&run.workflow) {
            workflows.push(run.workflow.clone());
        }
    }
    Some(BranchChecks {
        name: shown_text(&branch.name, LONGEST_TITLE),
        owner: branch.owner.clone(),
        state,
        github_word: checks.and_then(|checks| checks.github_word.clone()),
        hash: branch.hash.clone(),
        short_hash: short(&branch.hash),
        title: branch.title.clone(),
        on_this_computer,
        newer_here: tip.and_then(|tip| commits_past(git, tip, &branch.hash)),
        workflows,
        other_passed: if state == CheckState::Passed {
            Count::default()
        } else {
            passed
        },
        passed,
        started_at: branch.started_at,
    })
}

fn commits_past(git: &Asked<'_>, tip: &str, checked: &str) -> Option<Count> {
    if tip == checked {
        return Some(Count::default());
    }
    let without = format!("^{checked}");
    let count = [
        "rev-list",
        "--count",
        "--end-of-options",
        tip,
        &without,
        "--",
    ];
    let told = git.answer(&count, Some(COUNTING_LIMIT)).ok()??;
    told.trim().parse().ok().map(Count::of)
}

pub(super) fn deployments_here(
    git: &Asked<'_>,
    deployments: &Deployments,
    default: Option<&DefaultBranch>,
) -> Result<GithubDeployments, String> {
    let sent = &deployments.environments;
    let here = on_this_computer(git, sent.iter().map(|sent| sent.hash.as_str()))?;
    let mut environments = Vec::new();
    for sent in sent {
        let on_this_computer = here.contains(&sent.hash);
        let behind = match default {
            Some(branch) if on_this_computer => branch.after(git, &sent.hash)?,
            _ => None,
        };
        environments.push(DeployedEnvironment {
            id: sent.id.clone(),
            name: sent.name.clone(),
            hash: sent.hash.clone(),
            sent_at: sent.sent_at,
            behind,
            on_branch: behind.is_some(),
            on_this_computer,
            arrival: sent.arrival.clone(),
        });
    }
    Ok(GithubDeployments {
        asked_at: deployments.asked_at,
        more: Count::of(deployments.more as u64),
        is_cut: deployments.is_cut,
        environments,
    })
}
