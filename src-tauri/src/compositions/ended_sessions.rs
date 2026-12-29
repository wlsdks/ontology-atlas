//! Going on, in a terminal of Atlas, with the conversation of a session that ended in another app.
//! `session-reading` says which conversation that was and that no program has it open; `started-work`
//! makes a task of the worktree it ran in, whose agent opens it (`docs/features/work-status.md`).

mod failure;
pub(crate) mod operations;
pub(crate) mod reads;
