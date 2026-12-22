//! Why Git made no commit, from what it and the hooks said.

use serde::Serialize;

use crate::git::classify::git_error_text;
use crate::git::runner::GitRun;

/// The end of the output is what a hook leaves its verdict in.
const LINES_SHOWN: usize = 12;
/// A line longer than this is cut: a hook may print a whole file on one.
const LONGEST_LINE: usize = 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum RefusedBy {
    Hook,
    Signing,
    Git,
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Refusal {
    /// Another Git held this file.
    Locked(String),
    NoIdentity,
    By(RefusedBy, Vec<String>),
}

impl Refusal {
    /// Reads a commit that ended without one. `is_signed` is whether Git was asked to sign it.
    ///
    /// A hook that says no leaves Git silent, and Git's own last word starts with `fatal: `. A hook
    /// may print anything, so only that last word, or a first one said before any hook ran, is
    /// taken for Git's.
    pub(super) fn of_commit(run: &GitRun, is_signed: bool) -> Self {
        let said = || run.stderr.lines().map(str::trim);
        let first = said().find(|line| !line.is_empty()).unwrap_or_default();
        let fatal = said().rfind(|line| line.starts_with("fatal: "));
        let of_the_name = "fatal: cannot lock ref ";
        let locked = locked_file(first)
            .or_else(|| locked_file(fatal.filter(|line| line.starts_with(of_the_name))?));
        if let Some(file) = locked {
            return Self::Locked(file);
        }
        let is_last = said().rfind(|line| !line.is_empty()) == fatal;
        let by = match fatal.filter(|_| is_last) {
            Some(line) if is_about_the_name(line) => return Self::NoIdentity,
            Some("fatal: failed to write commit object") if is_signed => RefusedBy::Signing,
            Some(_) => RefusedBy::Git,
            None if is_own_refusal(&run.stderr) => RefusedBy::Git,
            None => RefusedBy::Hook,
        };
        Self::By(by, last_lines(run))
    }

    /// Reads an `add` that failed: no hook runs there.
    pub(super) fn of_add(run: &GitRun) -> Self {
        let locked = run.stderr.lines().find_map(locked_file);
        locked.map_or_else(|| Self::By(RefusedBy::Git, last_lines(run)), Self::Locked)
    }
}

/// What Git says without a `fatal: `, of a name it does not know and of a message with no words.
fn is_own_refusal(said: &str) -> bool {
    let of_git = [
        "error: pathspec ",
        "Aborting commit due to empty commit message",
    ];
    of_git
        .iter()
        .any(|start| said.trim_start().starts_with(start))
}

fn is_about_the_name(line: &str) -> bool {
    [
        "fatal: no email was given",
        "fatal: no name was given",
        "fatal: empty ident name",
        "fatal: unable to auto-detect email address",
    ]
    .iter()
    .any(|start| line.starts_with(start))
}

/// The lock that stood where Git wanted its own: `Unable to create '<file>': File exists.`
pub(super) fn locked_file(line: &str) -> Option<String> {
    let (_, rest) = line.split_once("Unable to create '")?;
    let (file, _) = rest.split_once("': File exists")?;
    Some(file.to_string())
}

fn last_lines(run: &GitRun) -> Vec<String> {
    let said = git_error_text(run);
    let lines: Vec<&str> = said.trim_end().lines().collect();
    let from = lines.len().saturating_sub(LINES_SHOWN);
    let last = lines.into_iter().skip(from);
    last.map(|line| line.trim_end().chars().take(LONGEST_LINE).collect())
        .collect()
}
