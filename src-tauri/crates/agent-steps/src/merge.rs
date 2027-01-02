//! Three texts made into one, by `git merge-file`: what Git itself does with a file on both sides of a merge.
#![expect(
    clippy::disallowed_methods,
    reason = "three texts lie in a folder of Atlas's own while Git merges them"
)]

use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::Path;
use std::time::Duration;

use hardened_git::{GitInvocation, run_git};

const LONGEST: Duration = Duration::from_secs(20);
/// No merge takes so long, so what is older was left by a process that was killed.
const LEFT_BEHIND: Duration = Duration::from_hours(24);
const MOST_CONFLICTS: i32 = 127;

pub(crate) enum Merged {
    Whole(Vec<u8>),
    /// Both changed the same lines, or lines side by side.
    Conflicts,
    /// It holds bytes that are no text.
    NoText,
}

fn is_text(bytes: &[u8]) -> bool {
    !bytes.contains(&0)
}

/// `now` with what leads from `base` to `other`. The three lie in a folder of their own below `beside` until
/// it is done.
pub(crate) fn merged(
    beside: &Path,
    environment: &[(OsString, OsString)],
    now: &[u8],
    base: &[u8],
    other: &[u8],
) -> io::Result<Merged> {
    if ![now, base, other].into_iter().all(is_text) {
        return Ok(Merged::NoText);
    }
    let folder = private_folder(beside)?;
    for (name, bytes) in [("now", now), ("base", base), ("other", other)] {
        fs::write(folder.path().join(name), bytes)?;
    }
    let args = ["merge-file", "-p", "now", "base", "other"].map(str::to_owned);
    let mut invocation = GitInvocation::new(folder.path(), &args);
    invocation.max_output = now.len() + other.len() + base.len() + 1024 * 1024;
    invocation.timeout = LONGEST;
    invocation.environment = Some(environment.to_vec());
    let ended = run_git(invocation).map_err(io::Error::other)?;
    match ended.code {
        Some(0) => Ok(Merged::Whole(ended.stdout)),
        Some(1..=MOST_CONFLICTS) => Ok(Merged::Conflicts),
        _ => Err(io::Error::other("git did not merge the three texts")),
    }
}

/// Gone with what is in it once it is dropped, or with [`sweep`] where the process was killed.
pub(crate) fn private_folder(beside: &Path) -> io::Result<tempfile::TempDir> {
    fs::create_dir_all(beside)?;
    tempfile::Builder::new().prefix("merge-").tempdir_in(beside)
}

/// Removes the texts that a killed process left in `beside`.
pub(crate) fn sweep(beside: &Path) {
    let Ok(entries) = fs::read_dir(beside) else {
        return;
    };
    for entry in entries.flatten() {
        let changed = entry.metadata().and_then(|facts| facts.modified());
        let is_left = changed.is_ok_and(|at| at.elapsed().is_ok_and(|since| since > LEFT_BEHIND));
        if is_left {
            // It goes the next time where the disk did not let it.
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}
