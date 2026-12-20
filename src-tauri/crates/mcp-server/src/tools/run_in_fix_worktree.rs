//! `run_in_fix_worktree`: one command line of a fix session, run in the sandbox the app's own fix
//! terminal uses (`fix-sandbox`, decision ba95a928). Only a server the app launched for a fix has
//! the scope this needs, and only that server lists the tool. The command runs off the request
//! queue, so other calls are answered meanwhile, and ends with the call when it is cancelled.

use std::time::Duration;

use fix_sandbox::{Limits, NotRun, Ran, Refusal, Stopped};
use serde::Serialize;

use super::argument_checks::{optional_non_blank_text, required_non_blank_text};
use crate::answer::ToolOutput;
use crate::arguments::Arguments;
use crate::dispatch::CallContext;
use crate::error::{ErrorCode, ToolError};

/// The end of each stream the answer carries.
const TAIL_BYTES: usize = 16 * 1024;
/// How long one command may run.
const TIME_LIMIT: Duration = Duration::from_secs(20 * 60);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Answer {
    cwd: String,
    exit_code: Option<i32>,
    signal: Option<i32>,
    stopped: Option<&'static str>,
    stdout: String,
    stdout_truncated: bool,
    stderr: String,
    stderr_truncated: bool,
    duration_ms: u64,
}

impl From<Ran> for Answer {
    fn from(ran: Ran) -> Self {
        Self {
            cwd: ran.cwd.to_string_lossy().into_owned(),
            exit_code: ran.exit_code,
            signal: ran.signal,
            stopped: ran.stopped.map(|stopped| match stopped {
                Stopped::Cancelled => "cancelled",
                Stopped::FixGone => "fix-gone",
                Stopped::TimeLimit => "time-limit",
            }),
            stdout: ran.stdout,
            stdout_truncated: ran.stdout_truncated,
            stderr: ran.stderr,
            stderr_truncated: ran.stderr_truncated,
            duration_ms: u64::try_from(ran.duration.as_millis()).unwrap_or(u64::MAX),
        }
    }
}

/// Why nothing ran, worded for the agent: what to do instead.
fn not_run(reason: NotRun) -> ToolError {
    let message = match reason {
        NotRun::Refused(Refusal::GitRemoteOrMerge) => {
            "Nothing ran: git push, pull, merge, remote and fetch reach a remote or merge, which only the person does. Tell the person what you want to run and why, and leave it to them.".to_string()
        }
        NotRun::Refused(Refusal::Gh) => {
            "Nothing ran: the GitHub command line (gh) is the person's to run. Tell the person what you want to run and why, and leave it to them.".to_string()
        }
        NotRun::CwdOutside => {
            "Nothing ran: cwd must be a folder inside this fix's worktree or its check worktree, absolute or relative to the fix worktree.".to_string()
        }
        NotRun::FixGone => {
            "Nothing ran: this fix's worktree is gone (discarded or removed). Stop and tell the person.".to_string()
        }
        NotRun::Untrusted(line) => format!("Nothing ran. {line} Tell the person."),
        NotRun::Failed(detail) => format!("The sandbox could not start the command: {detail}"),
    };
    ToolError::new(ErrorCode::ToolError, message)
}

pub fn call(context: &CallContext<'_>, arguments: &Arguments) -> Result<ToolOutput, ToolError> {
    let command = required_non_blank_text(arguments, "command")?;
    let cwd = optional_non_blank_text(arguments, "cwd")?;
    let Some(scope) = context.config().fix.as_ref() else {
        return Err(not_run(NotRun::FixGone));
    };
    let limits = Limits {
        tail_bytes: TAIL_BYTES,
        time: TIME_LIMIT,
    };
    let ran = context.wait_off_queue(|| {
        fix_sandbox::run_line(scope, &command, cwd.as_deref(), limits, &|| {
            context.is_cancelled()
        })
    });
    ToolOutput::json(&Answer::from(ran.map_err(not_run)?))
}
