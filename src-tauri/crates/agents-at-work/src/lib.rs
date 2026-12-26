//! What every part of the Work screen asks first.
//!
//! - [`running`]: what the app hands over, with the agents Atlas hosts, and the app's one owner of the
//!   processes; [`agent_processes`] and [`agent_roll`] tell the agents outside Atlas from them.
//! - [`asked_repository`]: the repository a caller names, through its grant, and why it was not opened.
//! - [`worktrees_listed`], [`lock`] and [`git_read`]: its worktrees and their locks as Git tells them.
//! - [`plain_text`] and [`script_name`]: a name out of the person's own programs, safe to show.
//! - `git_watcher`: the one Git that is nobody's command.
#![deny(unsafe_code)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

pub mod agent_processes;
pub mod agent_roll;
pub mod agent_tool;
pub mod asked_repository;
#[cfg(any(test, feature = "test-hooks"))]
pub mod atlas_in_tests;
pub mod computer;
pub mod git_read;
mod git_watcher;
pub mod lease;
pub mod lock;
pub mod plain_text;
pub mod repository_refused;
pub mod running;
#[cfg(any(test, feature = "test-hooks"))]
pub mod sampled_answers;
pub mod script_name;
#[cfg(any(test, feature = "test-hooks"))]
pub mod seeded_random;
pub mod switch;
pub mod unread;
pub mod worktrees_listed;
