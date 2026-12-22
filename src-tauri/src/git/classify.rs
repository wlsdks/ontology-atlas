use super::runner::GitRun;
use crate::coded_error::coded;

#[cfg(test)]
mod tests;

/// A code the screen localizes through `failures`, plus git's own first line
/// as detail, because only git knows what went wrong (see `coded_error.rs`).
pub(super) struct GitErrorInfo {
    /// Also the prefix of the `Err(String)` payload.
    code: &'static str,
    /// Machine detail, never prose.
    note: Option<String>,
    /// Untranslated: it is typed verbatim into a shell.
    pub(super) guidance: Option<String>,
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Git's own words are English: every app `git` is pointed away from its translations
/// (`runner::untranslated`).
pub(super) fn classify_git_error(raw: &str, operation: &str) -> GitErrorInfo {
    let text = raw.to_lowercase();
    let first_line = first_nonempty_line(raw);

    // A commit's text is mostly its hooks' output, where the words of a pull or a push mean
    // nothing: the pre-commit framework prints "Check for merge conflicts....Passed" every run.
    if operation == "commit" {
        return classify_commit_error(&text, first_line);
    }

    // `ssh` lists the ways it tried, `(publickey)`, and Git then adds that it could not read from the
    // remote. The remote was reached and refused the key. First, because an agent that does not use a
    // key says before it that "signing failed".
    if text.contains("permission denied (") {
        return GitErrorInfo {
            code: "remote-auth",
            note: first_line,
            guidance: None,
        };
    }

    if text.contains("non-fast-forward")
        || text.contains("updates were rejected")
        || (text.contains("[rejected]") && text.contains("fetch first"))
    {
        return GitErrorInfo {
            code: "push-non-fast-forward",
            note: first_line,
            guidance: Some("git pull".into()),
        };
    }

    // `ssh` says this of one key and may still sign in with the next: no commit was signed there.
    let of_commits = |line: &&str| !line.contains("sign_and_send_pubkey");
    let signing = text.lines().filter(of_commits).collect::<Vec<_>>();
    let signing = signing.join("\n");
    if signing.contains("gpg failed to sign")
        || signing.contains("signing failed")
        || (signing.contains("gpg") && signing.contains("sign"))
    {
        return GitErrorInfo {
            code: "gpg-sign-failed",
            note: first_line,
            guidance: Some("git config commit.gpgsign false".into()),
        };
    }

    // A `pull.ff=only` configuration still refuses the merge `--no-rebase` asks for.
    if text.contains("divergent branches")
        || text.contains("how to reconcile")
        || text.contains("not possible to fast-forward")
    {
        return GitErrorInfo {
            code: "pull-diverged",
            note: first_line,
            guidance: Some("git pull --no-rebase".into()),
        };
    }

    if text.contains("cannot do a partial commit") {
        return GitErrorInfo {
            code: "merge-in-progress",
            note: first_line,
            guidance: Some("git status".into()),
        };
    }

    if text.contains("conflict") || text.contains("automatic merge failed") {
        return GitErrorInfo {
            code: "pull-conflict",
            note: first_line,
            guidance: Some("git status".into()),
        };
    }

    if text.contains("would be overwritten") || text.contains("overwritten by merge") {
        return GitErrorInfo {
            code: "local-changes",
            note: first_line,
            guidance: None,
        };
    }

    if text.contains("no tracking information")
        || text.contains("couldn't find remote ref")
        || text.contains("no such remote")
    {
        return GitErrorInfo {
            code: "no-upstream",
            note: first_line,
            guidance: Some("git push -u origin <branch>".into()),
        };
    }

    if text.contains("repository not found")
        || text.contains("could not read from remote")
        || text.contains("does not appear to be a git repository")
    {
        return GitErrorInfo {
            code: "remote-unreachable",
            note: first_line,
            guidance: Some("git remote -v".into()),
        };
    }

    if text.contains("authentication failed")
        || text.contains("permission denied")
        || text.contains("could not read username")
    {
        return GitErrorInfo {
            code: "remote-auth",
            note: first_line,
            guidance: None,
        };
    }

    if text.contains("pre-commit") || text.contains("commit-msg") || text.contains("hook") {
        return GitErrorInfo {
            code: "pre-commit-hook",
            note: first_line,
            guidance: None,
        };
    }

    GitErrorInfo {
        code: "git-command-failed",
        // Which command failed rides with the note instead of eleven translated sentences.
        note: Some(match first_line {
            Some(line) => format!("git {operation}: {line}"),
            None => format!("git {operation}"),
        }),
        guidance: None,
    }
}

fn classify_commit_error(text: &str, first_line: Option<String>) -> GitErrorInfo {
    let (code, guidance) = if text.contains("cannot do a partial commit") {
        ("merge-in-progress", Some("git status"))
    } else if text.contains("gpg failed to sign")
        || text.contains("signing failed")
        || (text.contains("gpg") && text.contains("sign"))
    {
        ("gpg-sign-failed", Some("git config commit.gpgsign false"))
    } else if text.contains("pre-commit") || text.contains("commit-msg") || text.contains("hook") {
        ("pre-commit-hook", None)
    } else {
        ("commit-rejected", None)
    };
    GitErrorInfo {
        code,
        note: first_line,
        guidance: guidance.map(String::from),
    }
}

/// `<code>: <git's words>`.
pub(super) fn classified_error_string(info: &GitErrorInfo) -> String {
    coded(info.code, info.note.clone().unwrap_or_default())
}

pub(super) fn git_error_text(run: &GitRun) -> String {
    let mut parts = Vec::new();
    if !run.stderr.trim().is_empty() {
        parts.push(run.stderr.clone());
    }
    if !run.stdout.trim().is_empty() {
        parts.push(run.stdout.clone());
    }
    parts.join("\n")
}

pub(super) fn first_nonempty_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(ToString::to_string)
}
