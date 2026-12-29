//! Clearing the folder of one task away by a person's press, and making it again. `started-work` says
//! which folder that is and keeps what is held of it; `branch-acts` holds the files and removes the folder;
//! `worktree-cleanup` says why one stays (`docs/features/work-status.md`).

mod failure;
pub(crate) mod operations;
#[cfg_attr(
    windows,
    expect(
        dead_code,
        reason = "no folder is cleared away on Windows yet, so most reasons are not told"
    )
)]
pub(crate) mod reads;
