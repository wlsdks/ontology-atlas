//! The agent programs the app installs under its own prefix: a pinned Node and the allowlisted CLIs.
//! `setup` runs an install and reads what Atlas installed or kept, and `clearing` takes it all away again.

pub mod answers;
pub(crate) mod child_run;
pub mod clearing;
pub mod cli;
pub(crate) mod failure;
pub mod node;
pub mod setup;
