use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use act_door::{Became, Offered, Record};
use atlas_contract::{Budget, ByteSize, Halt};
use build_output::{Step, next_of};
use confined_files::{ClearEnd, ClearStep, HeldProfile, HeldProfileError, repository_folder};
use sha2::{Digest, Sha256};

use super::computer::Computer;
use super::counted::Counted;
use super::find::{Place, Surroundings, checked_again, places_of};
use super::measuring::{Measuring, Sizes};
use super::{
    BuildOutput, BuildOutputClearing, BuildOutputStep, BuildOutputToClear, ClearEnding, ClearId,
    ClearPhase, ClearUnderWay, ClearedAlone, ClearedExtent, ClearedFolder, ClearingStep,
    FolderNotCleared, LastBuildOutputClear, Now, WorktreeId, this_moment,
};
use agents_at_work::asked_repository::AskedRepository;
use git_calls::worktree_places::open_regular_no_follow;

/// Of `Cargo.lock` and Cargo's note about the compiler: the largest seen are under a tenth of it.
const NOTE_CAP_BYTES: u64 = 8 * 1024 * 1024;

/// One profile folder of a press.
pub(crate) struct Folder {
    place: Place,
    press: Arc<Press>,
}

/// One press, held by each of its folders: it ends when the last of them is let go.
struct Press {
    of: BuildOutput,
    computer: Arc<dyn Computer>,
    root: PathBuf,
    repository: PathBuf,
    step: Step,
    /// What the reading a person pressed from counted; `None` for a clear of the rule.
    counted: Option<Arc<Counted>>,
    clear_id: ClearId,
    is_stopped: Arc<AtomicBool>,
    tally: Mutex<Tally>,
}

#[derive(Clone, Copy, Default)]
struct Tally {
    /// What was free as the first folder had its turn; `None` before.
    free_before: Option<u64>,
    cleared: u64,
    /// Folders with something that could not be deleted, those of which a part went included.
    failed: u64,
    /// Bytes the disk should have gained.
    returned: u64,
}

impl From<BuildOutputStep> for Step {
    fn from(step: BuildOutputStep) -> Self {
        match step {
            BuildOutputStep::Incremental => Self::Incremental,
            BuildOutputStep::WholeProfile => Self::WholeProfile,
        }
    }
}

impl From<Step> for ClearingStep {
    fn from(step: Step) -> Self {
        match step {
            Step::Incremental => Self::Incremental,
            Step::WholeProfile => Self::WholeProfile,
        }
    }
}

/// Too small to clear, or not to be deleted. The rule comes back every few minutes, and each folder it
/// begins costs two lines in a log that keeps only its newest part.
#[derive(Default)]
pub(super) struct LeftAlone(HashMap<(PathBuf, Step), (SystemTime, Instant)>);

impl LeftAlone {
    /// Until a build uses the folder again, or for a day: its size changes with copies of it elsewhere.
    const FOR: Duration = Duration::from_hours(24);

    fn holds(&self, place: &Place, step: Step, last_used: SystemTime) -> bool {
        let found = self.0.get(&(place.profile.clone(), step));
        found.is_some_and(|(used, since)| *used == last_used && since.elapsed() < Self::FOR)
    }

    fn add(&mut self, place: &Place, step: Step, last_used: SystemTime) {
        self.0.retain(|_, (_, since)| since.elapsed() < Self::FOR);
        let folder = (place.profile.clone(), step);
        self.0.insert(folder, (last_used, Instant::now()));
    }
}

type Folders = Offered<BuildOutputToClear, Folder, SystemTime>;

impl BuildOutput {
    /// Every folder that `step` may clear now in a worktree whose id `is_asked`, the longest unused first: of
    /// those that `reading` counted, or of all where there is none, as for the rule. How much each returns is
    /// read at its turn.
    pub(crate) fn offer_folders(
        &self,
        root: &Path,
        step: BuildOutputStep,
        is_asked: &dyn Fn(&str) -> bool,
        reading: Option<&str>,
        budget: &Budget,
    ) -> Result<Folders, Halt<FolderNotCleared>> {
        let not_offered = Halt::Refused(FolderNotCleared::NotOffered);
        let computer = self.0.computer.clone().ok_or(not_offered)?;
        let volume = computer.volume(root);
        if !volume.is_ok_and(|volume| volume.is_local_apfs) {
            return Err(Halt::Refused(FolderNotCleared::NotOffered));
        }
        let step = Step::from(step);
        let repository = repository_folder(root);
        let counted = match reading {
            Some(id) => Some(
                self.counted_by(&repository, id)
                    .ok_or(Halt::Refused(FolderNotCleared::ReadingUnknown))?,
            ),
            None => None,
        };
        let is_counted = |place: &Place| {
            let counted = counted.as_ref();
            counted.is_none_or(|counted| counted.holds(place, step))
        };
        let surroundings = Surroundings::of(root, &*computer);
        let mut found = Vec::new();
        let worktrees = surroundings.worktrees_with_ids().iter();
        for (worktree, id) in worktrees.filter(|(_, id)| is_asked(id)) {
            found.extend(
                places_of(worktree, budget)?
                    .into_iter()
                    .filter(is_counted)
                    .filter_map(|place| {
                        let mut parts = place.parts(step).into_iter();
                        parts.find(|part| part.exists())?;
                        let last_used = surroundings.check(&place, step, &*computer).ok()?;
                        Some((place, last_used, id.clone()))
                    }),
            );
        }
        if self.1.is_some() {
            let now = self.now();
            found.retain(|(place, last_used, _)| !now.left_alone.holds(place, step, *last_used));
        }
        if found.is_empty() {
            self.told_as_ended(&repository, ClearEnding::NothingToClear);
            return Err(Halt::Refused(FolderNotCleared::NothingToClear));
        }
        found.sort_by_key(|(_, last_used, _)| *last_used);
        let worktree_ids = found.iter().map(|(_, _, id)| WorktreeId(id.clone()));
        let worktree_ids = worktree_ids.collect();
        let clear_id = ClearId(self.name());
        let is_stopped = Arc::new(AtomicBool::new(false));
        {
            let offered = &mut self.now().offered;
            offered.retain(|_, one| one.strong_count() > 0);
            offered.insert(clear_id.clone(), Arc::downgrade(&is_stopped));
        }
        let press = Arc::new(Press {
            of: self.clone(),
            computer,
            root: root.to_path_buf(),
            repository,
            step,
            counted,
            clear_id: clear_id.clone(),
            is_stopped,
            tally: Mutex::default(),
        });
        let folder = |(place, last_used, _)| {
            let press = Arc::clone(&press);
            (Folder { place, press }, last_used)
        };
        Ok(Offered {
            shown: BuildOutputToClear {
                clear_id,
                worktree_ids,
            },
            targets: found.into_iter().map(folder).collect(),
        })
    }

    fn told_as_ended(&self, repository: &Path, ending: ClearEnding) {
        // A rule that finds nothing says nothing: what it or a press cleared before stands.
        if self.1.is_some() && ending == ClearEnding::NothingToClear {
            return;
        }
        let ended_at = this_moment();
        let mut now = self.now();
        if self.1.is_some()
            && let ClearEnding::Cleared { gained_bytes }
            | ClearEnding::ClearedInPart { gained_bytes } = ending
        {
            now.gained_by_rules = now.gained_by_rules.saturating_add(gained_bytes.get());
            let cleared = ClearedAlone {
                gained_bytes,
                ended_at,
            };
            now.cleared_alone = Some(cleared.after(now.cleared_alone));
        }
        let told = now
            .repositories
            .entry(repository.to_path_buf())
            .or_default();
        told.clears_ended += 1;
        told.last_clear = Some(LastBuildOutputClear {
            ended_at,
            ending,
            is_by_rule: self.1.is_some(),
        });
    }
}

impl Folder {
    /// Repeats every check of the rule, and says when the folder was last used.
    pub(crate) fn look(&self) -> Result<SystemTime, FolderNotCleared> {
        if !self.press.goes_on() {
            return Err(FolderNotCleared::Stopped);
        }
        if self.press.of.has_made_room(self.press.free_soon()) {
            return Err(FolderNotCleared::Stays);
        }
        self.check()
    }

    fn check(&self) -> Result<SystemTime, FolderNotCleared> {
        if !self.press.is_wanted() {
            return Err(FolderNotCleared::Stopped);
        }
        let Press {
            root,
            step,
            computer,
            counted,
            ..
        } = &*self.press;
        if let Some(counted) = counted
            && !counted.holds(&self.place, *step)
        {
            return Err(FolderNotCleared::Stays);
        }
        checked_again(root, &self.place, *step, &**computer).map_err(|_| FolderNotCleared::Stays)
    }

    /// No path, and no name of a repository or a branch; the repository's mark says neither.
    pub(crate) fn recorded(&self, last_used: SystemTime) -> Record {
        let place = &self.place;
        let unused = SystemTime::now().duration_since(last_used);
        let mut record = Record::default()
            .in_repository(&self.press.root)
            .name("tool", "cargo")
            .name(
                "step",
                match self.press.step {
                    Step::Incremental => "incremental",
                    Step::WholeProfile => "whole-profile",
                },
            )
            .place("profile", &place.profile)
            .number("unused-min", unused.unwrap_or_default().as_secs() / 60);
        let below = place.profile.strip_prefix(place.target()).ok();
        let platform = below.and_then(Path::parent);
        let platform = platform.and_then(Path::to_str).unwrap_or("?");
        record = record.name(
            "platform",
            match platform {
                "" => "host",
                named if is_platform(named) => named,
                // A name the person gave: `CARGO_TARGET_DIR=target/acme` ends up here.
                _ => "other",
            },
        );
        if let Some(free) = self.press.free() {
            record = record.number("free-bytes", free);
        }
        if let Some(compiler) = compiler_of(&place.target()) {
            record = record.name("compiler", &compiler);
        }
        if let Some(lock) = read_note(&place.package.join("Cargo.lock")) {
            let digest: [u8; 32] = Sha256::digest(&lock).into();
            let first = digest.first_chunk().copied().map_or(0, u64::from_be_bytes);
            record = record.name("cargo-lock", &format!("{first:016x}"));
        }
        record
    }

    /// Deletes what the step names, with Cargo's locks held. A folder that a build or a program took
    /// since the look stays.
    pub(crate) fn clear(&self, seen: SystemTime) -> Became<ClearedFolder, FolderNotCleared> {
        match self.cleared(seen) {
            Ok((extent, returned)) => {
                self.press.count(|tally| {
                    tally.cleared += 1;
                    tally.returned = tally.returned.saturating_add(returned);
                    tally.failed += u64::from(extent == ClearedExtent::Partly);
                });
                Became::Done(ClearedFolder {
                    free_bytes: self.press.free().map(ByteSize::of),
                    extent,
                })
            }
            Err(refused) => {
                if refused == FolderNotCleared::DeleteFailed {
                    self.press.count(|tally| tally.failed += 1);
                    self.is_left_alone(seen);
                }
                Became::NotDone(refused)
            }
        }
    }

    fn is_left_alone(&self, seen: SystemTime) {
        let mut now = self.press.of.now();
        now.left_alone.add(&self.place, self.press.step, seen);
    }

    /// Bytes the disk gains when the step's folders go now.
    fn returned_by(&self, should_stop: &dyn Fn() -> bool) -> Option<u64> {
        let folders = self.place.parts(self.press.step);
        let held = self
            .press
            .computer
            .held_alone(&folders, &[], None, &|_| should_stop());
        Some(held.ok()??.total())
    }

    fn cleared(&self, seen: SystemTime) -> Result<(ClearedExtent, u64), FolderNotCleared> {
        let Press {
            of,
            computer,
            step,
            counted,
            ..
        } = &*self.press;
        let should_stop = || of.is_quitting();
        // Before the locks: it reads every file, and a build waits for them.
        let sizes = Sizes::of(&self.place, *step, &**computer, &should_stop)
            .map_err(|_| FolderNotCleared::DeleteFailed)?
            .ok_or(FolderNotCleared::Stopped)?;
        let held = HeldProfile::hold(&self.place.profile).map_err(|refused| told(&refused))?;
        // A build that ended meanwhile let go of its locks, and its program may run now.
        if self.check()? != seen {
            return Err(FolderNotCleared::Stays);
        }
        let candidates = [sizes.candidate(self.place.clone(), seen)];
        let Some(clear) = next_of(*step, &candidates, SystemTime::now()) else {
            self.is_left_alone(seen);
            return Err(FolderNotCleared::Stays);
        };
        if let Some(counted) = counted
            && !counted.allows(&self.place, *step, clear.returned)
        {
            return Err(FolderNotCleared::Stays);
        }
        let step = match step {
            Step::Incremental => ClearStep::Incremental { last_used: seen },
            Step::WholeProfile => ClearStep::WholeProfile,
        };
        let end = held
            .clear(step, &should_stop)
            .map_err(|refused| told(&refused))?;
        let extent = match end {
            ClearEnd::Done => ClearedExtent::Whole,
            ClearEnd::Stopped => ClearedExtent::CutShort,
            ClearEnd::Partly => ClearedExtent::Partly,
        };
        let left = match extent {
            ClearedExtent::Whole => 0,
            _ => self.returned_by(&should_stop).unwrap_or(clear.returned),
        };
        Ok((extent, clear.returned.saturating_sub(left)))
    }
}

fn told(refused: &HeldProfileError) -> FolderNotCleared {
    match refused {
        HeldProfileError::NoLockFile
        | HeldProfileError::HeldByBuild
        | HeldProfileError::Replaced(_) => FolderNotCleared::Stays,
        HeldProfileError::StorageFull | HeldProfileError::Io(_) => FolderNotCleared::DeleteFailed,
        HeldProfileError::NotOffered => FolderNotCleared::NotOffered,
    }
}

impl Press {
    fn free(&self) -> Option<u64> {
        let volume = self.computer.volume(&self.root).ok()?;
        Some(volume.free)
    }

    /// What will be free once the disk shows all that went.
    fn free_soon(&self) -> Option<u64> {
        let free = self.free()?;
        let tally = self.tally();
        let free_before = tally.free_before.unwrap_or_default();
        Some(free.max(free_before.saturating_add(tally.returned)))
    }

    /// Nobody watches a clear of the rule: that the person still wants it, and still grants the folder,
    /// is asked again before each folder goes.
    fn is_wanted(&self) -> bool {
        let Some(keep) = self.of.1 else {
            return true;
        };
        let asked = AskedRepository::from(self.root.to_string_lossy().into_owned());
        self.of.still_keeps(&self.repository, keep) && asked.granted().is_ok()
    }

    fn is_stopped(&self) -> bool {
        self.is_stopped.load(Ordering::Relaxed)
    }

    fn count(&self, count: impl FnOnce(&mut Tally)) {
        count(&mut self.tally());
    }

    fn tally(&self) -> MutexGuard<'_, Tally> {
        self.tally.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// At each folder's turn; false once it was stopped. It begins at the first, since an offer nobody presses
    /// clears nothing and ends nothing, and never where it was stopped before that, as while it waited for another.
    fn goes_on(&self) -> bool {
        let mut tally = self.tally();
        if tally.free_before.is_some() {
            return !self.is_stopped();
        }
        let free = self.free().unwrap_or_default();
        let mut now = self.of.now();
        // A stop takes this lock, so none comes between.
        if self.is_stopped() {
            return false;
        }
        let under_way = ClearUnderWay {
            is_by_rule: self.of.is_by_rule(),
            told: BuildOutputClearing {
                clear_id: self.clear_id.clone(),
                phase: ClearPhase::Clearing,
                step: self.step.into(),
            },
        };
        now.clearing.insert(self.repository.clone(), under_way);
        let is_of_it = |one: &mut Measuring| one.repository == self.repository;
        if let Some(measuring) = now.measuring.take_if(is_of_it) {
            measuring.given_up.store(true, Ordering::Relaxed);
        }
        tally.free_before = Some(free);
        true
    }
}

/// The folders are done with, a panic included: from here the page is told how it went.
impl Drop for Press {
    fn drop(&mut self) {
        let tally = *self.tally();
        let Some(free_before) = tally.free_before else {
            return;
        };
        let ends = Ends {
            of: self.of.clone(),
            computer: Arc::clone(&self.computer),
            root: self.root.clone(),
            repository: self.repository.clone(),
            clear_id: self.clear_id.clone(),
            free_before,
            tally,
        };
        if tally.cleared == 0 {
            ends.tell(match tally.failed {
                0 if self.is_stopped() => None,
                0 => Some(ClearEnding::NothingToClear),
                _ => Some(ClearEnding::Failed),
            });
            return;
        }
        let mut now = self.of.now();
        if let Some(under_way) = now.clearing.get_mut(&self.repository)
            && under_way.told.clear_id == self.clear_id
        {
            under_way.told.phase = ClearPhase::AwaitingSpace;
        }
        now.repositories
            .entry(self.repository.clone())
            .or_default()
            .figure = None;
        drop(now);
        tauri::async_runtime::spawn_blocking(move || {
            let ending = ends.once_space_shows();
            ends.tell(Some(ending));
        });
    }
}

/// A press whose folders are done with.
struct Ends {
    of: BuildOutput,
    computer: Arc<dyn Computer>,
    root: PathBuf,
    repository: PathBuf,
    clear_id: ClearId,
    free_before: u64,
    tally: Tally,
}

impl Ends {
    /// False once a later press in the same repository began.
    fn is_under_way(&self, now: &Now) -> bool {
        let under_way = now.clearing.get(&self.repository);
        under_way.is_some_and(|one| one.told.clear_id == self.clear_id)
    }

    /// Space comes back a little after the delete, and other programs write meanwhile.
    fn once_space_shows(&self) -> ClearEnding {
        let settles_for = self.of.0.settles_for;
        let since = Instant::now();
        loop {
            let volume = self.computer.volume(&self.root);
            let free = volume.map_or(self.free_before, |volume| volume.free);
            let gained = free.saturating_sub(self.free_before);
            let gained_bytes = ByteSize::of(gained);
            if gained >= self.tally.returned / 10 {
                return match self.tally.failed {
                    0 => ClearEnding::Cleared { gained_bytes },
                    _ => ClearEnding::ClearedInPart { gained_bytes },
                };
            }
            let is_overtaken = !self.is_under_way(&self.of.now());
            if since.elapsed() >= settles_for || is_overtaken || self.of.is_quitting() {
                return match self.tally.failed {
                    0 => ClearEnding::FreeSpaceDidNotGrow,
                    _ => ClearEnding::ClearedInPart { gained_bytes },
                };
            }
            std::thread::sleep((settles_for / 30).min(Duration::from_secs(1)));
        }
    }

    /// `None` for a press that was stopped before it cleared anything: there is nothing to say of it.
    fn tell(&self, ending: Option<ClearEnding>) {
        if let Some(ending) = ending {
            self.of.told_as_ended(&self.repository, ending);
        }
        let mut now = self.of.now();
        if self.is_under_way(&now) {
            now.clearing.remove(&self.repository);
            // What is read now is another repository's, and its page waits for it.
            if now.measuring.is_none() {
                let (root, repository) = (&self.root, &self.repository);
                self.of.measure_now(&mut now, root, repository, false);
            }
        }
    }
}

/// Whether each word of `name` is one that Rust builds its platform names of, `aarch64-apple-darwin`.
fn is_platform(name: &str) -> bool {
    const PROCESSORS: [&str; 14] = [
        "aarch64",
        "arm",
        "arm64e",
        "armv7",
        "i586",
        "i686",
        "riscv32imac",
        "riscv64gc",
        "thumbv6m",
        "thumbv7em",
        "wasm32",
        "wasm32v1",
        "x86_64",
        "x86_64h",
    ];
    const OTHERS: [&str; 22] = [
        "android",
        "androideabi",
        "apple",
        "darwin",
        "eabi",
        "eabihf",
        "gnu",
        "gnueabihf",
        "ios",
        "linux",
        "macabi",
        "msvc",
        "musl",
        "none",
        "pc",
        "sim",
        "unknown",
        "wasip1",
        "wasip2",
        "windows",
        "elf",
        "freebsd",
    ];
    let mut words = name.split('-');
    words
        .next()
        .is_some_and(|first| PROCESSORS.contains(&first))
        && words.all(|word| OTHERS.contains(&word))
        && name.contains('-')
}

fn read_note(path: &Path) -> Option<Vec<u8>> {
    let mut held = Vec::new();
    let file = open_regular_no_follow(path)?;
    file.take(NOTE_CAP_BYTES).read_to_end(&mut held).ok()?;
    Some(held)
}

/// The version of the compiler that built last, from the note Cargo keeps in `target`: what
/// `rustc -vV` printed, `rustc 1.97.0 (…)` and more lines.
fn compiler_of(target: &Path) -> Option<String> {
    let note: serde_json::Value =
        serde_json::from_slice(&read_note(&target.join(".rustc_info.json"))?).ok()?;
    let printed = note.get("outputs")?.as_object()?.values();
    let mut said = printed.filter_map(|output| output.get("stdout")?.as_str());
    let version = said.find_map(|text| text.strip_prefix("rustc ")?.split(' ').next())?;
    let is_version = |sign: char| sign.is_ascii_alphanumeric() || matches!(sign, '.' | '-');
    (!version.is_empty() && version.chars().all(is_version)).then(|| version.to_string())
}
