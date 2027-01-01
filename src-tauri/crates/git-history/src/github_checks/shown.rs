//! What the GitHub place of Git shows.

use std::collections::BTreeMap;

use atlas_contract::{Count, Moment, wire};

use super::shown_text::shown_text;

/// Gravest first, so the least of several is what a commit is told by.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum CheckState {
    Waiting,
    Failed,
    Running,
    Queued,
    Cancelled,
    /// GitHub used a word this version does not know. Never drawn as passed.
    Unrecognized,
    /// Of a branch alone: an earlier run of its newest commit may have failed out of sight.
    Unknown,
    Passed,
    Skipped,
}

const LONGEST_WORD: usize = 40;

impl CheckState {
    /// With GitHub's own word where it is none that this version knows.
    pub(super) fn reported(status: &str, conclusion: Option<&str>) -> (Self, Option<String>) {
        let word = conclusion
            .filter(|_| status == "completed")
            .unwrap_or(status);
        let state = match word {
            "waiting" | "action_required" => Self::Waiting,
            "failure" | "timed_out" | "startup_failure" => Self::Failed,
            "in_progress" => Self::Running,
            "queued" | "requested" | "pending" => Self::Queued,
            "cancelled" | "stale" => Self::Cancelled,
            "success" => Self::Passed,
            "skipped" | "neutral" => Self::Skipped,
            _ => return (Self::Unrecognized, Some(shown_text(word, LONGEST_WORD))),
        };
        (state, None)
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GithubOrigin {
    Github {
        /// `owner/name`.
        repository: String,
    },
    /// A host without a dot, which is a name from the person's own SSH settings, or github.com with an
    /// address that names no repository.
    Unclear {
        host: String,
    },
    Other {
        host: String,
    },
    /// No remote of that name, or one that is a folder.
    None,
}

/// Without a sign-in GitHub counts for the internet address, not for a repository.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubLimit {
    pub(super) left: Count,
    pub(super) resets_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum GithubFailure {
    /// Until the time GitHub gave, or for a minute where it gave none.
    Limited {
        resets_at: Option<Moment>,
    },
    /// Private, moved or not there: without a sign-in GitHub does not say which.
    NotFound,
    Unreachable,
    /// GitHub answered something that is no such answer, or the asked id is none of the last answer's.
    Unreadable,
    NotGithub,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LineCommit {
    pub(super) hash: String,
    pub(super) short_hash: String,
    pub(super) title: String,
    pub(super) at: Moment,
}

/// The last commits of origin's default branch by first parent, as of the last fetch.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubLine {
    pub(super) branch: String,
    /// Newest first, at most 36.
    pub(super) commits: Vec<LineCommit>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct RunId(pub(super) String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CheckRun {
    pub(super) id: RunId,
    pub(super) workflow: String,
    pub(super) state: CheckState,
    /// GitHub's own word where the state is `unrecognized`, else `null`.
    pub(super) github_word: Option<String>,
    pub(super) started_at: Option<Moment>,
    /// `null` while it has not ended.
    pub(super) ended_at: Option<Moment>,
    /// `null` where the address is none of this repository on github.com.
    pub(super) url: Option<String>,
}

/// The newest run of each workflow for one commit, gravest first.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CommitChecks {
    /// That of its gravest run.
    pub(super) state: CheckState,
    pub(super) github_word: Option<String>,
    pub(super) runs: Vec<CheckRun>,
}

/// A branch by the commit of its newest run.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchChecks {
    pub(super) name: String,
    /// Of a fork; `null` for a branch of this repository.
    pub(super) owner: Option<String>,
    pub(super) state: CheckState,
    pub(super) github_word: Option<String>,
    pub(super) hash: String,
    pub(super) short_hash: String,
    pub(super) title: Option<String>,
    pub(super) on_this_computer: bool,
    /// The commits of the local branch of that name that the checked commit lacks. `null` where there is
    /// no such branch, where the commit is not on this computer and for a fork.
    pub(super) newer_here: Option<Count>,
    /// The workflows in the state of the row.
    pub(super) workflows: Vec<String>,
    /// Those that passed beside `workflows`; 0 where the row itself passed.
    pub(super) other_passed: Count,
    /// Every workflow that passed.
    pub(super) passed: Count,
    pub(super) started_at: Option<Moment>,
}

/// Of the branches, not of the runs.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CheckCounts {
    pub(super) waiting: Count,
    pub(super) failed: Count,
    pub(super) running: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubRuns {
    pub(super) asked_at: Moment,
    /// What GitHub ran for an older commit is not known. `null` where the answer holds every run.
    pub(super) oldest_run_at: Option<Moment>,
    /// By the whole hash. A commit that is neither here nor in `without_run` is not known: it may be
    /// older than the answer reaches, or pushed after it.
    pub(super) commits: BTreeMap<String, CommitChecks>,
    /// Commits older than `oldest_run_at` whose later runs passed: an earlier one may have failed, so they
    /// are drawn as not known.
    pub(super) partly_seen: Vec<String>,
    /// Those of the line that GitHub had when it was asked, and ran nothing for.
    pub(super) without_run: Vec<String>,
    /// Gravest first, and newest first among the same. The default branch is left out where
    /// it passed, and stands here as `unknown` where that is in doubt.
    pub(super) branches: Vec<BranchChecks>,
    pub(super) counts: CheckCounts,
    pub(super) limit: Option<GithubLimit>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct JobStep {
    /// Its place among the steps, from 1.
    pub(super) number: u32,
    pub(super) name: String,
    pub(super) started_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CheckJob {
    pub(super) name: String,
    pub(super) state: CheckState,
    pub(super) github_word: Option<String>,
    pub(super) queued_at: Option<Moment>,
    pub(super) started_at: Option<Moment>,
    pub(super) ended_at: Option<Moment>,
    pub(super) url: Option<String>,
    /// How many it has.
    pub(super) steps: u32,
    /// The one that failed, or the one that runs.
    pub(super) step: Option<JobStep>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubRunJobs {
    pub(super) asked_at: Moment,
    pub(super) started_at: Option<Moment>,
    pub(super) ended_at: Option<Moment>,
    pub(super) jobs_total: Count,
    /// At most 100: failed, waiting, running, cancelled, passed, queued, then skipped.
    pub(super) jobs: Vec<CheckJob>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(crate) struct DeploymentId(pub(super) String);

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ArrivalState {
    Success,
    Failure,
    Pending,
    Inactive,
    Unrecognized,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DeploymentArrival {
    pub(super) asked_at: Moment,
    pub(super) state: ArrivalState,
    /// When GitHub was told so; `null` where nothing was told yet.
    pub(super) at: Option<Moment>,
}

/// Where the newest deployment of an environment was sent, which does not say that it arrived.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DeployedEnvironment {
    pub(super) id: DeploymentId,
    pub(super) name: String,
    pub(super) hash: String,
    pub(super) sent_at: Moment,
    /// The commits of the line after the deployed one, by first parent. `null` unless `on_branch`.
    pub(super) behind: Option<Count>,
    pub(super) on_branch: bool,
    /// Where it is not, whether the branch holds it is not known.
    pub(super) on_this_computer: bool,
    /// `null` until it was asked.
    pub(super) arrival: Option<DeploymentArrival>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubDeployments {
    pub(super) asked_at: Moment,
    /// The environments past those listed; at least so many where `is_cut`.
    pub(super) more: Count,
    /// GitHub has more deployments than it gave, so one that is not listed is no "never deployed".
    pub(super) is_cut: bool,
    /// At most three: production first, then the newest deployment first.
    pub(super) environments: Vec<DeployedEnvironment>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GithubPlace {
    pub(super) origin: GithubOrigin,
    /// `null` outside a repository, before the first commit and without a default branch: the one
    /// `origin/HEAD` names, else `main`, else `master`.
    pub(super) line: Option<GithubLine>,
    /// The last answer since Atlas started.
    pub(super) answer: Option<GithubRuns>,
    pub(super) deployments: Option<GithubDeployments>,
    /// `null` before the first answer and once GitHub counts anew.
    pub(super) limit: Option<GithubLimit>,
    /// A person switched on that Atlas asks by itself while the page shows this repository.
    pub(super) is_followed: bool,
}
