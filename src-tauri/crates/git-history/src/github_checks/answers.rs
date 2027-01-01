//! GitHub's answers, down to what the screen shows. Everything here is text by others.

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};

use atlas_contract::{Count, Moment};
use serde::Deserialize;

use super::shown::{
    ArrivalState, CheckJob, CheckRun, CheckState, CommitChecks, DeploymentArrival, DeploymentId,
    GithubRunJobs, JobStep, LineCommit, RunId,
};
use super::shown_text::{page_of, shown_text};
use crate::repo::valid_hash;

pub(super) const LONGEST_TITLE: usize = 300;
const LONGEST_NAME: usize = 255;
const MOST_ENVIRONMENTS: usize = 3;
const MOST_JOBS: usize = 100;
/// As every list is asked for.
const PAGE: usize = 100;

/// What somebody did to an issue, a discussion or the repository starts these. GitHub files them under
/// the default branch's newest commit, about which they say nothing.
const NOT_ABOUT_A_COMMIT: [&str; 8] = [
    "issues",
    "issue_comment",
    "discussion",
    "discussion_comment",
    "label",
    "milestone",
    "watch",
    "fork",
];

/// The answer holds nothing the screen could say.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Unusable;

fn moment(text: Option<&str>) -> Option<Moment> {
    text.and_then(Moment::parse)
}

#[derive(Deserialize)]
pub(super) struct RunsBody {
    total_count: u64,
    workflow_runs: Vec<RunBody>,
}

#[derive(Deserialize)]
struct RunBody {
    id: u64,
    workflow_id: u64,
    name: Option<String>,
    path: Option<String>,
    head_branch: Option<String>,
    head_sha: String,
    event: String,
    status: Option<String>,
    conclusion: Option<String>,
    html_url: Option<String>,
    created_at: Option<String>,
    run_started_at: Option<String>,
    run_attempt: Option<u32>,
    updated_at: Option<String>,
    head_commit: Option<HeadCommit>,
    head_repository: Option<HeadRepository>,
}

#[derive(Deserialize)]
struct HeadCommit {
    message: Option<String>,
    timestamp: Option<String>,
}

#[derive(Deserialize)]
struct HeadRepository {
    full_name: String,
}

pub(super) struct Runs {
    pub(super) asked_at: Moment,
    pub(super) oldest_run_at: Option<Moment>,
    pub(super) commits: BTreeMap<String, CommitChecks>,
    pub(super) partly_seen: Vec<String>,
    pub(super) without_run: Vec<String>,
    pub(super) branches: Vec<CheckedBranch>,
    attempts: HashMap<RunId, u32>,
}

/// One branch and the commit of its newest run, before this computer's own branches are read.
#[derive(Clone)]
pub(super) struct CheckedBranch {
    /// As GitHub spells it, for the comparison with a local branch.
    pub(super) name: String,
    pub(super) owner: Option<String>,
    pub(super) hash: String,
    pub(super) title: Option<String>,
    pub(super) started_at: Option<Moment>,
    /// When its newest run was made. Running an old one again leaves this as it was.
    newest_run: (Option<Moment>, u64),
}

/// Runs that answer the same question of the same commit, so that the last of them counts. One commit
/// can stand on several branches, and a push and a pull request each start a workflow for it.
#[derive(Clone, PartialEq, Eq, Hash)]
struct Question {
    hash: String,
    workflow_id: u64,
    event: String,
    branch: Option<String>,
    from: Option<String>,
}

struct Run {
    asks: Question,
    shown: CheckRun,
}

impl Runs {
    pub(super) fn read(
        body: RunsBody,
        repository: &str,
        fetched: &[LineCommit],
        asked_at: Moment,
    ) -> Result<Self, Unusable> {
        let holds_every_run = body.total_count <= body.workflow_runs.len() as u64;
        let created = body
            .workflow_runs
            .iter()
            .filter_map(|run| moment(run.created_at.as_deref()));
        let oldest_run_at = created.min().filter(|_| !holds_every_run);
        let mut may_miss_runs = HashSet::new();
        let mut branches: HashMap<(Option<String>, String), CheckedBranch> = HashMap::new();
        let mut runs = Vec::new();
        let mut attempts = HashMap::new();
        for run in body.workflow_runs {
            if !valid_hash(&run.head_sha) {
                return Err(Unusable);
            }
            if NOT_ABOUT_A_COMMIT.contains(&run.event.as_str()) {
                continue;
            }
            let made = run.head_commit.as_ref();
            let made_at = made.and_then(|commit| moment(commit.timestamp.as_deref()));
            if oldest_run_at.is_some() && made_at <= oldest_run_at {
                may_miss_runs.insert(run.head_sha.clone());
            }
            if let Some(branch) = CheckedBranch::of(&run, repository) {
                branches
                    .entry((branch.owner.clone(), branch.name.clone()))
                    .and_modify(|known| {
                        if branch.newest_run > known.newest_run {
                            *known = branch.clone();
                        }
                    })
                    .or_insert(branch);
            }
            attempts.insert(RunId(run.id.to_string()), run.run_attempt.unwrap_or(1));
            runs.push(Run::of(run, repository));
        }
        let mut branches: Vec<_> = branches.into_values().collect();
        branches.sort_by(|a, b| (&a.owner, &a.name).cmp(&(&b.owner, &b.name)));
        let mut commits = by_commit(runs);
        let is_in_doubt = |hash: &String, checks: &mut CommitChecks| {
            checks.state >= CheckState::Passed && may_miss_runs.contains(hash)
        };
        let partly_seen = commits.extract_if(.., is_in_doubt);
        let partly_seen: Vec<String> = partly_seen.map(|(hash, _)| hash).collect();
        let without_run = fetched
            .iter()
            .filter(|commit| oldest_run_at.is_none_or(|oldest| commit.at > oldest))
            .map(|commit| &commit.hash)
            .filter(|hash| !commits.contains_key(*hash) && !partly_seen.contains(hash))
            .cloned()
            .collect();
        Ok(Self {
            asked_at,
            oldest_run_at,
            commits,
            partly_seen,
            without_run,
            branches,
            attempts,
        })
    }

    pub(super) fn every_run(&self) -> impl Iterator<Item = &CheckRun> {
        self.commits.values().flat_map(|commit| &commit.runs)
    }

    pub(super) fn run(&self, id: &str) -> Option<&CheckRun> {
        self.every_run().find(|run| run.id.0 == id)
    }

    pub(super) fn attempt(&self, id: &RunId) -> u32 {
        self.attempts.get(id).copied().unwrap_or(1)
    }
}

impl CheckedBranch {
    /// `None` without a branch, and for a fork that is gone: a branch of nobody could be taken for one
    /// of this repository.
    fn of(run: &RunBody, repository: &str) -> Option<Self> {
        let from = &run.head_repository.as_ref()?.full_name;
        let owner = (!from.eq_ignore_ascii_case(repository))
            .then(|| shown_text(from.split('/').next().unwrap_or(from), LONGEST_NAME));
        let message = run.head_commit.as_ref();
        let message = message.and_then(|commit| commit.message.as_deref());
        Some(Self {
            name: run.head_branch.clone()?,
            owner,
            hash: run.head_sha.clone(),
            title: message
                .and_then(|message| message.lines().next())
                .map(|title| shown_text(title, LONGEST_TITLE)),
            started_at: started_at(run),
            newest_run: (moment(run.created_at.as_deref()), run.id),
        })
    }
}

fn started_at(run: &RunBody) -> Option<Moment> {
    moment(run.run_started_at.as_deref()).or_else(|| moment(run.created_at.as_deref()))
}

impl Run {
    fn of(run: RunBody, repository: &str) -> Self {
        let status = run.status.as_deref().unwrap_or_default();
        let (state, github_word) = CheckState::reported(status, run.conclusion.as_deref());
        let has_ended = status == "completed" && state != CheckState::Waiting;
        let file = run.path.as_deref().and_then(|path| path.rsplit('/').next());
        let named = run.name.as_deref().filter(|name| !name.trim().is_empty());
        Self {
            shown: CheckRun {
                id: RunId(run.id.to_string()),
                workflow: shown_text(named.or(file).unwrap_or_default(), LONGEST_NAME),
                state,
                github_word,
                started_at: started_at(&run),
                ended_at: moment(run.updated_at.as_deref()).filter(|_| has_ended),
                url: run.html_url.and_then(|url| page_of(repository, &url)),
            },
            asks: Question {
                hash: run.head_sha,
                workflow_id: run.workflow_id,
                event: run.event,
                branch: run.head_branch,
                from: run.head_repository.map(|from| from.full_name),
            },
        }
    }
}

fn by_commit(mut runs: Vec<Run>) -> BTreeMap<String, CommitChecks> {
    runs.sort_by_key(|run| Reverse((run.shown.started_at, run_number(&run.shown.id))));
    let mut told = HashSet::new();
    let mut commits: BTreeMap<String, Vec<CheckRun>> = BTreeMap::new();
    for run in runs {
        if told.insert(run.asks.clone()) {
            commits.entry(run.asks.hash).or_default().push(run.shown);
        }
    }
    commits
        .into_iter()
        .filter_map(|(hash, mut runs)| {
            runs.sort_by_key(|run| run.state);
            let gravest = runs.first()?;
            let (state, github_word) = (gravest.state, gravest.github_word.clone());
            Some((
                hash,
                CommitChecks {
                    state,
                    github_word,
                    runs,
                },
            ))
        })
        .collect()
}

fn run_number(id: &RunId) -> Option<u64> {
    id.0.parse().ok()
}

#[derive(Deserialize)]
pub(super) struct JobsBody {
    total_count: u64,
    jobs: Vec<JobBody>,
}

#[derive(Deserialize)]
struct JobBody {
    name: String,
    status: String,
    conclusion: Option<String>,
    created_at: Option<String>,
    started_at: Option<String>,
    completed_at: Option<String>,
    run_attempt: Option<u32>,
    html_url: Option<String>,
    steps: Option<Vec<StepBody>>,
}

#[derive(Deserialize)]
struct StepBody {
    name: String,
    status: String,
    conclusion: Option<String>,
    started_at: Option<String>,
}

/// GitHub gives the jobs of the last attempt, which may be a later one than `attempt`, the one that `run`
/// was told by. Then the times of `run` are not theirs.
pub(super) fn jobs_of(
    body: JobsBody,
    repository: &str,
    run: &CheckRun,
    attempt: u32,
    asked_at: Moment,
) -> GithubRunJobs {
    let later: Vec<&JobBody> = body
        .jobs
        .iter()
        .filter(|job| job.run_attempt.is_some_and(|of| of > attempt))
        .collect();
    let started_at = if later.is_empty() {
        run.started_at
    } else {
        let starts = later.iter();
        starts
            .filter_map(|job| moment(job.started_at.as_deref()))
            .min()
    };
    let has_ended = later.is_empty() && body.jobs.iter().all(|job| job.status == "completed");
    let mut jobs: Vec<CheckJob> = body
        .jobs
        .into_iter()
        .map(|job| job_of(job, repository))
        .collect();
    jobs.sort_by_key(|job| place_in_a_run(job.state));
    jobs.truncate(MOST_JOBS);
    GithubRunJobs {
        asked_at,
        started_at,
        ended_at: run.ended_at.filter(|_| has_ended),
        jobs_total: Count::of(body.total_count),
        jobs,
    }
}

const fn place_in_a_run(state: CheckState) -> u8 {
    match state {
        CheckState::Failed => 0,
        CheckState::Waiting => 1,
        CheckState::Running => 2,
        CheckState::Cancelled => 3,
        CheckState::Unrecognized | CheckState::Unknown => 4,
        CheckState::Passed => 5,
        CheckState::Queued => 6,
        CheckState::Skipped => 7,
    }
}

fn job_of(job: JobBody, repository: &str) -> CheckJob {
    let (state, github_word) = CheckState::reported(&job.status, job.conclusion.as_deref());
    let steps = job.steps.unwrap_or_default();
    let step = matches!(state, CheckState::Failed | CheckState::Running)
        .then(|| {
            steps.iter().zip(1..).find(|(step, _)| {
                CheckState::reported(&step.status, step.conclusion.as_deref()).0 == state
            })
        })
        .flatten();
    CheckJob {
        name: shown_text(&job.name, LONGEST_NAME),
        state,
        github_word,
        queued_at: moment(job.created_at.as_deref()),
        started_at: moment(job.started_at.as_deref()),
        ended_at: moment(job.completed_at.as_deref()),
        url: job.html_url.and_then(|url| page_of(repository, &url)),
        steps: u32::try_from(steps.len()).unwrap_or(u32::MAX),
        step: step.map(|(step, number)| JobStep {
            number,
            name: shown_text(&step.name, LONGEST_TITLE),
            started_at: moment(step.started_at.as_deref()),
        }),
    }
}

#[derive(Deserialize)]
pub(super) struct DeploymentBody {
    id: u64,
    sha: String,
    environment: String,
    created_at: String,
    transient_environment: Option<bool>,
    production_environment: Option<bool>,
}

#[derive(Clone)]
pub(super) struct Deployments {
    pub(super) asked_at: Moment,
    pub(super) environments: Vec<Environment>,
    pub(super) more: usize,
    pub(super) is_cut: bool,
}

#[derive(Clone)]
pub(super) struct Environment {
    pub(super) id: DeploymentId,
    pub(super) name: String,
    pub(super) hash: String,
    pub(super) sent_at: Moment,
    is_production: bool,
    pub(super) arrival: Option<DeploymentArrival>,
}

impl Deployments {
    /// The newest deployment of each environment that is meant to last.
    pub(super) fn read(body: Vec<DeploymentBody>, asked_at: Moment) -> Result<Self, Unusable> {
        let is_cut = body.len() >= PAGE;
        let mut newest: HashMap<String, (u64, Environment)> = HashMap::new();
        for sent in body {
            if sent.transient_environment == Some(true) {
                continue;
            }
            let sent_at = Moment::parse(&sent.created_at).ok_or(Unusable)?;
            if !valid_hash(&sent.sha) {
                return Err(Unusable);
            }
            let is_newer = newest
                .get(&sent.environment)
                .is_none_or(|(id, known)| (sent_at, sent.id) > (known.sent_at, *id));
            if is_newer {
                let environment = Environment {
                    id: DeploymentId(sent.id.to_string()),
                    name: shown_text(&sent.environment, LONGEST_NAME),
                    hash: sent.sha,
                    sent_at,
                    is_production: sent.production_environment == Some(true)
                        || sent.environment.eq_ignore_ascii_case("production"),
                    arrival: None,
                };
                newest.insert(sent.environment, (sent.id, environment));
            }
        }
        let mut environments: Vec<_> = newest.into_values().map(|(_, sent)| sent).collect();
        environments.sort_by_key(|sent| {
            (
                !sent.is_production,
                Reverse(sent.sent_at),
                sent.name.clone(),
            )
        });
        let more = environments.len().saturating_sub(MOST_ENVIRONMENTS);
        environments.truncate(MOST_ENVIRONMENTS);
        Ok(Self {
            asked_at,
            environments,
            more,
            is_cut,
        })
    }
}

#[derive(Deserialize)]
pub(super) struct StatusBody {
    state: String,
    created_at: Option<String>,
}

/// `told` holds the newest first. A deployment nothing was told of has been sent and no more.
pub(super) fn arrival_of(told: &[StatusBody], asked_at: Moment) -> DeploymentArrival {
    let newest = told.first();
    DeploymentArrival {
        asked_at,
        state: match newest.map(|told| told.state.as_str()) {
            Some("success") => ArrivalState::Success,
            Some("failure" | "error") => ArrivalState::Failure,
            None | Some("queued" | "pending" | "in_progress" | "waiting") => ArrivalState::Pending,
            Some("inactive") => ArrivalState::Inactive,
            Some(_) => ArrivalState::Unrecognized,
        },
        at: newest.and_then(|told| moment(told.created_at.as_deref())),
    }
}
