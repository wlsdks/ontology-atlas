use std::cell::Cell;
use std::collections::{BTreeSet, HashMap};
use std::ffi::CStr;
use std::io;
use std::path::{Path, PathBuf};
use std::slice;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use atlas_contract::{Budget, ByteSize};
use build_output::{Candidate, Kept, Step, Tool, clearable};
use confined_files::repository_folder;
use machine_calls::disk::Held;

use super::computer::Computer;
use super::counted::Counted;
use super::find::{Place, Surroundings, places_of};
use super::{
    BuildOutput, BuildOutputFigure, Now, ReadingId, WhyOutputStays, WorktreeCounted, WorktreeId,
    WorktreeOnDisk, this_moment,
};

/// A figure nobody asks after for this long is given up: it reads every file of every build.
const ASKED_WITHIN: Duration = Duration::from_secs(15);
/// 14 `target` folders with 1.5 million files, warm, at load 4: 32 s one at a time, 8 s four at once.
const READS_AT_ONCE: usize = 4;
/// Bytes found in a folder until it is told of again, under a pixel of the bar drawn of it.
const TOLD_AGAIN_AFTER: u64 = 100_000_000;
const GIT: Duration = Duration::from_mins(2);
/// What package managers of JavaScript install into.
const NODE_MODULES: &CStr = c"node_modules";

/// The mark that ends one reading.
pub(super) type GivenUp = Arc<AtomicBool>;

/// The one reading that goes on.
pub(super) struct Measuring {
    pub(super) root: PathBuf,
    pub(super) repository: PathBuf,
    reads_worktrees: bool,
    pub(super) given_up: GivenUp,
    /// What it counted so far, in the order the worktrees were begun.
    pub(super) counted: Vec<WorktreeCounted>,
}

impl Measuring {
    fn take(&mut self, counted: WorktreeCounted) {
        let worktree = &counted.worktree_id;
        match self
            .counted
            .iter_mut()
            .find(|one| one.worktree_id == *worktree)
        {
            Some(before) => *before = counted,
            None => self.counted.push(counted),
        }
    }
}

/// Ends its reading when it is dropped, a panic included, so the page does not wait for ever.
struct Reading<'a> {
    of: &'a BuildOutput,
    given_up: GivenUp,
}

impl Drop for Reading<'_> {
    fn drop(&mut self) {
        let mut now = self.of.now();
        let is_this_one = |one: &Measuring| Arc::ptr_eq(&one.given_up, &self.given_up);
        if now.measuring.as_ref().is_some_and(is_this_one) {
            now.measuring = None;
        }
    }
}

impl BuildOutput {
    /// Begins to read the figure of `root`, and of its worktrees where asked, unless that is being read or
    /// folders of its repository go. A reading of another root is given up for it.
    pub(super) fn measure(&self, root: &Path, reads_worktrees: bool) {
        let repository = repository_folder(root);
        self.measure_now(&mut self.now(), root, &repository, reads_worktrees);
    }

    /// The same with the lock held, so that no page is told of a clear that ended and of no reading yet.
    pub(super) fn measure_now(
        &self,
        now: &mut Now,
        root: &Path,
        repository: &Path,
        reads_worktrees: bool,
    ) {
        let is_read_now = now
            .measuring
            .as_ref()
            .is_some_and(|one| one.root == root && (one.reads_worktrees || !reads_worktrees));
        if is_read_now || now.clearing.contains_key(repository) || self.is_quitting() {
            return;
        }
        let given_up = GivenUp::default();
        let begun = Measuring {
            root: root.to_path_buf(),
            repository: repository.to_path_buf(),
            reads_worktrees,
            given_up: Arc::clone(&given_up),
            counted: Vec::new(),
        };
        if let Some(before) = now.measuring.replace(begun) {
            before.given_up.store(true, Ordering::Relaxed);
        }
        let (this, root) = (self.clone(), root.to_path_buf());
        let repository = repository.to_path_buf();
        tauri::async_runtime::spawn_blocking(move || {
            let Some(computer) = this.0.computer.clone() else {
                return;
            };
            let reading = Reading {
                of: &this,
                given_up: Arc::clone(&given_up),
            };
            let one = &this.0.reads_one;
            let _one = one.lock().unwrap_or_else(PoisonError::into_inner);
            let should_stop = || this.is_given_up(&repository, &given_up);
            let read = figure_of(
                &root,
                &*computer,
                Counted::new(ReadingId(this.name()), reads_worktrees),
                READS_AT_ONCE,
                &should_stop,
                &|counted| this.take_counted(&given_up, counted),
            );
            let mut now = this.now();
            // Asked with the lock held: a clear that began meanwhile made the figure untrue.
            if let Some((figure, counted)) = read
                && !given_up.load(Ordering::Relaxed)
            {
                let of_this = now.repositories.entry(repository.clone()).or_default();
                of_this.figure = Some(figure);
                of_this.keep(counted);
            }
            drop(now);
            drop(reading);
        });
    }

    fn take_counted(&self, given_up: &GivenUp, counted: WorktreeCounted) {
        let mut now = self.now();
        let of_this = now.measuring.as_mut();
        if let Some(one) = of_this.filter(|one| Arc::ptr_eq(&one.given_up, given_up)) {
            one.take(counted);
        }
    }

    fn is_given_up(&self, repository: &Path, given_up: &GivenUp) -> bool {
        let asked_at = self
            .now()
            .repositories
            .get(repository)
            .and_then(|of| of.asked_at);
        given_up.load(Ordering::Relaxed)
            || self.is_quitting()
            || asked_at.is_none_or(|at| at.elapsed() > ASKED_WITHIN)
    }
}

/// The figure, and in `counted` the folders it counted; the worktrees are read where that is to have them,
/// and `tell` hears of each as it grows.
/// `None` when it was stopped, or Git took too long. The same whatever `threads` is: a file with names in
/// two folders is counted in neither, and for a worktree that holds both.
pub(super) fn figure_of(
    root: &Path,
    computer: &dyn Computer,
    mut counted: Counted,
    threads: usize,
    should_stop: &(dyn Fn() -> bool + Sync),
    tell: &(dyn Fn(WorktreeCounted) + Sync),
) -> Option<(BuildOutputFigure, Counted)> {
    let reads_worktrees = counted.has_worktrees;
    let budget = Budget::of(GIT);
    let surroundings = Surroundings::of(root, computer);
    let mut read = Vec::new();
    let mut parts = Vec::new();
    let mut has_output = false;
    let mut identities = HashMap::new();
    for (worktree, id) in surroundings.worktrees_with_ids() {
        if should_stop() {
            return None;
        }
        let is_read_whole = reads_worktrees && surroundings.is_on_its_disk(worktree, computer);
        let of_one = Arc::new(Mutex::new(WorktreeRead {
            id,
            held: is_read_whole.then(Held::default),
            under_way: 0,
            parts_left: 0,
            candidates: Vec::new(),
            kept_bytes: 0,
            stays: Vec::new(),
        }));
        let mut left_out: Vec<PathBuf> = surroundings
            .worktrees()
            .filter(|other| *other != worktree && other.starts_with(worktree))
            .map(Path::to_path_buf)
            .collect();
        let mut targets = BTreeSet::new();
        for place in places_of(worktree, &budget).ok()? {
            has_output = true;
            targets.insert(place.target());
            // Before its size is read: what takes its place meanwhile is not counted.
            identities.extend(Some(place.profile.clone()).zip(place.identity()));
            // What is unused long enough for the first step may be for the second.
            match surroundings.check(&place, Step::Incremental, computer) {
                Ok(last_used) => {
                    left_out.extend(place.parts(Step::WholeProfile));
                    parts.push((Arc::clone(&of_one), Part::Profile(place, last_used)));
                }
                // Little that was used just now stays because it is little: a clear leaves such a folder.
                Err(Kept::RecentlyUsed) if is_read_whole => {
                    left_out.extend(place.parts(Step::WholeProfile));
                    let just_now = SystemTime::now();
                    parts.push((Arc::clone(&of_one), Part::Profile(place, just_now)));
                }
                Err(kept) => {
                    locked(&of_one).stays.push(kept.into());
                    // One on another disk stays in the rest, which then cannot be read.
                    if is_read_whole && kept != Kept::OtherVolume {
                        left_out.extend(place.parts(Step::WholeProfile));
                        parts.push((Arc::clone(&of_one), Part::KeptProfile(place)));
                    }
                }
            }
        }
        if is_read_whole {
            targets.retain(|target| surroundings.is_on_its_disk(target, computer));
            left_out.extend(targets.iter().cloned());
            let left_out: Arc<[PathBuf]> = left_out.into();
            for folder in targets {
                let left_out = Arc::clone(&left_out);
                parts.push((Arc::clone(&of_one), Part::RestOfTarget { folder, left_out }));
            }
            let folder = worktree.clone();
            parts.push((Arc::clone(&of_one), Part::Rest { folder, left_out }));
        }
        read.push(of_one);
    }
    for (of_one, _) in &parts {
        locked(of_one).parts_left += 1;
    }
    let was_stopped = AtomicBool::new(false);
    let next = AtomicUsize::new(0);
    computer.on_utility_threads(threads.min(parts.len()), &|| {
        while let Some((of_one, part)) = parts.get(next.fetch_add(1, Ordering::Relaxed)) {
            let told = Cell::new(0);
            // Whoever draws it sees it grow, also where one part is all there is.
            let grows = |found: u64| {
                let more = found.saturating_sub(told.get());
                if more >= TOLD_AGAIN_AFTER {
                    told.set(found);
                    let mut read = locked(of_one);
                    read.under_way = read.under_way.saturating_add(more);
                    read.counted().into_iter().for_each(tell);
                }
                should_stop()
            };
            let held = part.held(computer, &grows);
            if matches!(held, Ok(None)) {
                return was_stopped.store(true, Ordering::Relaxed);
            }
            let mut read = locked(of_one);
            read.under_way = read.under_way.saturating_sub(told.get());
            read.add(part, held.ok().flatten());
            // With the lock held, or an older count of another thread could come after.
            read.counted().into_iter().for_each(tell);
        }
    });
    if was_stopped.into_inner() {
        return None;
    }
    let now = SystemTime::now();
    for of_one in &read {
        counted.add(&locked(of_one).candidates, &identities, now);
    }
    let figure = summed(&read, &counted, has_output, now);
    Some((figure, counted))
}

/// What the page is told of `read`.
fn summed(
    read: &[Arc<Mutex<WorktreeRead>>],
    counted: &Counted,
    has_output: bool,
    now: SystemTime,
) -> BuildOutputFigure {
    let read: Vec<_> = read.iter().map(|of_one| locked(of_one)).collect();
    let all = |step| {
        let returned = read.iter().map(|read| read.returned_by(step, now));
        ByteSize::of(returned.fold(0, u64::saturating_add))
    };
    BuildOutputFigure {
        reading_id: counted.id.clone(),
        incremental_bytes: all(Step::Incremental),
        whole_profile_bytes: all(Step::WholeProfile),
        has_output,
        worktrees: counted
            .has_worktrees
            .then(|| read.iter().map(|read| read.told(now)).collect()),
        read_at: this_moment(),
    }
}

fn locked<'a, 'b>(read: &'a Mutex<WorktreeRead<'b>>) -> MutexGuard<'a, WorktreeRead<'b>> {
    read.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What one thread reads at a time. Each file of a worktree is in one of them.
enum Part {
    /// With when it was last used.
    Profile(Place, SystemTime),
    /// One that no clear takes now, whatever it holds.
    KeptProfile(Place),
    /// What a `target` holds beside its profiles.
    RestOfTarget {
        folder: PathBuf,
        left_out: Arc<[PathBuf]>,
    },
    Rest {
        folder: PathBuf,
        left_out: Arc<[PathBuf]>,
    },
}

impl Part {
    fn held(
        &self,
        computer: &dyn Computer,
        should_stop: &dyn Fn(u64) -> bool,
    ) -> io::Result<Option<Held>> {
        match self {
            Self::Profile(place, _) | Self::KeptProfile(place) => {
                computer.held_alone(&place.parts(Step::WholeProfile), &[], None, should_stop)
            }
            Self::RestOfTarget { folder, left_out } => {
                computer.held_alone(slice::from_ref(folder), left_out, None, should_stop)
            }
            Self::Rest { folder, left_out } => {
                let apart = Some(NODE_MODULES);
                computer.held_alone(slice::from_ref(folder), left_out, apart, should_stop)
            }
        }
    }
}

struct WorktreeRead<'a> {
    id: &'a str,
    /// `None` where it is not read whole, and once a part of it could not be read.
    held: Option<Held>,
    /// Bytes found by then in the parts that are being read.
    under_way: u64,
    parts_left: usize,
    candidates: Vec<Candidate>,
    /// Of the profiles that are no candidates.
    kept_bytes: u64,
    stays: Vec<WhyOutputStays>,
}

impl WorktreeRead<'_> {
    fn counted(&self) -> Option<WorktreeCounted> {
        let held = self.held.as_ref()?;
        Some(WorktreeCounted {
            worktree_id: WorktreeId(self.id.to_string()),
            held_bytes: ByteSize::of(held.total().saturating_add(self.under_way)),
            is_whole: self.parts_left == 0,
        })
    }

    fn add(&mut self, part: &Part, held: Option<Held>) {
        self.parts_left -= 1;
        if let Part::Profile(place, last_used) = part {
            match &held {
                Some(held) => {
                    let sizes = Sizes::read(held, Step::WholeProfile);
                    self.candidates
                        .push(sizes.candidate(place.clone(), *last_used));
                }
                // One that cannot be read, or that spans two volumes, is not cleared either.
                None => self.stays.push(WhyOutputStays::Untold),
            }
        }
        if let (Part::KeptProfile(_), Some(held)) = (part, &held) {
            self.kept_bytes = self.kept_bytes.saturating_add(held.total());
        }
        self.held = self.held.take().zip(held).map(|(all, held)| all.with(held));
    }

    fn returned_by(&self, step: Step, now: SystemTime) -> u64 {
        let folders = clearable(step, &self.candidates, now).map(|clear| clear.returned);
        folders.fold(0, u64::saturating_add)
    }

    /// The build output that a clear of whole profiles at `now` leaves.
    fn staying(&self, now: SystemTime) -> u64 {
        let read = self.candidates.iter().filter_map(|one| one.whole);
        let all = read.fold(self.kept_bytes, u64::saturating_add);
        all.saturating_sub(self.returned_by(Step::WholeProfile, now))
    }

    fn told(&self, now: SystemTime) -> WorktreeOnDisk {
        let step = Step::WholeProfile;
        let stays = self.candidates.iter().filter_map(|candidate| {
            // A clear leaves the folder with its lock file.
            if candidate.whole == Some(0) {
                None
            } else if candidate.is_too_small(step) {
                Some(WhyOutputStays::TooSmall)
            } else {
                step.unused(candidate.last_used, now).err().map(Into::into)
            }
        });
        WorktreeOnDisk {
            worktree_id: WorktreeId(self.id.to_string()),
            held_bytes: self.held.as_ref().map(|held| ByteSize::of(held.total())),
            node_modules_bytes: self.held.as_ref().map(|held| ByteSize::of(held.apart())),
            whole_profile_bytes: ByteSize::of(self.returned_by(step, now)),
            staying_output_bytes: self.held.as_ref().map(|_| ByteSize::of(self.staying(now))),
            output_stays: self.stays.iter().copied().chain(stays).min(),
        }
    }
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
    ) -> io::Result<Option<Self>> {
        let held = computer.held_alone(&place.parts(step), &[], None, &|_| should_stop())?;
        Ok(held.map(|held| Self::read(&held, step)))
    }

    fn read(held: &Held, step: Step) -> Self {
        Self {
            incremental: held.so_far().first().copied().unwrap_or_default(),
            whole: (step == Step::WholeProfile).then(|| held.total()),
        }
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
