//! Whether a worktree is as it was when it was last read.
//!
//! `git status` names the last commit, every tracked file that is not as that commit has it, with
//! what the index holds of it, and every new file. The time, size and identity of each of those files
//! then tell a second edit from the first. So any write that changes what a file holds is seen, by
//! whatever program it was made.
//!
//! Not seen until something else changes there:
//!
//! - a change of the settings Git compares by, as `diff.algorithm`, an attributes file outside the
//!   worktree or a filter's name;
//! - an edit of a file Git was told not to look at (`git update-index --assume-unchanged` or
//!   `--skip-worktree`), which no reading of Git shows either;
//! - a file whose time moved while its text stayed as committed: its line keeps the earlier time;
//! - a write that leaves size and both times as they were, which a disk without a change time allows
//!   (FAT, some network disks).

use std::path::Path;

use confined_files::{FileStamp, now_nanoseconds, sha256_hex};

use crate::listing::Listing;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct State {
    listing: String,
    /// `None` for a file that is gone.
    files: Vec<Option<FileStamp>>,
}

/// Whether an equal state later proves that nothing was written since.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Proof {
    Proves,
    /// A file was written so shortly before that a second write could share its time.
    TooFresh,
}

impl State {
    /// Taken before the files are read, so that a write meanwhile makes the next one another.
    pub(crate) fn now(folder: &Path, listing: &Listing, most_files: usize) -> (Self, Proof) {
        let at = now_nanoseconds();
        let uncommitted = listing.uncommitted.iter().map(|file| &file.path);
        let names = uncommitted.chain(&listing.new);
        let stamp = |name: &String| FileStamp::of_name(&folder.join(name)).ok();
        let files: Vec<Option<FileStamp>> = names.take(most_files).map(stamp).collect();
        let is_settled = files.iter().flatten().all(|stamp| stamp.is_settled_at(at));
        let state = Self {
            listing: sha256_hex(&listing.printed),
            files,
        };
        let proof = if is_settled {
            Proof::Proves
        } else {
            Proof::TooFresh
        };
        (state, proof)
    }
}
