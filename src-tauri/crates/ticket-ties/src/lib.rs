//! Where each ticket was meant to change the repository, and which files it changed.
//!
//! A ticket is read once, and again when its file is another; Git is asked once for what lies between the
//! two commits a ticket names. Both are kept in one file for each repository in the app's cache folder. That
//! file is never the truth: lost, cut or of another build, it is made again from the tickets and Git.
//!
//! Nothing here runs by itself. A ticket's files are counted from the commits its own file names, so one whose
//! `base` Atlas has not written yet has none, and [`Changed::NotKnown`] says so.

#![forbid(unsafe_code)]

mod changes;
mod git;
mod kept;
mod kind;
mod place;
mod read;
mod rewrites;
mod shelf;

pub use git::GitFailed;
pub use kind::{FileKind, file_kind};
pub use place::Meant;
pub use read::{Changed, FileId, NotRead, Progress, Tie, Ties, Watch, Wider, read};
pub use rewrites::{Rewrite, Rewrites, Told, Work, kept_rewrites, read_rewrites};
pub use shelf::{forget, forget_all, is_kept};
