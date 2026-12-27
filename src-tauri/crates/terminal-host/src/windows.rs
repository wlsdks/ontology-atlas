//! A terminal on Windows: a console that draws into a pipe, and a job that holds what runs in it.
//!
//! No shell starts the agent. PowerShell and cmd each read quotes, `%`, `^` and a new line their own way, and
//! neither hands a program every text as it stands. So Atlas starts the agent's own program with the
//! person's message as one argument, and their shell in the same console once that has left ([`launch`]).

#[expect(unsafe_code, reason = "no safe crate linked here asks who logged in")]
pub(crate) mod account;
pub(crate) mod agent_file;
pub(crate) mod agent_marks;
pub(crate) mod beside_shell;
pub(crate) mod carrier;
mod command_line;
mod environment;
pub(crate) mod launch;
#[expect(
    unsafe_code,
    reason = "the standard library starts no program in a console it was given"
)]
pub(crate) mod pseudo_terminal;
mod steps;
