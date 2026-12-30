//! Clears build output with nobody there, under the amount a person set. Once a minute it asks the
//! disk what is free, which costs a microsecond; only under the amount does it look at a folder.
//!
//! The clear is the act a press begins, through the same door, the same checks and the same locks. It
//! differs in two things: its line says that a rule began it, and it ends as soon as the amount is
//! free.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use act_door::{Door, RuleHalt};
use atlas_contract::{Act, Budget, FailureCode, Halt, Moment, Text};
use build_output::{FreeBytes, KeepFree};
use confined_files::repository_folder;
use tauri::{AppHandle, Manager, Runtime};

use super::rule::Rule;
use super::{BuildOutput, BuildOutputStep, ClearEnding, FolderNotCleared, this_moment};
use crate::operations::{BuildOutputClear, BuildOutputClearInput};
use agents_at_work::asked_repository::AskedRepository;

const EACH: Duration = Duration::from_mins(1);
/// After a clear that could do no more: no folder in use now is unused for its step's time much sooner.
const AFTER_NO_MORE: Duration = Duration::from_mins(10);

/// After this long without an answer the rule is missed, as Work's line of it says too.
const MISSED_AFTER_MS: i64 = 10 * 60_000;

/// What the watch knows of one repository with a rule.
#[derive(Clone, Copy)]
pub(super) struct Watched {
    /// When the disk last answered; when the watch began, before the first answer.
    pub(super) checked_at: Moment,
    /// Atlas could clear no more with less than half the amount free, and the amount was not free since:
    /// a person is told once, and not each time a build moves the figure over that half.
    pub(super) is_running_out: bool,
    /// Less than the amount is free, and the last try did not help.
    pub(super) has_failed: bool,
    looks_again_at: Option<Instant>,
}

impl Watched {
    fn from_now() -> Self {
        Self {
            checked_at: this_moment(),
            is_running_out: false,
            has_failed: false,
            looks_again_at: None,
        }
    }

    /// As that of a folder the person took off Atlas's list.
    pub(super) fn is_missed(&self) -> bool {
        this_moment().epoch_ms() - self.checked_at.epoch_ms() > MISSED_AFTER_MS
    }
}

/// Begins the watch, which ends with Atlas. The grants and the act log come first.
pub fn watch_from_now_on<R: Runtime>(app: &AppHandle<R>) {
    let build_output = BuildOutput::of(app);
    if build_output.0.computer.is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while !build_output.is_quitting() {
            let (checks, app) = (build_output.clone(), app.clone());
            let check = tauri::async_runtime::spawn_blocking(move || {
                let door = app.state::<Door>().inner().clone();
                checks.check_all(&door);
            });
            // One that broke off must not end those that follow.
            if let Err(error) = check.await {
                log::error!("a check of the rule for build output broke off: {error}");
            }
            // Over when a minute is, or as soon as a rule is set or Atlas quits.
            tokio::time::timeout(EACH, build_output.0.wake.notified())
                .await
                .ok();
        }
    });
}

impl BuildOutput {
    /// Has the watch look now and not in a minute, as when a rule was set.
    pub(super) fn check_soon(&self, repository: &Path) {
        self.now().watched.remove(repository);
        self.0.wake.notify_one();
    }

    /// One check of every repository with a rule. A rule that could not be read allows nothing.
    pub(super) fn check_all(&self, door: &Door) {
        let rules = match self.0.rules.all() {
            Ok(rules) => rules,
            Err(error) => {
                log::warn!("the rule for build output was not read: {}", error.kind());
                return;
            }
        };
        {
            let watched = &mut self.now().watched;
            watched.retain(|repository, _| rules.contains_key(repository));
            // All at once: the age of a check that never comes then shows, whatever holds it up.
            for repository in rules.keys() {
                let known = watched.entry(repository.clone());
                known.or_insert_with(Watched::from_now);
            }
        }
        for (repository, rule) in rules {
            if self.is_quitting() {
                return;
            }
            self.check(&repository, &rule, door);
        }
    }

    fn check(&self, repository: &Path, rule: &Rule, door: &Door) {
        let known = self.now().watched.get(repository).copied();
        // Gone where the rule was changed meanwhile: the next check begins anew.
        let (Some(mut watched), Some(root)) = (known, self.granted_folder(repository, rule)) else {
            return;
        };
        let Some(free) = self.free_of(&root) else {
            return;
        };
        let keep = KeepFree::gigabytes(rule.amount.gigabytes());
        watched.checked_at = this_moment();
        if keep.holds(free) {
            watched = Watched::from_now();
        } else if watched.looks_again_at.is_none_or(|at| Instant::now() >= at)
            && !self.is_clearing_anywhere()
        {
            // Told before a clear that can take minutes.
            self.tell_watched(repository, watched);
            let clear = Clear {
                of: self,
                repository,
                root: &root,
                keep,
            };
            let left = clear.until_free(door, &Arc::new(self.clone().keeping_free(keep)));
            watched.checked_at = this_moment();
            watched.has_failed = left == Left::NotCleared;
            watched.looks_again_at =
                (left != Left::Something).then(|| Instant::now() + AFTER_NO_MORE);
            let free = self.free_of(&root).unwrap_or(free);
            watched.is_running_out |= left != Left::Something && keep.is_under_half(free);
        }
        self.tell_watched(repository, watched);
    }

    fn tell_watched(&self, repository: &Path, watched: Watched) {
        if let Some(told) = self.now().watched.get_mut(repository) {
            *told = watched;
        }
    }

    /// A folder of `repository` that the person grants now: the one a page opened last, or the one that
    /// was open when the rule was set. `None` leaves the rule as it is: a folder off the list and one whose
    /// repository Git did not name in time read alike.
    fn granted_folder(&self, repository: &Path, rule: &Rule) -> Option<PathBuf> {
        let opened = self.now().opened.get(repository).cloned();
        let mut folders = opened.iter().chain([&rule.folder]);
        folders.find_map(|folder| {
            let asked = AskedRepository::from(folder.to_string_lossy().into_owned());
            let root = asked.granted().ok()?;
            // Another repository may stand there now, for which no rule was set.
            (repository_folder(&root) == repository).then_some(root)
        })
    }

    /// False once the person changed the rule: what follows is for the next check, by the new one.
    pub(super) fn still_keeps(&self, repository: &Path, keep: KeepFree) -> bool {
        let rule = self.0.rules.of(repository);
        rule.is_ok_and(|rule| {
            rule.is_some_and(|amount| KeepFree::gigabytes(amount.gigabytes()) == keep)
        })
    }

    fn is_clearing_anywhere(&self) -> bool {
        !self.now().clearing.is_empty()
    }

    fn free_of(&self, root: &Path) -> Option<FreeBytes> {
        let volume = self.0.computer.as_ref()?.volume(root).ok()?;
        volume.is_local_apfs.then_some(FreeBytes(volume.free))
    }
}

/// One clear of the rule, both steps of it.
struct Clear<'a> {
    of: &'a BuildOutput,
    repository: &'a Path,
    root: &'a Path,
    keep: KeepFree,
}

impl Clear<'_> {
    /// What the next build needs least goes first, everywhere, before any build starts over. Whole folders
    /// go only in a check whose first step has nothing to clear.
    fn until_free(&self, door: &Door, clears: &Arc<BuildOutput>) -> Left {
        for step in [BuildOutputStep::Incremental, BuildOutputStep::WholeProfile] {
            let stops = self.of.now().stops;
            let ended_before = self.clears_ended();
            let input = BuildOutputClearInput {
                worktree_ids: None,
                // No page told an amount, and the rule is asked for none.
                reading_id: Text::of(String::new()).expect("no text is too long by being empty"),
                repository_path: self.root.to_string_lossy().into_owned().into(),
                step,
            };
            let budget = Budget::of(BuildOutputClear::DEADLINE);
            let on_step: act_door::OnStep = Box::new(|_| {});
            let why = match door.by_rule::<BuildOutputClear, _>(clears, input, &budget, &on_step) {
                Ok(())
                | Err(RuleHalt::NotOffered(Halt::Refused(FolderNotCleared::NothingToClear))) => {
                    None
                }
                Err(RuleHalt::NotOffered(Halt::Refused(refused))) => Some(refused.code()),
                Err(RuleHalt::NotOffered(_)) => Some("late"),
                Err(RuleHalt::Refused(refused)) => Some(refused.code()),
            };
            if let Some(why) = why {
                if self.of.is_quitting() || self.of.is_clearing_anywhere() {
                    return Left::Something;
                }
                log::warn!("build output was not cleared by the rule: {why}");
                return Left::NotCleared;
            }
            let ending = self.ending_once_space_shows(ended_before);
            let was_stopped = self.of.now().stops != stops;
            if was_stopped || self.is_free() || self.of.is_quitting() || !self.is_kept() {
                return Left::Something;
            }
            if matches!(
                ending,
                Some(ClearEnding::Failed | ClearEnding::FreeSpaceDidNotGrow)
            ) {
                return Left::NotCleared;
            }
            // The disk may show the rest of it later still: whole folders are for a check that found
            // nothing left for this step, so that they go by what is free then.
            if step == BuildOutputStep::Incremental && ending.is_some() {
                return Left::Something;
            }
        }
        Left::Nothing
    }

    /// How the step ended; `None` where no folder went and none failed.
    fn ending_once_space_shows(&self, ended_before: u64) -> Option<ClearEnding> {
        let settles_for = self.of.0.settles_for;
        let pause = settles_for / 30;
        while self.of.phase(self.repository).is_some() && !self.of.is_quitting() {
            std::thread::sleep(pause);
        }
        if self.clears_ended() == ended_before {
            return None;
        }
        let last = self
            .of
            .now()
            .repositories
            .get(self.repository)?
            .last_clear?;
        // The page is told as soon as some space shows; what the rule makes of it waits for the rest.
        let since = Instant::now();
        while since.elapsed() < settles_for && !self.is_free() && !self.of.is_quitting() {
            std::thread::sleep(pause);
        }
        Some(last.ending)
    }

    fn clears_ended(&self) -> u64 {
        let now = self.of.now();
        now.repositories
            .get(self.repository)
            .map_or(0, |told| told.clears_ended)
    }

    fn is_free(&self) -> bool {
        let free = self.of.free_of(self.root);
        free.is_none_or(|free| self.keep.holds(free))
    }

    fn is_kept(&self) -> bool {
        self.of.still_keeps(self.repository, self.keep)
    }
}

/// How a clear of the rule ended without the amount free.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Left {
    /// The amount is free, somebody ended it, or the first step gave some: the next check goes on.
    Something,
    /// Every folder is in use, just used or too small.
    Nothing,
    /// It was refused, nothing could be deleted, or free space did not grow.
    NotCleared,
}

pub(super) type WatchedAll = HashMap<PathBuf, Watched>;
