//! New commits of origin's `main` come into `main` by themselves, where a person switched that on.
//! `docs/specs/2026-12-29-git-auto-pull.md` holds the rules.
//!
//! - `rules` judges whether `main` may move and `schedule` when origin is asked, both from what they are
//!   given.
//! - `looking` reads what is there, and `origin` asks for what is new.
//! - `checking` makes one check of a repository out of these, and `watch` repeats it each minute.
//! - `operations::main_forward` is the one change: the act that a rule may begin.
//! - `kept` holds in which repositories it is on; all else lives in memory (`standing`).
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repositories with the plain Git"
    )
)]

#[cfg(test)]
use test_git_settings as _;

mod act_failure;
mod checking;
mod kept;
mod looking;
mod operations;
mod origin;
mod reading;
mod rules;
mod schedule;
mod standing;
mod state;
#[cfg(test)]
mod tests;
mod watch;

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use act_door::{Door, StreamOwner};
use atlas_contract::Moment;
use tokio::sync::Notify;

use kept::Switches;
pub use looking::HasAgent;
use operations::AutoPullNews;
pub use operations::register;
use standing::Standings;

/// The app's one owner of Auto-pull.
#[derive(Clone)]
pub struct AutoPull(Arc<Shared>);

struct Shared {
    switches: Switches,
    door: Door,
    has_agent: Box<HasAgent>,
    clock: Box<dyn Fn() -> Moment + Send + Sync>,
    now: Mutex<Standings>,
    news: StreamOwner<AutoPullNews>,
    /// Ends the pause before the next check.
    wake: Notify,
}

impl AutoPull {
    /// `data_folder` keeps where it is on; without one it never is.
    pub fn new(data_folder: Option<&Path>, door: Door, has_agent: Box<HasAgent>) -> Self {
        let clock = || {
            let now = confined_files::epoch_milliseconds(std::time::SystemTime::now());
            Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
        };
        Self::by_clock(data_folder, door, has_agent, Box::new(clock))
    }

    fn by_clock(
        data_folder: Option<&Path>,
        door: Door,
        has_agent: Box<HasAgent>,
        clock: Box<dyn Fn() -> Moment + Send + Sync>,
    ) -> Self {
        Self(Arc::new(Shared {
            switches: Switches::in_folder(data_folder),
            door,
            has_agent,
            clock,
            now: Mutex::default(),
            news: StreamOwner::new(state::AutoPullNewsNow::default()),
            wake: Notify::new(),
        }))
    }

    /// The person asks: what paused the asking ends, and `origin` is asked at once.
    fn asks_now(&self, folder: &str) {
        self.standings().asks_anew(folder);
        self.0.wake.notify_one();
    }

    /// Something of the page's own changed the repository of `folder`.
    fn looks_now(&self, _folder: &str) {
        self.0.wake.notify_one();
    }

    fn clock(&self) -> Moment {
        (self.0.clock)()
    }

    fn standings(&self) -> MutexGuard<'_, Standings> {
        self.0.now.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// What cannot be read switches nothing on.
    fn is_on(&self, repository: &Path) -> bool {
        self.0.switches.is_on(repository).unwrap_or(false)
    }

    /// `folder` is what the page has open; `None` switches it off. A check under way ends.
    fn switch(&self, repository: &Path, folder: Option<&Path>) -> bool {
        if let Err(error) = self.0.switches.set(repository, folder) {
            log::warn!("auto-pull: the switch was not kept: {error}");
            return false;
        }
        self.standings().begins_anew(repository);
        self.tell();
        self.0.wake.notify_one();
        true
    }
}
