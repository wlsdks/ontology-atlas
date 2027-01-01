//! Asking GitHub without a press, for a repository a person switched that on for and only while the page
//! that shows it asks to. Each call sends one request at most.

use std::path::{Path, PathBuf};
use std::sync::PoisonError;

use atlas_contract::{Budget, FailureClass, FailureCode, Moment, lists_codes};
use granted_vault::{AskedVault, VaultRefused};

use super::answers::Deployments;
use super::shown::{ArrivalState, GithubFailure, GithubOrigin, RunId};
use super::{Answers, GithubChecks, KnownLimit, Place, moment_of};
use due::{Ask, Known, next};

mod due;
pub(super) mod switches;

const AFTER_NO_ANSWER: i64 = 2 * 60;
/// Asking again and again for what GitHub does not show is what it asks callers not to do.
const AFTER_NOT_FOUND: i64 = 60 * 60;

pub(crate) enum Followed {
    Off,
    Waits {
        next_at: Moment,
    },
    Asked {
        run_id: Option<RunId>,
        failure: Option<GithubFailure>,
        next_at: Moment,
    },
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
        let Ok((place, repository)) = Place::on_github(vault, budget) else {
            return Followed::Off;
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
            return Followed::Off;
        };
        if !is_due {
            return Followed::Waits { next_at };
        }
        let failure = match &ask {
            Ask::Runs => self.runs(vault, budget).err(),
            Ask::Jobs(id) => self.run(vault, id, true, budget).err(),
            Ask::Deployments => self.deployments(vault, budget).err(),
            Ask::Arrival(id) => self.arrival(vault, id, budget).err(),
        };
        self.hold(&place.key, failure.as_ref());
        let run_id = match ask {
            Ask::Jobs(id) => Some(RunId(id)),
            _ => None,
        };
        Followed::Asked {
            run_id,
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
        let held_until = kept.held.get(&place.key).copied();
        let answers = kept.of(&place.key, repository);
        let known = Known {
            pushed_at,
            last_at,
            limit: limit.map(|KnownLimit { left, resets_at }| (left, resets_at)),
            ..answers.map_or_default(|answers| answers.known(open_runs))
        };
        let (due, ask) = next(&known, now);
        (due.max(held_until.unwrap_or(i64::MIN)), ask)
    }

    fn hold(&self, key: &Path, failure: Option<&GithubFailure>) {
        let wait = match failure {
            // The limit holds by itself.
            None | Some(GithubFailure::Limited { .. }) => None,
            Some(GithubFailure::NotFound) => Some(AFTER_NOT_FOUND),
            Some(_) => Some(AFTER_NO_ANSWER),
        };
        let mut kept = self.kept();
        match wait {
            Some(wait) => {
                let until = rfc3339_time::now_unix_seconds() + wait;
                kept.held.insert(key.to_path_buf(), until)
            }
            None => kept.held.remove(key),
        };
    }
}

impl Answers {
    fn known(&self, open_runs: &[&str]) -> Known {
        let runs = self.runs.as_ref();
        let every = || runs.into_iter().flat_map(|runs| runs.every_run());
        let open = open_runs.iter().filter_map(|id| {
            let run = runs?.run(id)?;
            let jobs = self.opened.get(*id);
            let is_over = jobs.is_some_and(|jobs| jobs.ended_at.is_some());
            let at = jobs.map_or(i64::MIN / 2, |jobs| seconds(jobs.asked_at));
            (!is_over).then(|| (run.id.0.clone(), at))
        });
        let sent = self.deployments.iter().flat_map(|sent| &sent.environments);
        let under_way = sent.filter_map(|sent| match &sent.arrival {
            None => Some((sent.id.0.clone(), None)),
            Some(told) if told.state == ArrivalState::Pending => {
                Some((sent.id.0.clone(), Some(seconds(told.asked_at))))
            }
            Some(_) => None,
        });
        Known {
            runs_at: runs.map(|runs| seconds(runs.asked_at)),
            is_going: every().any(|run| run.ended_at.is_none()),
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
