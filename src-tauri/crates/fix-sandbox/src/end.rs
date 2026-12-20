//! What Atlas settles once a sandboxed command ends, outside the sandbox. The command, or a job it
//! left running, wrote these places, so they are trusted for nothing:
//!
//! - Links in each worktree's administrative folder and in the fix's own object store go (the
//!   link, never what it leads to): the person's own `git` later writes there, and the walk
//!   (`WrittenFolder::remove_links`) is what keeps it from following one out of the fix, since Git
//!   itself cannot be made to refuse links. Any refusal marks the fix untrusted (`written`). It runs
//!   again before every command, so a job left running that plants a link after one command ended
//!   is caught before the next.
//! - A `packed-refs.lock` the command left goes: it would stop the person's next `branch -D` or
//!   `gc`. A lock held before the command began is the person's and stays.
//! - The command's new objects reach the repository (`objects::keep_new_objects`).
//!
//! The pnpm store's project list keeps its links: pnpm records each project as one, and only
//! reads them. A temporary folder is removed whole, which never follows a link.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::objects::keep_new_objects;
use crate::sandbox::private_objects;
use crate::scope::Scope;
use crate::written::{WrittenFolder, untrusted};

/// Atlas's own record, beside the fix's temporary folders where no command writes, that a command
/// of this fix ended with no `packed-refs.lock` held: a lock seen later was made after that. A
/// lock held since before any such end is the person's and is never cleared.
const LOCK_CLEAR_RECORD: &str = "packed-refs-clear";

/// Longer than Git holds `packed-refs.lock` in practice: a lock this old, made after a command
/// ended with none, is held by nobody, whether one of the fix's jobs or a crashed `git` left it.
const LOCK_STALE_AFTER: Duration = Duration::from_secs(30);

/// What Atlas says, in place of running anything, once a fix is untrusted.
pub const UNTRUSTED_LINE: &str = "Atlas no longer runs anything in this fix: a command left \
     Git's folders in a state Atlas could not check, which Git outside the sandbox would follow. \
     Discard the fix, and do not run git in its worktree yourself.";

/// The app's error code for an untrusted fix.
pub const UNTRUSTED_CODE: &str = "fix-untrusted";

/// What Atlas settles once a sandboxed command ends, taken just before it starts.
#[derive(Debug, Clone)]
pub struct CommandEnd {
    scope: Scope,
    lock_was_there: bool,
    notes: Vec<String>,
}

impl CommandEnd {
    /// Checks Git's folders again (`guard_git_folders`), refusing with `UNTRUSTED_LINE` when the
    /// fix is not trusted; clears a lock a job of an earlier command left (`clear_left_lock`);
    /// then notes whether one is held now: that one is not this command's.
    pub fn before(scope: &Scope) -> Result<Self, String> {
        let places = &scope.places;
        let removed = guard_git_folders(&places.temp_parent, &git_folders(scope))?;
        let mut notes = links_note(removed).into_iter().collect::<Vec<_>>();
        if clear_left_lock(&places.common_folder, &places.temp_parent) {
            notes.push(LOCK_CLEARED_LINE.to_string());
        }
        // sandbox-residue: the lock's own name, looked at and never followed, in the repository's
        //   `.git`, which no command writes.
        Ok(Self {
            scope: scope.clone(),
            lock_was_there: std::fs::symlink_metadata(packed_refs_lock(&places.common_folder))
                .is_ok(),
            notes,
        })
    }

    /// Settles what the command left; any line for the agent to read comes back, to follow the
    /// command's own error output.
    pub fn after(&self) -> Option<String> {
        let places = &self.scope.places;
        // sandbox-residue: the lock's own name, removed and never followed; the record goes beside
        //   the fix's temporary folders, where no command writes.
        let lock = packed_refs_lock(&places.common_folder);
        if !self.lock_was_there {
            let _ = std::fs::remove_file(&lock);
        }
        if std::fs::symlink_metadata(&lock).is_err() {
            let _ = std::fs::write(places.temp_parent.join(LOCK_CLEAR_RECORD), "");
        }
        let mut notes = self.notes.clone();
        match guard_git_folders(&places.temp_parent, &git_folders(&self.scope)) {
            Ok(removed) => {
                notes.extend(links_note(removed));
                if let Err(err) = keep_new_objects(&self.scope) {
                    notes.push(format!(
                        "[atlas] this command's new Git objects did not reach the repository: {err}"
                    ));
                }
            }
            Err(line) => notes.push(format!("[atlas] {line}")),
        }
        (!notes.is_empty()).then(|| format!("\n{}\n", notes.join("\n")))
    }
}

/// Said in the command's output when Atlas cleared a lock before it.
const LOCK_CLEARED_LINE: &str = "[atlas] removed a packed-refs.lock that stayed in the \
     repository for over 30 seconds after this fix's last command ended; nothing was holding it.";

fn links_note(removed: usize) -> Option<String> {
    (removed > 0).then(|| {
        format!("[atlas] removed {removed} link(s) a command left in Git's folders of this fix")
    })
}

/// The folders a command writes and Git outside the sandbox later follows: each worktree's
/// administrative folder and the fix's own object store.
fn git_folders(scope: &Scope) -> Vec<PathBuf> {
    let places = &scope.places;
    let mut folders = places.admin_folders.clone();
    folders.push(private_objects(places));
    folders
}

fn packed_refs_lock(common_folder: &Path) -> PathBuf {
    common_folder.join("packed-refs.lock")
}

/// Removes a `packed-refs.lock` left behind after a command of the fix ended with none held (one
/// of its jobs still running can make it again): only with Atlas's record of that end, and only
/// once older than Git ever holds one (decision 55404c4c). Run before each command
/// and when the fix is discarded; answers whether it removed one.
pub fn clear_left_lock(common_folder: &Path, temp_parent: &Path) -> bool {
    // sandbox-residue: as in `CommandEnd::after`.
    let lock = packed_refs_lock(common_folder);
    let Ok(meta) = std::fs::symlink_metadata(&lock) else {
        return false;
    };
    if std::fs::symlink_metadata(temp_parent.join(LOCK_CLEAR_RECORD)).is_err() {
        return false;
    }
    let age = meta
        .modified()
        .ok()
        .and_then(|time| SystemTime::now().duration_since(time).ok());
    age.is_some_and(|age| age > LOCK_STALE_AFTER) && std::fs::remove_file(&lock).is_ok()
}

/// Removes every link in `folders` (`WrittenFolder::remove_links`) unless the fix is already
/// untrusted; a refusal marks it so. Errors are `UNTRUSTED_LINE`; answers how many links went.
pub fn guard_git_folders(temp_parent: &Path, folders: &[PathBuf]) -> Result<usize, String> {
    if untrusted(temp_parent).is_some() {
        return Err(UNTRUSTED_LINE.to_string());
    }
    let mut removed = 0;
    for folder in folders {
        if let Some(folder) = WrittenFolder::open(folder, temp_parent)? {
            removed += folder.remove_links()?;
        }
    }
    Ok(removed)
}
