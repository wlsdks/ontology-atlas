//! The copy of a version in a worktree, where one agent reads it for as long as it runs.

use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

use confined_files::{LaidFolder, NotLaid, clear_laid, hold_laid, is_laid, lay_folder};

use crate::PLACE;
use crate::rules::Rules;

/// How long a start waits for the agent before it to let go of its copy.
const LETS_GO_WITHIN: Duration = Duration::from_secs(3);
const LOOKS_AGAIN: Duration = Duration::from_millis(20);

/// Lays `rules` into `worktree` in place of what an earlier run left there. Whoever calls knows that Git
/// tracks nothing at [`PLACE`].
pub fn lay(worktree: &Path, rules: &Rules) -> Result<LaidFolder, NotLaid> {
    clear_in_turn(worktree)?;
    lay_folder(worktree, &PLACE, rules.files())
}

/// Holds the copy again that [`lay`] made for an agent which went on since. None where none lies there.
pub fn hold_again(worktree: &Path) -> Option<LaidFolder> {
    hold_laid(worktree, &PLACE)
}

/// Whether a copy that [`lay`] made lies in `worktree`, and not a folder of the project's own by that name.
pub fn has_copy(worktree: &Path) -> bool {
    is_laid(worktree, &PLACE)
}

/// [`clear_left`], once the agent that is ending has let go of its copy.
pub fn clear_in_turn(worktree: &Path) -> Result<(), NotLaid> {
    let until = Instant::now() + LETS_GO_WITHIN;
    loop {
        match clear_left(worktree) {
            Err(NotLaid::InUse) if Instant::now() < until => thread::sleep(LOOKS_AGAIN),
            cleared => return cleared,
        }
    }
}

/// Removes the copy a run left in `worktree`, if one did and no agent reads it.
pub fn clear_left(worktree: &Path) -> Result<(), NotLaid> {
    clear_laid(worktree, &PLACE)
}

#[cfg(test)]
mod tests;
