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
use super::find::{Place, Surroundings, places_of};
use super::{
    BuildOutput, BuildOutputFigure, WhyOutputStays, WorktreeId, WorktreeOnDisk, this_moment,
};

/// A figure nobody asks after for this long is given up: it reads every file of every build.
const ASKED_WITHIN: Duration = Duration::from_secs(15);
/// 14 `target` folders with 1.5 million files, warm, at load 4: 32 s one at a time, 8 s four at once.
const READS_AT_ONCE: usize = 4;
const GIT: Duration = Duration::from_mins(2);

/// The mark that ends one reading.
pub(super) type GivenUp = Arc<AtomicBool>;

/// The one reading that goes on.
pub(super) struct Measuring {
    pub(super) root: PathBuf,
    reads_worktrees: bool,
    pub(super) given_up: GivenUp,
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
    /// folders go.
    pub(super) fn measure(&self, root: &Path, reads_worktrees: bool) {
        let mut now = self.now();
        let is_read_now = now
            .measuring
            .as_ref()
            .is_some_and(|one| one.root == root && (one.reads_worktrees || !reads_worktrees));
        if is_read_now || now.clearing.is_some() || self.is_quitting() {
            return;
        }
        let given_up = GivenUp::default();
        let begun = Measuring {
            root: root.to_path_buf(),
            reads_worktrees,
            given_up: Arc::clone(&given_up),
        };
        if let Some(before) = now.measuring.replace(begun) {
            before.given_up.store(true, Ordering::Relaxed);
        }
        drop(now);
        let (this, root) = (self.clone(), root.to_path_buf());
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
            let should_stop = || this.is_given_up(&given_up);
            let figure = figure_of(
                &root,
                &*computer,
                reads_worktrees,
                READS_AT_ONCE,
                &should_stop,
            );
            let mut now = this.now();
            // Asked with the lock held: a clear that began meanwhile made the figure untrue.
            if figure.is_some() && !given_up.load(Ordering::Relaxed) {
                let repository = repository_folder(&root);
                now.repositories.entry(repository).or_default().figure = figure;
            }
            drop(now);
            drop(reading);
        });
    }

    fn is_given_up(&self, given_up: &GivenUp) -> bool {
        let asked_at = self.now().asked_at;
        given_up.load(Ordering::Relaxed)
            || self.is_quitting()
            || asked_at.is_none_or(|at| at.elapsed() > ASKED_WITHIN)
    }
}

/// `None` when it was stopped, or Git took too long. The same whatever `threads` is: a file with names in
/// two folders is counted in neither, and for a worktree that holds both.
pub(super) fn figure_of(
    root: &Path,
    computer: &dyn Computer,
    reads_worktrees: bool,
    threads: usize,
    should_stop: &(dyn Fn() -> bool + Sync),
) -> Option<BuildOutputFigure> {
    let budget = Budget::of(GIT);
    let surroundings = Surroundings::of(root, computer);
    let mut read = Vec::new();
    let mut parts = Vec::new();
    let mut has_output = false;
    for (worktree, id) in surroundings.worktrees_with_ids() {
        if should_stop() {
            return None;
        }
        let is_read_whole = reads_worktrees && surroundings.is_on_its_disk(worktree, computer);
        let of_one = Arc::new(Mutex::new(WorktreeRead {
            id,
            held: is_read_whole.then(Held::default),
            candidates: Vec::new(),
            stays: Vec::new(),
        }));
        let mut left_out: Vec<PathBuf> = surroundings
            .worktrees()
            .filter(|other| *other != worktree && other.starts_with(worktree))
            .map(Path::to_path_buf)
            .collect();
        for place in places_of(worktree, &budget).ok()? {
            has_output = true;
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
                Err(kept) => locked(&of_one).stays.push(kept.into()),
            }
        }
        if is_read_whole {
            let folder = worktree.clone();
            parts.push((Arc::clone(&of_one), Part::Rest { folder, left_out }));
        }
        read.push(of_one);
    }
    let was_stopped = AtomicBool::new(false);
    let next = AtomicUsize::new(0);
    computer.on_utility_threads(threads.min(parts.len()), &|| {
        while let Some((of_one, part)) = parts.get(next.fetch_add(1, Ordering::Relaxed)) {
            let held = match part {
                Part::Profile(place, _) => {
                    computer.held_alone(&place.parts(Step::WholeProfile), &[], should_stop)
                }
                Part::Rest { folder, left_out } => {
                    computer.held_alone(slice::from_ref(folder), left_out, should_stop)
                }
            };
            if matches!(held, Ok(None)) {
                return was_stopped.store(true, Ordering::Relaxed);
            }
            locked(of_one).add(part, held.ok().flatten());
        }
    });
    if was_stopped.into_inner() {
        return None;
    }
    let read: Vec<_> = read.iter().map(|of_one| locked(of_one)).collect();
    let now = SystemTime::now();
    let all = |step| {
        let returned = read.iter().map(|read| read.returned_by(step, now));
        ByteSize::of(returned.fold(0, u64::saturating_add))
    };
    Some(BuildOutputFigure {
        incremental_bytes: all(Step::Incremental),
        whole_profile_bytes: all(Step::WholeProfile),
        has_output,
        worktrees: reads_worktrees.then(|| read.iter().map(|read| read.told(now)).collect()),
        read_at: this_moment(),
    })
}

fn locked<'a, 'b>(read: &'a Mutex<WorktreeRead<'b>>) -> MutexGuard<'a, WorktreeRead<'b>> {
    read.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What one thread reads at a time. Each file of a worktree is in one of them.
enum Part {
    /// With when it was last used.
    Profile(Place, SystemTime),
    Rest {
        folder: PathBuf,
        left_out: Vec<PathBuf>,
    },
}

struct WorktreeRead<'a> {
    id: &'a str,
    /// `None` where it is not read whole, and once a part of it could not be read.
    held: Option<Held>,
    candidates: Vec<Candidate>,
    stays: Vec<WhyOutputStays>,
}

impl WorktreeRead<'_> {
    fn add(&mut self, part: &Part, held: Option<Held>) {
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
        self.held = self.held.take().zip(held).map(|(all, held)| all.with(held));
    }

    fn returned_by(&self, step: Step, now: SystemTime) -> u64 {
        let folders = clearable(step, &self.candidates, now).map(|clear| clear.returned);
        folders.fold(0, u64::saturating_add)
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
            whole_profile_bytes: ByteSize::of(self.returned_by(step, now)),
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
    ) -> std::io::Result<Option<Self>> {
        let held = computer.held_alone(&place.parts(step), &[], should_stop)?;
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
