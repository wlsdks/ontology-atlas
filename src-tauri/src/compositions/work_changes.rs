//! What each started task changed, with the place of each file on the map, and what it changed in one
//! of them: started work knows the worktrees, `task-changes` and `changed-file` read them, the open
//! folder knows its concepts, and Git's rules say which text is secret.

pub(crate) mod operations;
pub(crate) mod reads;
