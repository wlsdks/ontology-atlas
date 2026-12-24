use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, PoisonError};
use std::time::{Duration, SystemTime};

use atlas_contract::{Budget, ByteSize};
use build_output::{Candidate, Step, Tool, clearable};

use super::computer::Computer;
use super::find::{Place, Surroundings, places_of};
use super::{BuildOutput, BuildOutputFigure, this_moment};

/// A figure nobody asks after for this long is given up: it reads every file of every build.
const ASKED_WITHIN: Duration = Duration::from_secs(15);
const GIT: Duration = Duration::from_mins(2);

/// The mark that ends one reading.
pub(super) type GivenUp = Arc<AtomicBool>;

/// Ends its reading when it is dropped, a panic included, so the page does not wait for ever.
struct Reading<'a> {
    of: &'a BuildOutput,
    given_up: GivenUp,
}

impl Drop for Reading<'_> {
    fn drop(&mut self) {
        let mut now = self.of.now();
        let is_this_one = |(_, given_up): &(_, GivenUp)| Arc::ptr_eq(given_up, &self.given_up);
        if now.measuring.as_ref().is_some_and(is_this_one) {
            now.measuring = None;
        }
    }
}

impl BuildOutput {
    /// Begins to read the figure of `root`, unless it is being read or folders go.
    pub(super) fn measure(&self, root: &Path) {
        let mut now = self.now();
        let is_read_now = now.measuring.as_ref().is_some_and(|(of, _)| of == root);
        if is_read_now || now.clearing.is_some() || self.is_quitting() {
            return;
        }
        let given_up = GivenUp::default();
        let begun = (root.to_path_buf(), Arc::clone(&given_up));
        if let Some((_, before)) = now.measuring.replace(begun) {
            before.store(true, Ordering::Relaxed);
        }
        drop(now);
        let (this, root) = (self.clone(), root.to_path_buf());
        tauri::async_runtime::spawn_blocking(move || {
            let Some(computer) = this.0.computer.clone() else {
                return;
            };
            computer.in_the_background(&mut || {
                let reading = Reading {
                    of: &this,
                    given_up: Arc::clone(&given_up),
                };
                let one = &this.0.reads_one;
                let _one = one.lock().unwrap_or_else(PoisonError::into_inner);
                let figure = figure_of(&root, &*computer, &|| this.is_given_up(&given_up));
                let mut now = this.now();
                // Asked with the lock held: a clear that began meanwhile made the figure untrue.
                if figure.is_some() && !given_up.load(Ordering::Relaxed) {
                    now.repositories.entry(root.clone()).or_default().figure = figure;
                }
                drop(now);
                drop(reading);
            });
        });
    }

    fn is_given_up(&self, given_up: &GivenUp) -> bool {
        let asked_at = self.now().asked_at;
        given_up.load(Ordering::Relaxed)
            || self.is_quitting()
            || asked_at.is_none_or(|at| at.elapsed() > ASKED_WITHIN)
    }
}

/// `None` when it was stopped, or Git took too long.
fn figure_of(
    root: &Path,
    computer: &dyn Computer,
    should_stop: &dyn Fn() -> bool,
) -> Option<BuildOutputFigure> {
    let budget = Budget::of(GIT);
    let surroundings = Surroundings::of(root, computer);
    let mut candidates = Vec::new();
    let mut has_output = false;
    for worktree in surroundings.worktrees() {
        for place in places_of(worktree, &budget).ok()? {
            has_output = true;
            if should_stop() {
                return None;
            }
            // What is unused long enough for the first step may be for the second.
            let checked = surroundings.check(&place, Step::Incremental, computer);
            let Ok(last_used) = checked else {
                continue;
            };
            let sizes = Sizes::of(&place, Step::WholeProfile, computer, should_stop);
            // One that cannot be read, or that spans two volumes, is not cleared either.
            if let Ok(sizes) = sizes {
                candidates.push(sizes?.candidate(place, last_used));
            }
        }
    }
    let now = SystemTime::now();
    let returned = |step| {
        let folders = clearable(step, &candidates, now).map(|clear| clear.returned);
        ByteSize::of(folders.fold(0, u64::saturating_add))
    };
    Some(BuildOutputFigure {
        incremental_bytes: returned(Step::Incremental),
        whole_profile_bytes: returned(Step::WholeProfile),
        has_output,
        read_at: this_moment(),
    })
}

/// Bytes the disk gains.
pub(super) struct Sizes {
    incremental: u64,
    whole: Option<u64>,
}

impl Sizes {
    /// What `step` needs to know; `None` when it was stopped.
    pub(super) fn of(
        place: &Place,
        step: Step,
        computer: &dyn Computer,
        should_stop: &dyn Fn() -> bool,
    ) -> std::io::Result<Option<Self>> {
        let so_far = computer.held_alone(&place.parts(step), should_stop)?;
        Ok(so_far.map(|so_far| Self {
            incremental: so_far.first().copied().unwrap_or_default(),
            whole: so_far
                .last()
                .copied()
                .filter(|_| step == Step::WholeProfile),
        }))
    }

    pub(super) fn candidate(self, place: Place, last_used: SystemTime) -> Candidate {
        Candidate {
            tool: Tool::Cargo,
            profile: place.profile,
            last_used,
            incremental: self.incremental,
            whole: self.whole,
        }
    }
}
