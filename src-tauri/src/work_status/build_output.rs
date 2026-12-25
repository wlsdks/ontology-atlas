//! What Cargo builds left in the worktrees of the open repository: how much of it could go, and a press
//! that clears it. Offered on macOS alone. `docs/specs/2026-12-25-build-output.md` holds the rule.
//!
//! - `find` looks for the folders and repeats every check of the rule. It runs three times for a folder
//!   that goes: for the offer, right before its turn, and once more with Cargo's locks held.
//! - `clearing` clears one folder, and says how a whole press ended once its last folder is let go.
//! - `measuring` reads what a press would give back, behind what a person waits for.
//! - `rule` keeps under which amount Atlas clears by itself, and `watch` does it, once a minute.

mod clearing;
mod computer;
mod find;
mod measuring;
mod rule;
#[cfg(test)]
pub(crate) mod tests;
mod told;
mod watch;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use ::build_output::{FreeBytes, KeepFree};
use atlas_contract::{ByteSize, Moment};
use tauri::{AppHandle, Manager, Runtime};

pub(super) use clearing::Folder;
use computer::Computer;
use measuring::GivenUp;
use rule::RuleStore;
pub(super) use told::{
    Amount, BuildOutputClearing, BuildOutputFigure, BuildOutputRead, BuildOutputRuleSet,
    BuildOutputRuleTold, BuildOutputStep, ClearEnding, ClearPhase, ClearedExtent, ClearedFolder,
    ClearingStep, FolderNotCleared, LastBuildOutputClear, RuleNotSet, WhyNotOffered,
};
pub(crate) use watch::watch_from_now_on;

/// How long freed space may take to show on the disk.
const SETTLES_FOR: Duration = Duration::from_secs(30);

/// The app's one owner of build output.
#[derive(Clone)]
pub(crate) struct BuildOutput(
    Arc<Shared>,
    /// The amount after which a clear of the person's rule ends; `None` for a press.
    Option<KeepFree>,
);

struct Shared {
    /// `None` where clearing is not offered.
    computer: Option<Arc<dyn Computer>>,
    settles_for: Duration,
    is_quitting: AtomicBool,
    /// Held while a figure is read, so that one is read at a time.
    reads_one: Mutex<()>,
    now: Mutex<Now>,
    rules: RuleStore,
    /// Whether the watch looks now and not in a minute.
    wakes: Mutex<bool>,
    wake: Condvar,
}

/// What the page is told, and what goes on.
#[derive(Default)]
struct Now {
    repositories: HashMap<PathBuf, OfRepository>,
    asked_at: Option<Instant>,
    measuring: Option<(PathBuf, GivenUp)>,
    /// How many presses began. One that began later takes `clearing` over from the one before.
    presses: u64,
    clearing: Option<BuildOutputClearing>,
    /// Whether that clear is one of the rule.
    is_the_rules: bool,
    watched: watch::WatchedAll,
}

#[derive(Clone, Copy, Default)]
struct OfRepository {
    figure: Option<BuildOutputFigure>,
    last_clear: Option<LastBuildOutputClear>,
}

impl BuildOutput {
    pub(super) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        if app.try_state::<Self>().is_none() {
            let rules = RuleStore::in_folder(app.path().app_data_dir().ok());
            app.manage(Self::on(computer::this_computer(), SETTLES_FOR, rules));
        }
        app.state::<Self>().inner().clone()
    }

    /// For a clear of the person's rule, which ends once `keep` is free.
    pub(super) fn keeping_free(self, keep: KeepFree) -> Self {
        Self(self.0, Some(keep))
    }

    /// Whether the clear is the rule's and made the room it was for.
    fn has_made_room(&self, free: Option<u64>) -> bool {
        let made = self.1.zip(free);
        made.is_some_and(|(keep, free)| keep.holds(FreeBytes(free)))
    }

    fn on(computer: Option<Arc<dyn Computer>>, settles_for: Duration, rules: RuleStore) -> Self {
        let shared = Shared {
            computer,
            settles_for,
            is_quitting: AtomicBool::new(false),
            reads_one: Mutex::default(),
            now: Mutex::default(),
            rules,
            wakes: Mutex::default(),
            wake: Condvar::new(),
        };
        Self(Arc::new(shared), None)
    }

    /// `root` is a repository the person granted.
    pub(super) fn read(&self, root: &Path, reads_figure: bool) -> BuildOutputRead {
        let not_offered = |why| BuildOutputRead::NotOffered { why };
        let Some(computer) = &self.0.computer else {
            return not_offered(WhyNotOffered::System);
        };
        let volume = match computer.volume(root) {
            Ok(volume) if volume.is_local_apfs => volume,
            Ok(_) => return not_offered(WhyNotOffered::Volume),
            Err(_) => return not_offered(WhyNotOffered::Unread),
        };
        self.now().asked_at = Some(Instant::now());
        if reads_figure {
            self.measure(root);
        }
        let rule = self.rule_told(root, volume.total);
        let now = self.now();
        let told = now.repositories.get(root).copied().unwrap_or_default();
        BuildOutputRead::Offered {
            disk_bytes: ByteSize::of(volume.total),
            free_bytes: ByteSize::of(volume.free),
            figure: told.figure,
            is_measuring: now.measuring.as_ref().is_some_and(|(of, _)| of == root),
            clearing: now.clearing,
            last_clear: told.last_clear,
            rule,
        }
    }

    /// `None` where the file could not be read: the page then shows no rule to change.
    fn rule_told(&self, root: &Path, disk_bytes: u64) -> Option<BuildOutputRuleTold> {
        let keeps_free = self.0.rules.of(root).ok()?;
        let watched = self.now().watched.get(root).copied();
        let watched = watched.filter(|_| keeps_free.is_some());
        Some(BuildOutputRuleTold {
            keeps_free: keeps_free.map(Amount::into),
            choices: rule::choices(disk_bytes).map(Amount::into).to_vec(),
            checked_at: watched.map(|watched| watched.checked_at),
            is_running_out: watched.is_some_and(|watched| watched.is_running_out),
        })
    }

    pub(super) fn rule_of(&self, root: &Path) -> Result<Option<Amount>, RuleNotSet> {
        self.0.rules.of(root).map_err(|_| RuleNotSet::NotWritten)
    }

    pub(super) fn set_rule(&self, root: &Path, keep: Option<Amount>) -> Result<(), RuleNotSet> {
        let set = self.0.rules.set(root, keep);
        set.map_err(|_| RuleNotSet::NotWritten)?;
        self.stop_the_rule();
        self.check_soon(root);
        Ok(())
    }

    /// Whether `amount` is one of the amounts offered for the disk of `root`.
    pub(super) fn offers(&self, root: &Path, amount: Amount) -> bool {
        let computer = self.0.computer.as_ref();
        let volume = computer.and_then(|computer| computer.volume(root).ok());
        volume.is_some_and(|disk| disk.is_local_apfs && rule::choices(disk.total).contains(&amount))
    }

    /// Ends a clear after the folder that goes now.
    pub(super) fn stop(&self) {
        self.now().stop();
    }

    /// Ends a clear the rule began, after the folder that goes now; a press goes on.
    fn stop_the_rule(&self) {
        let mut now = self.now();
        if now.is_the_rules {
            now.stop();
        }
    }

    /// The free space of the fullest disk on which a rule has nothing left to clear.
    pub(super) fn runs_out(&self) -> Option<ByteSize> {
        let computer = self.0.computer.as_ref()?;
        let watched = self.now().watched.clone();
        let short = watched.iter().filter(|(_, watched)| watched.is_running_out);
        let free = short.filter_map(|(root, _)| Some(computer.volume(root).ok()?.free));
        free.min().map(ByteSize::of)
    }
}

impl Now {
    fn stop(&mut self) {
        if let Some(clearing) = &mut self.clearing
            && clearing.phase == ClearPhase::Clearing
        {
            clearing.phase = ClearPhase::Stopping;
        }
    }
}

impl BuildOutput {
    fn phase(&self) -> Option<ClearPhase> {
        self.now().clearing.map(|clearing| clearing.phase)
    }

    fn is_quitting(&self) -> bool {
        self.0.is_quitting.load(Ordering::Relaxed)
    }

    fn wakes(&self) -> MutexGuard<'_, bool> {
        self.0.wakes.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn now(&self) -> MutexGuard<'_, Now> {
        self.0.now.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// From here on nothing more is deleted or read: a delete under way ends before its next file.
pub(crate) fn stop_on_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(build_output) = app.try_state::<BuildOutput>() {
        build_output.0.is_quitting.store(true, Ordering::Relaxed);
        // Taken once, so that a watch about to sleep has either seen the mark or hears this.
        drop(build_output.wakes());
        build_output.0.wake.notify_all();
    }
}

fn this_moment() -> Moment {
    let now = confined_files::epoch_milliseconds(SystemTime::now());
    Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
}
