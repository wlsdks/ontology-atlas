//! Asking GitHub without a press, for a repository a person switched that on for and only while the page
//! that shows it asks to. Each call sends one request at most.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::PoisonError;

use atlas_contract::{Budget, FailureClass, FailureCode, Moment, lists_codes, wire};
use granted_vault::{AskedVault, VaultRefused};

use super::answers::Deployments;
use super::shown::{ArrivalState, CheckState, DeploymentId, GithubFailure, GithubOrigin, RunId};
use super::{Answers, By, GithubChecks, KnownLimit, Place, moment_of};
use due::{AFTER_A_PUSH, Ask, Known, PUSHES_APART, next};

pub(super) mod due;
pub(super) mod switches;

const AFTER_NO_ANSWER: i64 = 2 * 60;
/// Asking again and again for what GitHub does not show is what it asks callers not to do.
const AFTER_NOT_FOUND: i64 = 60 * 60;

pub(crate) enum Followed {
    Off,
    Waits {
        next_at: Moment,
    },
    /// The folder or Git could not be read, so nothing was asked; that may pass.
    Unread,
    Asked {
        about: About,
        failure: Option<GithubFailure>,
        next_at: Moment,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum About {
    Runs,
    Jobs { run_id: RunId },
    Deployments,
    Arrival { deployment_id: DeploymentId },
}

impl From<Ask> for About {
    fn from(ask: Ask) -> Self {
        match ask {
            Ask::Runs => Self::Runs,
            Ask::Jobs(id) => Self::Jobs { run_id: RunId(id) },
            Ask::Deployments => Self::Deployments,
            Ask::Arrival(id) => Self::Arrival {
                deployment_id: DeploymentId(id),
            },
        }
    }
}

/// Of one repository, in seconds since 1970.
#[derive(Default)]
pub(super) struct FollowedSoFar {
    /// Until when nothing of it is asked without a press.
    pub(super) held_until: Option<i64>,
    /// The same for one run or deployment that GitHub did not show.
    pub(super) held: HashMap<Ask, i64>,
    /// The push that was looked at last.
    pushed_at: Option<i64>,
}

/// Why it was not switched on or off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum FollowFailure {
    Vault(VaultRefused),
    NotGithub,
    /// The file that keeps the switch could not be written, or is a newer Atlas's.
    NotKept,
}

#[lists_codes]
impl FailureCode for FollowFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::NotGithub => "github-follow-no-github",
            Self::NotKept => "github-follow-not-kept",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::NotGithub | Self::NotKept => FailureClass::Outside,
        }
    }
}

/// The repository a switch is for.
pub(crate) struct FollowPlace {
    pub(crate) top: PathBuf,
    key: PathBuf,
    /// Where its origin is on GitHub.
    pub(crate) repository: Option<String>,
}

impl FollowPlace {
    pub(crate) fn of(vault: &AskedVault, budget: &Budget) -> Result<Self, FollowFailure> {
        vault.granted().map_err(FollowFailure::Vault)?;
        let place = Place::of(vault, budget).ok().flatten();
        let Place { top, key, origin } = place.ok_or(FollowFailure::NotGithub)?;
        let repository = match origin {
            GithubOrigin::Github { repository } => Some(repository),
            _ => None,
        };
        Ok(Self {
            top,
            key,
            repository,
        })
    }
}

impl GithubChecks {
    pub(super) fn is_followed(&self, place: &Place) -> bool {
        match &place.origin {
            GithubOrigin::Github { repository } => self.switches.is_on(&place.key, repository),
            _ => false,
        }
    }

    pub(crate) fn is_switched_on(&self, place: &FollowPlace) -> bool {
        let repository = place.repository.as_deref();
        repository.is_some_and(|repository| self.switches.is_on(&place.key, repository))
    }

    /// Answers whether the switch was kept.
    pub(crate) fn switch(&self, place: &FollowPlace, is_on: bool) -> bool {
        let repository = place.repository.as_deref().filter(|_| is_on);
        let kept = self.switches.set(&place.key, repository);
        if let Err(why) = &kept {
            log::warn!("the switch for asking GitHub was not kept: {why:?}");
        }
        kept.is_ok()
    }

    pub(crate) fn follow(
        &self,
        vault: &AskedVault,
        pushed_seconds_ago: Option<u32>,
        open_runs: &[&str],
        budget: &Budget,
    ) -> Followed {
        let _one = self
            .following
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let (place, repository) = match Place::on_github(vault, budget) {
            Ok(found) => found,
            Err(GithubFailure::NotGithub) => return Followed::Off,
            Err(_) => return Followed::Unread,
        };
        if !self.switches.is_on(&place.key, &repository) {
            return Followed::Off;
        }
        let pushed_at =
            pushed_seconds_ago.map(|ago| rfc3339_time::now_unix_seconds() - i64::from(ago));
        let plan = || {
            let now = rfc3339_time::now_unix_seconds();
            let (due, ask) = self.due(&place, &repository, pushed_at, open_runs, now);
            (due <= now, ask, moment_of(due.max(now)))
        };
        let (is_due, ask, next_at) = plan();
        let Some(next_at) = next_at else {
            return Followed::Unread;
        };
        if !is_due {
            return Followed::Waits { next_at };
        }
        if ask == Ask::Runs {
            self.note_push(&place.key, pushed_at);
        }
        let failure = match &ask {
            Ask::Runs => self.runs(By::Switch, vault, budget).err(),
            Ask::Jobs(id) => self.run(By::Switch, vault, id, true, budget).err(),
            Ask::Deployments => self.deployments(By::Switch, vault, budget).err(),
            Ask::Arrival(id) => self.arrival(By::Switch, vault, id, budget).err(),
        };
        if !self.switches.is_on(&place.key, &repository) {
            return Followed::Off;
        }
        if let Some(failure) = &failure {
            self.hold(&place.key, &ask, failure);
        }
        Followed::Asked {
            about: ask.into(),
            failure,
            next_at: plan().2.unwrap_or(next_at),
        }
    }

    fn due(
        &self,
        place: &Place,
        repository: &str,
        pushed_at: Option<i64>,
        open_runs: &[&str],
        now: i64,
    ) -> (i64, Ask) {
        let mut kept = self.kept();
        let limit = kept.limit.filter(|limit| limit.resets_at > now);
        let last_at = kept.last_at;
        let followed = kept.followed.entry(place.key.clone()).or_default();
        followed.held.retain(|_, until| *until > now);
        let held_until = followed.held_until;
        let held: HashSet<Ask> = followed.held.keys().cloned().collect();
        let looked_at = followed.pushed_at;
        let pushed_at =
            pushed_at.filter(|at| looked_at.is_none_or(|looked| at - looked > PUSHES_APART));
        let answers = kept.of(&place.key, repository);
        let known = Known {
            pushed_at,
            last_at,
            limit: limit.map(|KnownLimit { left, resets_at }| (left, resets_at)),
            ..answers.map_or_default(|answers| answers.known(open_runs, &held))
        };
        let (due, ask) = next(&known, now);
        (due.max(held_until.unwrap_or(i64::MIN)), ask)
    }

    fn note_push(&self, key: &Path, pushed_at: Option<i64>) {
        let now = rfc3339_time::now_unix_seconds();
        if let Some(at) = pushed_at.filter(|at| at + AFTER_A_PUSH <= now) {
            let mut kept = self.kept();
            kept.followed
                .entry(key.to_path_buf())
                .or_default()
                .pushed_at = Some(at);
        }
    }

    fn hold(&self, key: &Path, ask: &Ask, failure: &GithubFailure) {
        let wait = match failure {
            // The limit holds by itself.
            GithubFailure::Limited { .. } => return,
            GithubFailure::NotFound => AFTER_NOT_FOUND,
            _ => AFTER_NO_ANSWER,
        };
        let until = rfc3339_time::now_unix_seconds() + wait;
        let mut kept = self.kept();
        let followed = kept.followed.entry(key.to_path_buf()).or_default();
        match (ask, failure) {
            (
                Ask::Jobs(_) | Ask::Arrival(_),
                GithubFailure::NotFound | GithubFailure::Unreadable,
            ) => {
                followed.held.insert(ask.clone(), until);
            }
            _ => followed.held_until = Some(until),
        }
    }
}

impl Answers {
    fn known(&self, open_runs: &[&str], held: &HashSet<Ask>) -> Known {
        let runs = self.runs.as_ref();
        let every = || runs.into_iter().flat_map(|runs| runs.every_run());
        let open = open_runs.iter().filter_map(|id| {
            let run = runs?.run(id)?;
            let jobs = self.opened.get(*id);
            let is_over = jobs.is_some_and(|jobs| jobs.ended_at.is_some());
            let at = jobs.map_or(i64::MIN / 2, |jobs| seconds(jobs.asked_at));
            let is_held = held.contains(&Ask::Jobs(run.id.0.clone()));
            (!is_over && !is_held).then(|| (run.id.0.clone(), at))
        });
        let sent = self.deployments.iter().flat_map(|sent| &sent.environments);
        let sent = sent.filter(|sent| !held.contains(&Ask::Arrival(sent.id.0.clone())));
        let under_way = sent.filter_map(|sent| match &sent.arrival {
            None => Some((sent.id.0.clone(), None)),
            Some(told) if told.state == ArrivalState::Pending => {
                Some((sent.id.0.clone(), Some(seconds(told.asked_at))))
            }
            Some(_) => None,
        });
        Known {
            runs_at: runs.map(|runs| seconds(runs.asked_at)),
            // One that waits for a person goes on only once they let it.
            is_going: every().any(|run| run.ended_at.is_none() && run.state != CheckState::Waiting),
            run_ended_at: every().filter_map(|run| run.ended_at).map(seconds).max(),
            open: open.collect(),
            deployments_at: self.deployments.as_ref().map(|sent| seconds(sent.asked_at)),
            under_way: under_way.collect(),
            ..Known::default()
        }
    }
}

impl Deployments {
    /// With what an answer before told of the same deployments.
    pub(super) fn with_arrivals_of(mut self, before: Option<&Self>) -> Self {
        let known = before.map_or(&[][..], |before| &before.environments);
        for sent in &mut self.environments {
            let before = known.iter().find(|known| known.id == sent.id);
            sent.arrival = before.and_then(|before| before.arrival.clone());
        }
        self
    }
}

fn seconds(at: Moment) -> i64 {
    at.epoch_ms() / 1_000
}
