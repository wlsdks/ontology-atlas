//! A read of Git that ends at a number of bytes and at a deadline, with objects read as they are and
//! never as `git replace` stands others in.

use std::path::Path;
use std::time::Duration;

use machine_calls::command_output::run_up_to;

use crate::runner::git_command;

pub struct BoundedOutput {
    pub bytes: Vec<u8>,
    pub truncated: bool,
}

pub fn read_bounded_git_within(
    root: &Path,
    args: &[&str],
    limit: usize,
    deadline: Duration,
) -> Result<BoundedOutput, String> {
    let mut command = git_command(root, args).map_err(|_| "unreadable")?;
    command.env("GIT_NO_REPLACE_OBJECTS", "1");
    let printed = run_up_to(command, deadline, limit as u64).map_err(|_| "unreadable")?;
    let truncated = printed.status.is_none();
    if printed.status.is_some_and(|status| !status.success()) {
        return Err("unreadable".into());
    }
    Ok(BoundedOutput {
        bytes: printed.bytes,
        truncated,
    })
}
