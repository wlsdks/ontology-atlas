//! What Atlas settles once a sandboxed command ends, outside the sandbox. The command, or a job it
//! left running, wrote these places, so they are trusted for nothing:
//!
//! - Links in each worktree's administrative folder and in the fix's own object store go (the
//!   link, never what it leads to). The profile forbids making a link there, but a folder that
//!   holds one can be moved in; the person's own `git` later writes the administrative folder,
//!   and through a link would write a file outside the fix.
//! - A `packed-refs.lock` the command left goes: it would stop the person's next `branch -D` or
//!   `gc`. A lock held before the command began is the person's and stays.
//! - The command's new objects reach the repository (`objects::keep_new_objects`).
//!
//! The pnpm store's project list keeps its links: pnpm records each project as one, and only
//! reads them. A temporary folder is removed whole, which never follows a link.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::objects::{first_link, keep_new_objects};
use crate::sandbox::private_objects;
use crate::scope::Scope;

/// Atlas's own record, beside the fix's temporary folders where no command writes, that a command
/// of this fix ended with no `packed-refs.lock` held: a lock seen later was made after that. A
/// lock held since before any such end is the person's and is never cleared.
const LOCK_CLEAR_RECORD: &str = "packed-refs-clear";

/// Longer than Git holds `packed-refs.lock` in practice: a lock this old, made after a command
/// ended with none, is held by nobody, whether one of the fix's jobs or a crashed `git` left it.
const LOCK_STALE_AFTER: Duration = Duration::from_secs(30);

/// What Atlas settles once a sandboxed command ends, taken just before it starts.
#[derive(Debug, Clone)]
pub struct CommandEnd {
    scope: Scope,
    lock_was_there: bool,
}

impl CommandEnd {
    /// Clears a lock a job of an earlier command left (`clear_left_lock`), then notes whether
    /// one is held now: that one is not this command's.
    pub fn before(scope: &Scope) -> Self {
        let places = &scope.places;
        clear_left_lock(&places.common_folder, &places.temp_parent);
        Self {
            scope: scope.clone(),
            lock_was_there: std::fs::symlink_metadata(packed_refs_lock(&places.common_folder))
                .is_ok(),
        }
    }

    /// Settles what the command left; any line for the agent to read comes back, to follow the
    /// command's own error output.
    pub fn after(&self) -> Option<String> {
        let places = &self.scope.places;
        let lock = packed_refs_lock(&places.common_folder);
        let record = places.temp_parent.join(LOCK_CLEAR_RECORD);
        if !self.lock_was_there {
            let _ = std::fs::remove_file(&lock);
        }
        if std::fs::symlink_metadata(&lock).is_err() {
            let _ = std::fs::write(&record, "");
        }
        let mut notes = Vec::new();
        let removed: usize = places
            .admin_folders
            .iter()
            .chain([&private_objects(places)])
            .map(|folder| remove_links(folder))
            .sum();
        if removed > 0 {
            notes.push(format!(
                "[atlas] removed {removed} link(s) this command left in Git's folders"
            ));
        }
        if let Err(err) = keep_new_objects(&self.scope) {
            notes.push(format!(
                "[atlas] this command's new Git objects did not reach the repository: {err}"
            ));
        }
        (!notes.is_empty()).then(|| format!("\n{}\n", notes.join("\n")))
    }
}

fn packed_refs_lock(common_folder: &Path) -> PathBuf {
    common_folder.join("packed-refs.lock")
}

/// Removes a `packed-refs.lock` left behind after a command of the fix ended with none held (one
/// of its jobs still running can make it again): only with Atlas's record of that end, and only
/// once older than Git ever holds one. Run before each command and when the fix is discarded.
pub fn clear_left_lock(common_folder: &Path, temp_parent: &Path) {
    let lock = packed_refs_lock(common_folder);
    let Ok(meta) = std::fs::symlink_metadata(&lock) else {
        return;
    };
    if std::fs::symlink_metadata(temp_parent.join(LOCK_CLEAR_RECORD)).is_err() {
        return;
    }
    let age = meta
        .modified()
        .ok()
        .and_then(|time| SystemTime::now().duration_since(time).ok());
    if age.is_some_and(|age| age > LOCK_STALE_AFTER) {
        let _ = std::fs::remove_file(&lock);
    }
}

/// Removes every link inside `folder`, the link itself and never what it leads to, walking real
/// folders only; answers how many went.
fn remove_links(folder: &Path) -> usize {
    let mut removed = 0;
    while let Ok(Some(link)) = first_link(folder) {
        if std::fs::remove_file(&link).is_err() {
            break;
        }
        removed += 1;
    }
    removed
}
