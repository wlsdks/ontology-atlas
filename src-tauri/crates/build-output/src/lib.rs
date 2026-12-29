//! Which build output may be cleared, and which goes next when free space runs short.
//!
//! It touches nothing. The caller finds the profile folders, reads their times and sizes, and
//! deletes; this crate answers from what it is handed. The rule is that of
//! `docs/specs/2026-12-25-build-output.md`:
//!
//! - [`next`]: the rule the person set. Nothing while the amount is free, then step one for every
//!   folder before step two for any.
//! - [`next_of`]: a press. One step, whatever is free.
//! - [`clearable`]: all that a step would clear now, for the figure before a press.

use std::cmp::Reverse;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

#[cfg(test)]
mod tests;

/// A gigabyte as macOS counts it, not 2^30 bytes.
const GIGABYTE: u64 = 1_000_000_000;

/// A folder that would return less stays: its next build is slower for too little.
const LEAST_RETURNED: u64 = GIGABYTE;

/// The program whose build output a folder holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    Cargo,
}

/// How much of a profile folder goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Step {
    /// `incremental` alone: the next build is slower, once.
    Incremental,
    /// The other build parts too: the next build starts over.
    WholeProfile,
}

impl Step {
    /// How long a folder last used at `last_used` has been unused, or [`Kept::RecentlyUsed`] while
    /// that is too short for this step. Asked again once the folder's locks are held. A time still
    /// to come counts as used just now.
    pub fn unused(self, last_used: SystemTime, now: SystemTime) -> Result<Duration, Kept> {
        let needed = match self {
            Self::Incremental => Duration::from_mins(10),
            Self::WholeProfile => Duration::from_hours(1),
        };
        now.duration_since(last_used)
            .ok()
            .filter(|unused| *unused >= needed)
            .ok_or(Kept::RecentlyUsed)
    }
}

/// Why a folder stays.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kept {
    /// Cargo never built here; the folder may be a clone that shares its files.
    NoLockFile,
    /// A build holds one of Cargo's locks.
    Building,
    /// A program from inside the folder runs.
    ProgramRunning,
    /// A build program works in the worktree, between two locks.
    CargoAtWork,
    RecentlyUsed,
    /// Git tracks something in the folder, or does not ignore it.
    Tracked,
    Link,
    /// The folder is on a volume that is not this computer's own.
    OtherVolume,
    /// No worktree Git lists holds the folder.
    Unlisted,
    /// The running programs, or when the folder was last used, could not be read.
    Untold,
}

/// Bytes free on the disk now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FreeBytes(pub u64);

/// The amount the person wants to stay free. With the rule off there is none, and nothing to hand
/// to [`next`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeepFree {
    bytes: u64,
}

impl KeepFree {
    pub fn gigabytes(amount: u32) -> Self {
        Self {
            bytes: u64::from(amount) * GIGABYTE,
        }
    }

    pub fn holds(self, free: FreeBytes) -> bool {
        free.0 >= self.bytes
    }

    /// Where a build may soon stop for want of space: the person is told once nothing is left to clear.
    pub fn is_under_half(self, free: FreeBytes) -> bool {
        free.0 < self.bytes / 2
    }
}

/// One profile folder, `target/debug` for example, as last read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    pub tool: Tool,
    pub profile: PathBuf,
    /// When Cargo last compiled in it: the newest time of the profile folder, `build`, `deps`,
    /// `incremental`, each folder directly in `incremental` and in `.fingerprint`, and each
    /// `build/*/*/fingerprint`. A run that compiles nothing leaves no trace.
    pub last_used: SystemTime,
    /// Bytes the disk gains when `incremental` goes.
    pub incremental: u64,
    /// Bytes the disk gains when every build part goes, `incremental` among them. `None` until
    /// read, and again after step one changed the folder: a folder is never cleared whole on an
    /// amount nobody read.
    pub whole: Option<u64>,
}

impl Candidate {
    /// What the disk gains when `step` clears it; `None` while nobody read that.
    fn returned(&self, step: Step) -> Option<u64> {
        match step {
            Step::Incremental => Some(self.incremental),
            Step::WholeProfile => self.whole,
        }
    }

    /// Whether it stays for the little it would return.
    pub fn is_too_small(&self, step: Step) -> bool {
        let returned = self.returned(step);
        returned.is_some_and(|returned| returned < LEAST_RETURNED)
    }
}

/// One folder to clear, and how.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Clear<'a> {
    pub candidate: &'a Candidate,
    pub step: Step,
    pub unused: Duration,
    /// Bytes the disk should gain.
    pub returned: u64,
}

/// What the person's rule clears next, one folder at a time: the caller clears it, reads free space
/// and the folder again, and asks again without the folders that turned out to be in use.
///
/// `None` also when only folders whose `whole` is unread are left: read those before saying that
/// nothing is left.
pub fn next(
    free: FreeBytes,
    keep: KeepFree,
    candidates: &[Candidate],
    now: SystemTime,
) -> Option<Clear<'_>> {
    if keep.holds(free) {
        return None;
    }
    next_of(Step::Incremental, candidates, now)
        .or_else(|| next_of(Step::WholeProfile, candidates, now))
}

/// What a press for `step` clears next, whatever is free: the folder unused the longest.
pub fn next_of(step: Step, candidates: &[Candidate], now: SystemTime) -> Option<Clear<'_>> {
    clearable(step, candidates, now).min_by_key(|clear| Reverse(clear.unused))
}

/// Every folder `step` would clear now, in the order given.
pub fn clearable(
    step: Step,
    candidates: &[Candidate],
    now: SystemTime,
) -> impl Iterator<Item = Clear<'_>> {
    candidates.iter().filter_map(move |candidate| {
        let returned = candidate.returned(step)?;
        let unused = step.unused(candidate.last_used, now).ok()?;
        (!candidate.is_too_small(step)).then_some(Clear {
            candidate,
            step,
            unused,
            returned,
        })
    })
}
