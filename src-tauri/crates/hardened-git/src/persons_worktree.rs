//! The one run that starts a repository's own programs besides a person's commit: the worktree that
//! a person starts work in.
//!
//! A project prepares a new folder in its `post-checkout` hook and may pass files through filters its
//! own config names. The person pressed Start in a repository they granted, and the folder has to be
//! the one `git worktree add` gives them in their terminal
//! (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception). Every other command,
//! any other `git worktree add` too, goes through `crate::argv`, which turns all of that off.
//!
//! [`add_persons_worktree`] takes no command: it writes the arguments itself.

use std::ffi::OsString;
use std::path::Path;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use crate::argv::BASE_HARDENING;
use crate::environment::git_env;
use crate::program::git_program;
use crate::purpose::MayChange;
use crate::runner::{
    GitInvocation, GitOutput, GitRunError, Heard, Printed, ResumeSuspended, hide_console,
    watch_over,
};

pub struct PersonsWorktree<'a> {
    /// The top of the repository, which the caller has checked is granted.
    pub repository: &'a Path,
    /// Where the new folder goes; an absolute path that nothing is at yet.
    pub folder: &'a Path,
    /// The branch to check out there, by its plain name: one the caller made, or one that was there and
    /// that the person chose by name, as they would for `git worktree add` in a terminal.
    pub branch: &'a str,
    /// The checkout and the hook together; past it all they started is ended by `end_group`.
    pub timeout: Duration,
    /// Asked while it runs: once it says yes, it is ended as at the timeout.
    pub stop: &'a dyn Fn() -> bool,
    /// As [`GitInvocation::end_group`].
    pub end_group: &'a dyn Fn(&mut Child),
    /// As [`GitInvocation::on_spawn`].
    pub on_spawn: Option<ResumeSuspended<'a>>,
    pub heard: Heard,
    /// The environment to start from.
    pub environment: Vec<(OsString, OsString)>,
}

/// Adds the worktree and runs what the repository runs for a new one. The answer holds only how it
/// ended, since `heard` was told what it printed; a hook that fails gives its own code though the
/// worktree is good, so whether there is one is asked of `git worktree list`.
pub fn add_persons_worktree(
    _: &impl MayChange,
    new: PersonsWorktree<'_>,
) -> Result<GitOutput, GitRunError> {
    let deadline = Instant::now().checked_add(new.timeout);
    let environment = git_env(new.environment, true);
    let mut command = Command::new(git_program(&environment, true));
    hide_console(&mut command);
    command
        .args(arguments(new.repository, new.folder, new.branch))
        .env_clear()
        .envs(environment);
    let mut bounds = GitInvocation::new(new.repository, &[]);
    bounds.stop = Some(new.stop);
    bounds.end_group = Some(new.end_group);
    bounds.on_spawn = new.on_spawn;
    watch_over(command, &bounds, &Printed::To(new.heard), deadline)
}

fn arguments(repository: &Path, folder: &Path, branch: &str) -> Vec<OsString> {
    let mut arguments: Vec<OsString> = BASE_HARDENING.iter().map(OsString::from).collect();
    arguments.push("-C".into());
    arguments.push(crate::git_folder::git_folder(repository).as_os_str().into());
    arguments.extend(["worktree", "add", "-q", "--"].map(OsString::from));
    arguments.push(crate::git_folder::git_folder(folder).as_os_str().into());
    arguments.push(branch.into());
    arguments
}
