//! The agent runtimes the app installs under its own prefix (a pinned Node and the allowlisted
//! CLIs), and the session launch's own npx adapter download, moved ahead of the session.
//! `setup` joins them into the one plan the setup sheet shows and its Install runs.

pub(crate) mod adapter;
pub(crate) mod answers;
pub(crate) mod child_run;
pub(crate) mod cli;
pub(crate) mod disk;
pub(crate) mod failure;
pub(crate) mod node;
pub(crate) mod setup;
