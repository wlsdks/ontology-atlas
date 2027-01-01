//! What GitHub Actions and the deployments say of a public repository, asked on a press, or by itself
//! where a person switched that on (`follow`), without a sign-in, and kept in memory alone. A request names the repository, and a run or a deployment that
//! GitHub named itself: never a branch, a commit or a folder.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use atlas_contract::{Budget, Count, Moment};
use granted_vault::AskedVault;
use model_calls::http::{Answer, Failure, Stop};
use serde::de::DeserializeOwned;

use crate::briefing::prs::inventory::public_request;
use crate::briefing::prs::response::{FetchError, Meta, github_headers, parse};
use crate::repo::find_repo_root;
use crate::repository_refs::Asked;
use crate::worktree_places::common_dir;
use answers::{
    DeploymentBody, Deployments, JobsBody, Runs, RunsBody, StatusBody, Unusable, arrival_of,
    jobs_of,
};
use follow::FollowedSoFar;
use follow::switches::Switches;
use local::{DefaultBranch, deployments_here, runs_here};
use shown::{
    DeploymentArrival, GithubDeployments, GithubFailure, GithubLimit, GithubOrigin, GithubPlace,
    GithubRunJobs, GithubRuns,
};

mod answers;
pub(crate) mod follow;
mod local;
mod origin;
pub(crate) mod shown;
mod shown_text;
#[cfg(test)]
mod tests;

const REQUEST_LIMIT: Duration = Duration::from_secs(15);
/// What GitHub asks of a caller it refuses without a time.
const HOLD_SECONDS: i64 = 60;
/// A page of 100 runs of a busy repository was 1.2 MB on 2026-12-30.
const LONGEST_ANSWER: usize = 4 * 1024 * 1024;

pub(crate) trait AsksGithub: Send + Sync {
    /// One GET of `path` below GitHub's API, with no more than `limit` to answer in.
    fn get(&self, path: &str, limit: Duration) -> Result<Answer, Failure>;
}

struct OverHttps;

impl AsksGithub for OverHttps {
    fn get(&self, path: &str, limit: Duration) -> Result<Answer, Failure> {
        let address = format!("https://api.github.com/{path}");
        public_request(&address, &github_headers(), limit, LONGEST_ANSWER).answer(Stop::Never, None)
    }
}

pub(crate) struct GithubChecks {
    github: Box<dyn AsksGithub>,
    /// Held for the whole of a request, so that they go one after another.
    line: Mutex<()>,
    kept: Mutex<Kept>,
    switches: Switches,
    /// Held from judging what is due to its answer, so that two looks ask once.
    following: Mutex<()>,
}

#[derive(Default)]
struct Kept {
    /// By the folder that a repository's worktrees share.
    repositories: HashMap<PathBuf, Answers>,
    limit: Option<KnownLimit>,
    /// The last request, in seconds since 1970.
    last_at: Option<i64>,
    /// By the same folder.
    followed: HashMap<PathBuf, FollowedSoFar>,
}

/// Who has a request sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum By {
    Press,
    /// Nobody now: the switch of the repository has to stand as the request leaves.
    Switch,
}

#[derive(Clone, Copy)]
struct KnownLimit {
    left: u64,
    resets_at: i64,
}

struct Answers {
    repository: String,
    runs: Option<Arc<Runs>>,
    opened: HashMap<String, GithubRunJobs>,
    deployments: Option<Deployments>,
}

/// An opened folder's repository, with what it calls `origin`.
struct Place {
    top: PathBuf,
    key: PathBuf,
    origin: GithubOrigin,
}

impl Default for GithubChecks {
    fn default() -> Self {
        Self::beside(None)
    }
}

/// Git or the folder could not be read.
#[derive(Debug)]
pub(crate) struct NotRead;

impl From<String> for NotRead {
    fn from(_: String) -> Self {
        Self
    }
}

impl From<NotRead> for GithubFailure {
    fn from(NotRead: NotRead) -> Self {
        Self::Unreadable
    }
}

impl From<Unusable> for GithubFailure {
    fn from(Unusable: Unusable) -> Self {
        Self::Unreadable
    }
}

impl GithubChecks {
    /// `folder` is the app's own, which holds the switches.
    pub(crate) fn beside(folder: Option<&Path>) -> Self {
        Self::asking(OverHttps, Switches::in_folder(folder))
    }

    pub(crate) fn asking(github: impl AsksGithub + 'static, switches: Switches) -> Self {
        Self {
            github: Box::new(github),
            line: Mutex::default(),
            kept: Mutex::default(),
            switches,
            following: Mutex::default(),
        }
    }

    /// Asks GitHub nothing.
    pub(crate) fn place(
        &self,
        vault: &AskedVault,
        budget: &Budget,
    ) -> Result<GithubPlace, NotRead> {
        let limit = self.limit();
        let Some(place) = Place::of(vault, budget)? else {
            return Ok(GithubPlace {
                origin: GithubOrigin::None,
                line: None,
                answer: None,
                deployments: None,
                limit,
                is_followed: false,
            });
        };
        let git = place.git(budget);
        let default = DefaultBranch::read(&git);
        let (runs, sent) = match &place.origin {
            GithubOrigin::Github { repository } => self
                .kept()
                .of(&place.key, repository)
                .map_or_default(|answers| (answers.runs.clone(), answers.deployments.clone())),
            _ => (None, None),
        };
        let answer = runs
            .map(|runs| runs_here(&git, &runs, default.as_ref(), limit.clone()))
            .transpose()?;
        let deployments = sent
            .map(|sent| deployments_here(&git, &sent, default.as_ref()))
            .transpose()?;
        let is_followed = self.is_followed(&place);
        Ok(GithubPlace {
            line: default.map(|branch| branch.line(&git)).transpose()?,
            origin: place.origin,
            answer,
            deployments,
            limit,
            is_followed,
        })
    }

    pub(crate) fn runs(
        &self,
        by: By,
        vault: &AskedVault,
        budget: &Budget,
    ) -> Result<GithubRuns, GithubFailure> {
        let (place, repository) = Place::on_github(vault, budget)?;
        let path =
            format!("repos/{repository}/actions/runs?per_page=100&exclude_pull_requests=true");
        let git = place.git(budget);
        let default = DefaultBranch::read(&git);
        let fetched = default
            .as_ref()
            .map_or_default(|branch| branch.fetched(&git));
        let (body, asked_at) =
            self.ask::<RunsBody>(by, (&place.key, &repository), &path, budget)?;
        let runs = Arc::new(Runs::read(body, &repository, &fetched, asked_at)?);
        self.kept().started(&place.key, &repository).renew(&runs);
        let limit = self.limit();
        Ok(runs_here(&git, &runs, default.as_ref(), limit).map_err(NotRead::from)?)
    }

    /// The jobs of one run. Those of a run that is known to have ended are asked once; those of another
    /// again only where `again` says so.
    pub(crate) fn run(
        &self,
        by: By,
        vault: &AskedVault,
        id: &str,
        again: bool,
        budget: &Budget,
    ) -> Result<GithubRunJobs, GithubFailure> {
        let (place, repository) = Place::on_github(vault, budget)?;
        let (run, attempt) = {
            let mut kept = self.kept();
            let answers = kept.of(&place.key, &repository);
            let answers = answers.ok_or(GithubFailure::Unreadable)?;
            let known = answers.opened.get(id);
            if let Some(known) = known.filter(|known| !again || known.ended_at.is_some()) {
                return Ok(known.clone());
            }
            let run = answers.runs.as_ref().and_then(|runs| runs.run(id));
            let run = run.ok_or(GithubFailure::Unreadable)?.clone();
            let attempt = answers
                .runs
                .as_ref()
                .map_or(1, |runs| runs.attempt(&run.id));
            (run, attempt)
        };
        let path = format!(
            "repos/{repository}/actions/runs/{}/jobs?filter=latest&per_page=100",
            run.id.0
        );
        let (body, asked_at) =
            self.ask::<JobsBody>(by, (&place.key, &repository), &path, budget)?;
        let jobs = jobs_of(body, &repository, &run, attempt, asked_at);
        if let Some(answers) = self.kept().of(&place.key, &repository) {
            answers.opened.insert(run.id.0, jobs.clone());
        }
        Ok(jobs)
    }

    pub(crate) fn deployments(
        &self,
        by: By,
        vault: &AskedVault,
        budget: &Budget,
    ) -> Result<GithubDeployments, GithubFailure> {
        let (place, repository) = Place::on_github(vault, budget)?;
        let path = format!("repos/{repository}/deployments?per_page=100");
        let (body, asked_at) =
            self.ask::<Vec<DeploymentBody>>(by, (&place.key, &repository), &path, budget)?;
        let sent = Deployments::read(body, asked_at)?;
        let sent = {
            let mut kept = self.kept();
            let answers = kept.started(&place.key, &repository);
            let sent = sent.with_arrivals_of(answers.deployments.as_ref());
            answers.deployments = Some(sent.clone());
            sent
        };
        let git = place.git(budget);
        let default = DefaultBranch::read(&git);
        Ok(deployments_here(&git, &sent, default.as_ref()).map_err(NotRead::from)?)
    }

    pub(crate) fn arrival(
        &self,
        by: By,
        vault: &AskedVault,
        id: &str,
        budget: &Budget,
    ) -> Result<DeploymentArrival, GithubFailure> {
        let (place, repository) = Place::on_github(vault, budget)?;
        let is_known = self
            .kept()
            .of(&place.key, &repository)
            .is_some_and(|answers| answers.sent(id).is_some());
        if !is_known {
            return Err(GithubFailure::Unreadable);
        }
        let path = format!("repos/{repository}/deployments/{id}/statuses?per_page=1");
        let (body, asked_at) =
            self.ask::<Vec<StatusBody>>(by, (&place.key, &repository), &path, budget)?;
        let arrival = arrival_of(&body, asked_at);
        let mut kept = self.kept();
        let answers = kept.of(&place.key, &repository);
        if let Some(sent) = answers.and_then(|answers| answers.sent(id)) {
            sent.arrival = Some(arrival.clone());
        }
        Ok(arrival)
    }

    /// One request about a repository, named by its folder and as on GitHub; none while GitHub is known to refuse.
    fn ask<Body: DeserializeOwned>(
        &self,
        by: By,
        (key, repository): (&Path, &str),
        path: &str,
        budget: &Budget,
    ) -> Result<(Body, Moment), GithubFailure> {
        let _turn = self.line.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(limit) = self.limit().filter(|limit| limit.left == Count::default()) {
            return Err(GithubFailure::Limited {
                resets_at: limit.resets_at,
            });
        }
        // It may have been switched off while the request waited for its turn.
        if by == By::Switch && !self.switches.is_on(key, repository) {
            return Err(GithubFailure::Unreadable);
        }
        let limit = budget
            .at_most(REQUEST_LIMIT)
            .map_err(|_| GithubFailure::Unreachable)?;
        self.kept().last_at = Some(rfc3339_time::now_unix_seconds());
        let answer = self
            .github
            .get(path, limit)
            .map_err(|failure| match failure {
                Failure::TooLarge | Failure::Invalid(_) => GithubFailure::Unreadable,
                _ => GithubFailure::Unreachable,
            })?;
        let now = rfc3339_time::now_unix_seconds();
        let asked_at = moment_of(now).ok_or(GithubFailure::Unreadable)?;
        let meta = Meta::of(answer.status, &answer.headers);
        if let (Some(left), Some(resets_at)) = (meta.requests_left(), meta.counts_anew_at(now)) {
            self.kept().limit = Some(KnownLimit { left, resets_at });
        }
        let is_answered = answer.status < 400;
        match parse(&meta, &answer.body, LONGEST_ANSWER, is_answered, now) {
            Ok((body, _)) => {
                if let Some(followed) = self.kept().followed.get_mut(key) {
                    followed.held_until = None;
                }
                serde_json::from_value(body)
                    .map(|body| (body, asked_at))
                    .map_err(|_| GithubFailure::Unreadable)
            }
            Err(FetchError::RateLimited(until)) => {
                let until = until.as_deref().and_then(Moment::parse);
                let hold = KnownLimit {
                    left: 0,
                    resets_at: until.map_or(now + HOLD_SECONDS, |at| at.epoch_ms() / 1_000),
                };
                self.kept().limit = Some(hold);
                Err(GithubFailure::Limited {
                    resets_at: moment_of(hold.resets_at),
                })
            }
            Err(FetchError::NotFound) => Err(GithubFailure::NotFound),
            // A repository that moved: no redirect is followed, and none is public by this name.
            Err(FetchError::Unavailable) if (300..400).contains(&answer.status) => {
                Err(GithubFailure::NotFound)
            }
            Err(FetchError::Unavailable) if answer.status >= 500 => Err(GithubFailure::Unreachable),
            Err(FetchError::Unavailable) => Err(GithubFailure::Unreadable),
        }
    }

    fn limit(&self) -> Option<GithubLimit> {
        let known = self.kept().limit?;
        known.shown(rfc3339_time::now_unix_seconds())
    }

    fn kept(&self) -> MutexGuard<'_, Kept> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl KnownLimit {
    /// Nothing is known once GitHub counts anew.
    fn shown(self, now: i64) -> Option<GithubLimit> {
        (self.resets_at > now).then(|| GithubLimit {
            left: Count::of(self.left),
            resets_at: moment_of(self.resets_at),
        })
    }
}

impl Kept {
    /// The answers of `repository`; those of another that this origin named before are dropped.
    fn of(&mut self, key: &Path, repository: &str) -> Option<&mut Answers> {
        if self.repositories.get(key)?.repository != repository {
            self.repositories.remove(key);
        }
        self.repositories.get_mut(key)
    }

    fn started(&mut self, key: &Path, repository: &str) -> &mut Answers {
        let _ = self.of(key, repository);
        self.repositories
            .entry(key.to_path_buf())
            .or_insert_with(|| Answers {
                repository: repository.to_string(),
                runs: None,
                opened: HashMap::new(),
                deployments: None,
            })
    }
}

impl Answers {
    /// Jobs stay only with a run that is told as before.
    fn renew(&mut self, runs: &Arc<Runs>) {
        let before = self.runs.replace(Arc::clone(runs));
        self.opened.retain(|id, _| {
            let before = before.as_ref().and_then(|before| before.run(id));
            before == runs.run(id)
        });
    }

    fn sent(&mut self, id: &str) -> Option<&mut answers::Environment> {
        let environments = &mut self.deployments.as_mut()?.environments;
        environments.iter_mut().find(|sent| sent.id.0 == id)
    }
}

impl Place {
    /// `None` outside a repository.
    fn of(vault: &AskedVault, budget: &Budget) -> Result<Option<Self>, NotRead> {
        let vault = vault.granted().map_err(|_| NotRead)?;
        let Some(top) = find_repo_root(&vault)? else {
            return Ok(None);
        };
        let origin = local::origin(&Asked {
            repo_root: &top,
            budget,
        })?;
        Ok(Some(Self {
            key: common_dir(&top).unwrap_or_else(|| top.clone()),
            origin,
            top,
        }))
    }

    fn on_github(vault: &AskedVault, budget: &Budget) -> Result<(Self, String), GithubFailure> {
        let place = Self::of(vault, budget)?.ok_or(GithubFailure::NotGithub)?;
        match &place.origin {
            GithubOrigin::Github { repository } => {
                let repository = repository.clone();
                Ok((place, repository))
            }
            _ => Err(GithubFailure::NotGithub),
        }
    }

    fn git<'a>(&'a self, budget: &'a Budget) -> Asked<'a> {
        Asked {
            repo_root: &self.top,
            budget,
        }
    }
}

fn moment_of(unix_seconds: i64) -> Option<Moment> {
    Moment::at_epoch_ms(unix_seconds.checked_mul(1_000)?)
}
