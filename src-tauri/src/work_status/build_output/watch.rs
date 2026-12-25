//! Clears build output with nobody there, under the amount a person set. Once a minute it asks the
//! disk what is free, which costs a microsecond; only under the amount does it look at a folder.
//!
//! The clear is the act a press begins, through the same door, the same checks and the same locks. It
//! differs in two things: its line says that a rule began it, and it ends as soon as the amount is
//! free.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, PoisonError};
use std::time::{Duration, Instant};

use act_door::{Door, RuleHalt};
use atlas_contract::{Act, Budget, Halt, Moment};
use build_output::{FreeBytes, KeepFree};
use tauri::{AppHandle, Manager, Runtime};

use super::super::asked_repository::AskedRepository;
use super::super::operations::{BuildOutputClear, BuildOutputClearInput};
use super::super::running::Running;
use super::{BuildOutput, BuildOutputStep, FolderNotCleared, this_moment};

const EACH: Duration = Duration::from_mins(1);
/// After a check that found nothing more to clear. The next look reads the size of every folder again,
/// and none that is in use now is unused for its step's time much sooner.
const AFTER_NOTHING_LEFT: Duration = Duration::from_mins(10);

/// What the watch knows of one repository with a rule.
#[derive(Clone, Copy)]
pub(super) struct Watched {
    /// When the disk last answered; when the watch began, before the first answer.
    pub(super) checked_at: Moment,
    /// Nothing safe was left to clear with less than half the amount free, and the amount was not free
    /// since: a person is told once, and not each time a build moves the figure over that half.
    pub(super) is_running_out: bool,
    looks_again_at: Option<Instant>,
}

impl Watched {
    fn from_now() -> Self {
        Self {
            checked_at: this_moment(),
            is_running_out: false,
            looks_again_at: None,
        }
    }
}

/// Begins the watch, which ends with Atlas.
pub(crate) fn watch_from_now_on<R: Runtime>(app: &AppHandle<R>) {
    let build_output = BuildOutput::of(app);
    if build_output.0.computer.is_none() {
        return;
    }
    let app = app.clone();
    let watch = move || {
        while !build_output.is_quitting() {
            let door = app.state::<Door>().inner().clone();
            build_output.check_all(&door, &|| Running::of(&app));
            build_output.wait_for_the_next_check();
        }
    };
    let begun = std::thread::Builder::new()
        .name("build-output-rule".into())
        .spawn(watch);
    if let Err(error) = begun {
        log::warn!("the rule for build output is not watched: {error}");
    }
}

impl BuildOutput {
    /// Has the watch look now and not in a minute, as when a rule was set.
    pub(super) fn check_soon(&self, root: &Path) {
        self.now().watched.remove(root);
        *self.wakes() = true;
        self.0.wake.notify_all();
    }

    fn wait_for_the_next_check(&self) {
        let wakes = self.wakes();
        let is_asleep = |wakes: &mut bool| !*wakes && !self.is_quitting();
        let waited = self.0.wake.wait_timeout_while(wakes, EACH, is_asleep);
        let (mut wakes, _) = waited.unwrap_or_else(PoisonError::into_inner);
        *wakes = false;
    }

    /// One check of every repository with a rule. A rule that could not be read allows nothing.
    pub(super) fn check_all(&self, door: &Door, running: &dyn Fn() -> Running) {
        let rules = match self.0.rules.all() {
            Ok(rules) => rules,
            Err(error) => {
                log::warn!("the rule for build output was not read: {}", error.kind());
                return;
            }
        };
        self.now()
            .watched
            .retain(|root, _| rules.contains_key(root));
        for (root, amount) in rules {
            if self.is_quitting() {
                return;
            }
            self.check(
                &root,
                KeepFree::gigabytes(amount.gigabytes()),
                door,
                running,
            );
        }
    }

    fn check(&self, root: &Path, keep: KeepFree, door: &Door, running: &dyn Fn() -> Running) {
        let mut watched = {
            let mut now = self.now();
            *now.watched
                .entry(root.to_path_buf())
                .or_insert_with(Watched::from_now)
        };
        // The grant is asked each time: a folder that was taken off the list is not touched.
        let asked = || AskedRepository::from(root.to_string_lossy().into_owned());
        if asked().granted().is_err() {
            return;
        }
        let Some(free) = self.free_of(root) else {
            return;
        };
        watched.checked_at = this_moment();
        if keep.holds(free) {
            watched.is_running_out = false;
            watched.looks_again_at = None;
        } else if watched.looks_again_at.is_none_or(|at| Instant::now() >= at)
            && !self.is_clearing()
        {
            // Told before a clear that can take minutes.
            self.now().watched.insert(root.to_path_buf(), watched);
            let running = running().keeping_free(keep);
            let left = self.clear_until_free(root, keep, door, &Arc::new(running), &asked);
            watched.checked_at = this_moment();
            watched.looks_again_at = match left {
                Left::Something => None,
                Left::Nothing => Some(Instant::now() + AFTER_NOTHING_LEFT),
            };
            let free = self.free_of(root).unwrap_or(free);
            watched.is_running_out |= left == Left::Nothing && keep.is_under_half(free);
        }
        // Not where the rule was changed meanwhile: the next check begins anew.
        if let Some(told) = self.now().watched.get_mut(root) {
            *told = watched;
        }
    }

    /// What the next build needs least goes first, everywhere, before any build starts over.
    fn clear_until_free(
        &self,
        root: &Path,
        keep: KeepFree,
        door: &Door,
        running: &Arc<Running>,
        asked: &dyn Fn() -> AskedRepository,
    ) -> Left {
        for step in [BuildOutputStep::Incremental, BuildOutputStep::WholeProfile] {
            let input = BuildOutputClearInput {
                repository_path: asked(),
                step,
            };
            let budget = Budget::of(BuildOutputClear::DEADLINE);
            let ends = door.by_rule::<BuildOutputClear, _>(
                running,
                input,
                &budget,
                &(Box::new(|_| {}) as act_door::OnStep),
            );
            match ends {
                Ok(())
                | Err(RuleHalt::NotOffered(Halt::Refused(FolderNotCleared::NothingToClear))) => {}
                Err(RuleHalt::NotOffered(_)) => return Left::Something,
                Err(RuleHalt::Refused(refused)) => {
                    log::warn!(
                        "build output was not cleared by the rule: {}",
                        refused.code()
                    );
                    return Left::Something;
                }
            }
            self.until_space_shows();
            let is_free = self.free_of(root).is_none_or(|free| keep.holds(free));
            if is_free || self.is_quitting() || !self.still_keeps(root, keep) {
                return Left::Something;
            }
        }
        Left::Nothing
    }

    /// False once the person changed the rule: what follows is for the next check, by the new one.
    fn still_keeps(&self, root: &Path, keep: KeepFree) -> bool {
        let rule = self.0.rules.of(root);
        rule.is_ok_and(|rule| {
            rule.is_some_and(|amount| KeepFree::gigabytes(amount.gigabytes()) == keep)
        })
    }

    /// A step that made room must not be followed by the next one because the disk shows it late.
    fn until_space_shows(&self) {
        while self.is_clearing() && !self.is_quitting() {
            std::thread::sleep(self.0.settles_for / 30);
        }
    }

    fn is_clearing(&self) -> bool {
        self.phase().is_some()
    }

    fn free_of(&self, root: &Path) -> Option<FreeBytes> {
        let volume = self.0.computer.as_ref()?.volume(root).ok()?;
        volume.is_local_apfs.then_some(FreeBytes(volume.free))
    }
}

/// Whether the rule could still clear something for this repository.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Left {
    Something,
    Nothing,
}

pub(super) type WatchedAll = HashMap<PathBuf, Watched>;
