//! What each request of an agent changed in a worktree, and how that is taken back.
//!
//! - [`StepDesk`] looks at the worktree right before and right after every call that may write. What changed
//!   in between is a [`Step`] of the request, whether a tool or a command wrote it. What changed at any other
//!   time is nobody's.
//! - [`StepDesk::plan`] lays the picked steps one by one, the newest first, against what stands now, each a
//!   merge of three texts. What others wrote since stays, and a file where they wrote over the same lines is
//!   left as it is.
//!
//! Copies lie in Atlas's own data folder, for this person alone. A file that Git ignores, one whose name may
//! hold a secret and one past [`MOST_OF_A_FILE`] is never copied.

#![forbid(unsafe_code)]

mod desk;
mod files;
mod git;
mod homes;
mod last_writer;
mod looks;
mod merge;
mod same_text;
mod secrets;
mod step;
mod step_log;
mod take_back;
mod waits;

pub use desk::{AnswerKey, CallWrites, Parted, Settings, StepDesk, WatchedTalk};
pub use files::{FileKind, MOST_OF_A_FILE};
pub use last_writer::WriterMark;
pub use same_text::Writers;
pub use step::{FileCopy, OfRequest, Step, StepFile, StepId, Untold, What, WholeCopies};
pub use step_log::{KEEP_FOR_DAYS, Limits, MOST_KEPT};
pub use take_back::{
    Becomes, NoPlan, Plan, PlannedFile, Standing, TakenBack, TakenFile, WhyLeft, WhyNotTaken,
};
