//! What Cargo builds left in the worktrees of the open repository: how much of it could go, and a press
//! that clears it. Offered on macOS alone. `docs/specs/2026-12-25-build-output.md` holds the rule.
//!
//! - `find` looks for the folders and repeats every check of the rule. It runs three times for a folder
//!   that goes: for the offer, right before its turn, and once more with Cargo's locks held.
//! - `clearing` clears one folder, and says how a whole press ended once its last folder is let go.
//! - `measuring` reads what a press would give back, behind what a person waits for.
//! - `counted` keeps what a reading counted: a press takes nothing else.
//! - `elsewhere` names the other repositories a person opened, and measures nothing.
//! - `rule` keeps under which amount Atlas clears by itself, and `watch` does it, once a minute.

mod clearing;
mod computer;
mod counted;
mod elsewhere;
mod find;
mod measuring;
mod rule;
#[cfg(all(target_os = "macos", any(test, feature = "test-hooks")))]
pub mod stand_in;
#[cfg(test)]
mod tests;
mod told;
mod watch;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{Duration, Instant, SystemTime};

use ::build_output::{FreeBytes, KeepFree};
use atlas_contract::{ByteSize, Moment};
use confined_files::repository_folder;
use machine_calls::disk::Volume;
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::Notify;

pub(super) use clearing::Folder;
use clearing::LeftAlone;
use computer::Computer;
use counted::Counted;
use measuring::Measuring;
use rule::{Rule, RuleStore};
pub(super) use told::{
    Amount, BuildOutputClearing, BuildOutputElsewhere, BuildOutputFigure, BuildOutputRead,
    BuildOutputRuleSet, BuildOutputRuleTold, BuildOutputStep, BuildOutputToClear, ClearEnding,
    ClearId, ClearPhase, ClearedExtent, ClearedFolder, ClearingStep, FolderNotCleared,
    LastBuildOutputClear, ReadingId, RepositoryElsewhere, RuleNotSet, WhyNotOffered,
    WhyOutputStays, WorktreeCounted, WorktreeId, WorktreeOnDisk,
};
pub use watch::watch_from_now_on;

/// How long freed space may take to show on the disk.
const SETTLES_FOR: Duration = Duration::from_secs(30);

/// The app's one owner of build output.
#[derive(Clone)]
pub struct BuildOutput(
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
    /// Part of each name given out, so that one from an earlier Atlas means nothing to this one.
    started_at: Moment,
    names: AtomicU64,
    /// Whether the watch looks now and not in a minute.
    wake: Notify,
}

/// What the page is told, and what goes on. A repository is named by [`repository_folder`], so all its
/// worktrees are one.
#[derive(Default)]
struct Now {
    repositories: HashMap<PathBuf, OfRepository>,
    measuring: Option<Measuring>,
    /// Whether each clear that was offered is to stop, while its offer or its press is there.
    offered: HashMap<ClearId, Weak<AtomicBool>>,
    /// By the repository it is in: only the pages of that one are told of it. A later clear there takes the
    /// place of the one before.
    clearing: HashMap<PathBuf, ClearUnderWay>,
    /// How often a clear of a rule was asked to stop.
    stops: u64,
    watched: watch::WatchedAll,
    /// By every clear of a rule since Atlas started.
    gained_by_rules: u64,
    cleared_alone: Option<ClearedAlone>,
    /// By which of its worktrees each repository was asked after last.
    opened: HashMap<PathBuf, PathBuf>,
    /// What a clear of the rule found it could not clear.
    left_alone: LeftAlone,
}

/// The last press of one repository.
struct ClearUnderWay {
    is_by_rule: bool,
    told: BuildOutputClearing,
}

/// What Atlas last cleared with nobody pressing, in any repository. Clears that follow each other within
/// an hour are one: the rule looks each minute and may need several.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClearedAlone {
    /// How much the free space of the disk grew.
    pub gained_bytes: ByteSize,
    pub ended_at: Moment,
}

impl ClearedAlone {
    const IS_ONE_WITHIN_MS: i64 = 60 * 60 * 1_000;

    fn after(self, before: Option<Self>) -> Self {
        let is_one = |before: &Self| {
            self.ended_at.epoch_ms() - before.ended_at.epoch_ms() < Self::IS_ONE_WITHIN_MS
        };
        let gained = before.filter(is_one).map_or(0, |it| it.gained_bytes.get());
        Self {
            gained_bytes: ByteSize::of(gained.saturating_add(self.gained_bytes.get())),
            ..self
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DiskRoom {
    pub total: ByteSize,
    pub free: ByteSize,
    pub is_low: bool,
}

const FULL_BELOW: u64 = 5_000_000_000;

/// Under a tenth of the disk; with rules for it, only once one of them can clear no more or is no longer
/// checked. Each rule comes as its last check, `None` before the first. A disk that is all but full is
/// low whatever a rule does.
fn is_low(disk: Volume, rules: &[Option<watch::Watched>]) -> bool {
    let is_under_a_tenth = disk.free < disk.total / 10;
    if rules.is_empty() || disk.free < FULL_BELOW {
        return is_under_a_tenth || disk.free < FULL_BELOW;
    }
    let mut checked = rules.iter().flatten();
    checked.any(|rule| {
        rule.is_running_out || (is_under_a_tenth && (rule.has_failed || rule.is_missed()))
    })
}

#[derive(Clone, Default)]
struct OfRepository {
    /// A figure nobody asks after is given up, whatever is asked of another repository.
    asked_at: Option<Instant>,
    figure: Option<BuildOutputFigure>,
    /// What the last readings counted, the oldest first. A clear leaves them: a folder that went is not there
    /// to go again.
    counted: Vec<Arc<Counted>>,
    last_clear: Option<LastBuildOutputClear>,
    /// How many clears were told as ended: whether one ended since is no question for a clock that a
    /// person may set back.
    clears_ended: u64,
}

impl BuildOutput {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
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

    pub(super) fn is_by_rule(&self) -> bool {
        self.1.is_some()
    }

    /// One no other thing has, in this Atlas or another.
    fn name(&self) -> String {
        let n = self.0.names.fetch_add(1, Ordering::Relaxed);
        format!("{}-{n}", self.0.started_at.epoch_ms())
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
            started_at: this_moment(),
            names: AtomicU64::new(1),
            wake: Notify::new(),
        };
        Self(Arc::new(shared), None)
    }

    /// `root` is a repository the person granted.
    pub(super) fn read(
        &self,
        root: &Path,
        reads_figure: bool,
        reads_worktrees: bool,
    ) -> BuildOutputRead {
        let not_offered = |why| BuildOutputRead::NotOffered { why };
        let Some(computer) = &self.0.computer else {
            return not_offered(WhyNotOffered::System);
        };
        let volume = match computer.volume(root) {
            Ok(volume) if volume.is_local_apfs => volume,
            Ok(_) => return not_offered(WhyNotOffered::Volume),
            Err(_) => return not_offered(WhyNotOffered::Unread),
        };
        let repository = repository_folder(root);
        {
            let mut now = self.now();
            let of_this = now.repositories.entry(repository.clone()).or_default();
            of_this.asked_at = Some(Instant::now());
            now.opened.insert(repository.clone(), root.to_path_buf());
        }
        if reads_figure || reads_worktrees {
            self.measure(root, reads_worktrees);
        }
        let rule = self.rule_told(&repository, volume.total);
        let has_rule = rule.as_ref().is_some_and(|rule| rule.keeps_free.is_some());
        let now = self.now();
        let rules = has_rule.then(|| now.watched.get(&repository).copied());
        let measuring = now.measuring.as_ref().filter(|one| one.root == root);
        let told = now
            .repositories
            .get(&repository)
            .cloned()
            .unwrap_or_default();
        BuildOutputRead::Offered {
            disk_bytes: ByteSize::of(volume.total),
            free_bytes: ByteSize::of(volume.free),
            is_low: is_low(volume, rules.as_slice()),
            figure: told.figure.map(Box::new),
            is_measuring: measuring.is_some(),
            counted: measuring.map_or_else(Vec::new, |one| one.counted.clone()),
            clearing: now.clearing_in(&repository),
            last_clear: told.last_clear,
            rule,
        }
    }

    /// `None` where the file could not be read: the page then shows no rule to change.
    fn rule_told(&self, repository: &Path, disk_bytes: u64) -> Option<BuildOutputRuleTold> {
        let keeps_free = self.0.rules.of(repository).ok()?;
        let watched = self.now().watched.get(repository).copied();
        let watched = watched.filter(|_| keeps_free.is_some());
        Some(BuildOutputRuleTold {
            keeps_free: keeps_free.map(Amount::into),
            choices: rule::choices(disk_bytes).map(Amount::into).to_vec(),
            checked_at: watched.map(|watched| watched.checked_at),
            is_running_out: watched.is_some_and(|watched| watched.is_running_out),
            has_failed: watched.is_some_and(|watched| watched.has_failed),
        })
    }

    pub(super) fn rule_of(&self, root: &Path) -> Result<Option<Amount>, RuleNotSet> {
        let rule = self.0.rules.of(&repository_folder(root));
        rule.map_err(|_| RuleNotSet::NotWritten)
    }

    /// A clear the rule began asks for it again before each folder, so this ends one too.
    pub(super) fn set_rule(&self, root: &Path, keep: Option<Amount>) -> Result<(), RuleNotSet> {
        let repository = repository_folder(root);
        let rule = keep.map(|amount| Rule {
            amount,
            folder: root.to_path_buf(),
        });
        let set = self.0.rules.set(&repository, rule);
        set.map_err(|_| RuleNotSet::NotWritten)?;
        self.check_soon(&repository);
        Ok(())
    }

    #[cfg(all(target_os = "macos", any(test, feature = "test-hooks")))]
    pub fn rule_file(&self) -> PathBuf {
        self.0.rules.file().expect("a folder of its own")
    }

    /// Whether `amount` is one of the amounts offered for the disk of `root`.
    pub(super) fn offers(&self, root: &Path, amount: Amount) -> bool {
        let computer = self.0.computer.as_ref();
        let volume = computer.and_then(|computer| computer.volume(root).ok());
        volume.is_some_and(|disk| disk.is_local_apfs && rule::choices(disk.total).contains(&amount))
    }

    /// Ends the clear `clear_id` after the folder that goes now, and no other. One that has not begun, as while
    /// it waits for another, takes no folder.
    pub(super) fn stop(&self, clear_id: &str) {
        self.now().stop(&ClearId(clear_id.to_owned()));
    }

    pub(super) fn has_a_rule(&self) -> bool {
        self.0.rules.all().is_ok_and(|rules| !rules.is_empty())
    }

    pub(super) fn gained_by_rules(&self) -> ByteSize {
        ByteSize::of(self.now().gained_by_rules)
    }

    /// `None` until a rule cleared something since Atlas started.
    pub fn cleared_alone(&self) -> Option<ClearedAlone> {
        self.now().cleared_alone
    }

    /// The room on the disk that holds `folder`, as Work judges it for every rule on that disk together.
    /// `None` where it is no disk of this computer, or did not answer.
    pub fn room_around(&self, folder: &Path) -> Option<DiskRoom> {
        let computer = self.0.computer.as_ref()?;
        let volume = computer.volume(folder).ok()?;
        let rules = self.0.rules.all().unwrap_or_default();
        let of_this_disk = rules.into_keys().filter(|of| {
            let other = computer.volume(of);
            other.is_ok_and(|other| other.device == volume.device)
        });
        let of_this_disk: Vec<_> = of_this_disk.collect();
        let now = self.now();
        let checks = of_this_disk.iter().map(|of| now.watched.get(of).copied());
        Some(DiskRoom {
            total: ByteSize::of(volume.total),
            free: ByteSize::of(volume.free),
            is_low: is_low(volume, &checks.collect::<Vec<_>>()),
        })
    }

    /// The free space of the fullest disk on which a rule can clear no more.
    pub(super) fn runs_out(&self) -> Option<ByteSize> {
        let computer = self.0.computer.as_ref()?;
        let watched = self.now().watched.clone();
        let short = watched.iter().filter(|(_, watched)| watched.is_running_out);
        let free = short.filter_map(|(of, _)| Some(computer.volume(of).ok()?.free));
        free.min().map(ByteSize::of)
    }
}

impl Now {
    fn clearing_in(&self, repository: &Path) -> Option<BuildOutputClearing> {
        self.clearing.get(repository).map(|one| one.told.clone())
    }

    fn stop(&mut self, clear_id: &ClearId) {
        if let Some(is_stopped) = self.offered.get(clear_id).and_then(Weak::upgrade) {
            is_stopped.store(true, Ordering::Relaxed);
        }
        for one in self.clearing.values_mut() {
            if one.told.clear_id == *clear_id && one.told.phase == ClearPhase::Clearing {
                one.told.phase = ClearPhase::Stopping;
                self.stops += u64::from(one.is_by_rule);
            }
        }
    }
}

impl BuildOutput {
    fn phase(&self, repository: &Path) -> Option<ClearPhase> {
        self.now().clearing_in(repository).map(|one| one.phase)
    }

    fn is_quitting(&self) -> bool {
        self.0.is_quitting.load(Ordering::Relaxed)
    }

    fn now(&self) -> MutexGuard<'_, Now> {
        self.0.now.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// From here on nothing more is deleted or read: a delete under way ends before its next file.
pub fn stop_on_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(build_output) = app.try_state::<BuildOutput>() {
        build_output.0.is_quitting.store(true, Ordering::Relaxed);
        build_output.0.wake.notify_one();
    }
}

fn this_moment() -> Moment {
    let now = confined_files::epoch_milliseconds(SystemTime::now());
    Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999")
}
