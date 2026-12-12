//! Which branches open in a repository's worktrees collide, decided by Git's own trial merge of
//! their last commits, and what each side changed where they do.
//!
//! Every run goes through `hardened-git`. A trial merge writes its objects into a folder the caller
//! made for this read and removes after it, so the repository, its worktrees and its branches stay
//! as they were. The lines of a file whose name looks like it holds secrets are never read.

mod branches;
mod detail;
mod git;
mod hunks;
mod kept;
mod origins;
mod pairs;
mod payload;
mod read;
mod trial;
mod worktrees;

pub use git::Limits;
pub use hunks::{LINES_PER_TEXT, PLACES_PER_FILE};
pub use kept::Kept;
pub use payload::{
    CleanPair, ConflictCommit, ConflictFile, ConflictFileKind, ConflictHunk, ConflictPair,
    ConflictPlace, ConflictSide, Conflicts, UntriedPair, UntriedReason,
};
pub use read::{read, Agent, Base, Cost, Outcome, Request, TextRead};
