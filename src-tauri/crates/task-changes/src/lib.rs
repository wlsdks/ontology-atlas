//! What each started task changed: the files that differ between the commit its branch began at and
//! the disk now, how many lines of each, and which other task changes the same part of the product.
//!
//! Committed, staged, unstaged and new files are one comparison, so each line counts once. Git
//! compares the tracked files and names the new ones, whose lines are counted here. No text of a file
//! is in any type of this crate, none is logged, and no file is reached through a link. The text of one
//! file is `changed-file`'s, which reads it by this list and with the same runs of Git.
//!
//! No program a setting names is started: `hardened-git` keeps out hooks, the pager, `textconv` and
//! `diff.external`, and this crate takes back every filter, the person's own as well (`filters.rs`).
//!
//! A worktree is asked `git status` each time and read again only when that answer, or the time of a
//! file it names, is another (`unchanged.rs` says what this can miss).

#![forbid(unsafe_code)]

mod answer;
mod at_place;
mod attributes;
mod base;
mod differences;
mod filters;
mod git;
mod kinds;
mod listing;
mod new_files;
mod overlap;
mod read;
mod unchanged;

pub use answer::{
    ChangedFile, Extent, How, Kind, Landed, Lines, NotCounted, NotRead, Place, PlaceOf, SharedWith,
    Shares, TaskChanges, TaskId, TaskRead, Total,
};
pub use at_place::{AtPlace, TaskAtPlace, at_place};
pub use filters::Filters;
pub use git::{Git, Limits, NoAnswer};
pub use kinds::kind_of;
pub use overlap::{FILES_TOLD, told};
pub use read::{Asked, Changes, FileChange, Kept, Outcome, Request, Worktree, read};
