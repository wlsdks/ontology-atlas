//! Workshop's one-press cleanup (`docs/specs/2026-12-20-workshop-one-press-cleanup.md`, record
//! `1607f967`), as two acts of the door. An offer fetches origin and judges which worktrees and
//! local branches `origin/<base>` already holds and from which nothing can be lost; a press removes
//! them one at a time, until the last or a Stop, and Put back makes again what the last press removed. Never a branch on
//! origin, never `--force`, never on Windows.

#[cfg(not(windows))]
mod grant;
#[cfg(not(windows))]
mod kept_files;
#[cfg(not(windows))]
mod now;
#[cfg(not(windows))]
mod occupants;
#[cfg(not(windows))]
mod plan;
#[cfg(not(windows))]
mod put_back;
#[cfg(not(windows))]
mod removal;
#[cfg(not(windows))]
pub(super) mod removed;
#[cfg(not(windows))]
pub(super) mod stops;
#[cfg(test)]
#[cfg(not(windows))]
pub(crate) mod tests;
#[cfg(windows)]
mod unsupported;

#[cfg(not(windows))]
pub use plan::staying;
#[cfg(not(windows))]
pub(crate) use removal::plan_as_last_fetched;

#[cfg(not(windows))]
use machine_calls::processes::KernelProcesses;

/// The holders now, or none when the processes could not be read, which keeps every worktree.
#[cfg(not(windows))]
fn holders() -> Option<Vec<occupants::Holder>> {
    machine_facts::with_folders(&KernelProcesses)
        .ok()
        .map(|facts| occupants::holders_of(&facts))
}
