use super::runner::GitRun;
use atlas_contract::coded_error::coded;
use masked_words::masked;
use secret_text::MASK;

#[cfg(test)]
mod tests;

/// A remote puts what it refuses first, and advice and links after it.
const REMOTE_LINES: usize = 8;

/// A code the screen localizes through `failures`, plus git's own first line
/// as detail, because only git knows what went wrong (see `coded_error.rs`). The line never holds the
/// remote's address, which may hold a password.
pub struct GitErrorInfo {
    /// Also the prefix of the `Err(String)` payload.
    code: &'static str,
    /// Machine detail, never prose.
    note: Option<String>,
    /// Untranslated: it is typed verbatim into a shell.
    pub guidance: Option<String>,
}

/// What Git says of a conflict, in lower case. The word alone may be part of a file's name.
const TELLS_OF_A_CONFLICT: [&str; 5] = [
    "conflict (",
    "merge conflict in",
    "automatic merge failed",
    "unresolved conflict",
    "resolve all conflicts",
];

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Git's own words are English: every app `git` is pointed away from its translations
/// (`runner::untranslated`).
pub fn classify_git_error(raw: &str, operation: &str) -> GitErrorInfo {
    let text = raw.to_lowercase();
    let first_line = first_line_without_address(raw);

    // First, for the remote's own words may be about anything below.
    if let Some(words) = remotes_refusal(raw) {
        return GitErrorInfo {
            code: "push-refused-by-remote",
            note: Some(words),
            guidance: None,
        };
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
            // The code says all of it, and Git's lines after it are advice for a terminal.
            note: None,
            guidance: Some("git pull".into()),
        };
    }

    // Before what follows, for Git goes on to name the files, and a name may hold any word.
    if text.contains("would be overwritten") || text.contains("overwritten by merge") {
        return GitErrorInfo {
            code: "local-changes",
            note: first_line,
            guidance: None,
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

    if TELLS_OF_A_CONFLICT.iter().any(|told| text.contains(told)) {
        return GitErrorInfo {
            code: "pull-conflict",
            note: first_line,
            guidance: Some("git status".into()),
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
        // No host of that name, or none that answers: offline, or a wrong address.
        || text.contains("could not resolve host")
        || text.contains("failed to connect to")
    {
        return GitErrorInfo {
            code: "remote-unreachable",
            note: first_line,
            guidance: Some("git remote -v".into()),
        };
    }

    if text.contains("authentication failed")
        || text.contains("permission denied, please try again")
        || (text.contains("permission to") && text.contains("denied to"))
        || text.contains("could not read username")
    {
        return GitErrorInfo {
            code: "remote-auth",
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

/// What the remote said when it refused a push by a hook or a rule of its own, or else the reason Git
/// gives for it. `None` for every other failure, a remote that only has more commits among them.
fn remotes_refusal(raw: &str) -> Option<String> {
    let mut lines = raw.lines().map(str::trim);
    let refused = lines.find(|line| line.starts_with("! [remote rejected]"))?;
    let (_, why) = refused.split_once(" (")?;
    let why = why.strip_suffix(')').unwrap_or(why);
    if why == "non-fast-forward" {
        return None;
    }
    let said = raw.lines().filter_map(|line| line.strip_prefix("remote:"));
    let said = said.map(str::trim).filter(|line| !line.is_empty());
    let words: Vec<String> = said.take(REMOTE_LINES).map(without_addresses).collect();
    if words.is_empty() || raw.split_whitespace().any(is_cut_short) {
        return Some(without_addresses(why));
    }
    Some(words.join(" "))
}

/// `<code>: <git's words>`, without what may be a secret in them.
pub fn classified_error_string(info: &GitErrorInfo) -> String {
    coded(info.code, masked(info.note.as_deref().unwrap_or_default()))
}

/// The refusal of a run nobody classifies, with what Git said but for what may be a secret.
pub fn refused_by_git(said: &str) -> String {
    coded("git-command-failed", masked(said))
}

/// Whether a refusal is over the index's lock. Its path may be masked, where a folder's name reads as a secret;
/// the sentence Git puts it in stays.
pub fn is_over_the_index_lock(said: &str) -> bool {
    let file = || {
        let (_, rest) = said.split_once("Unable to create '")?;
        rest.split_once("': File exists").map(|(file, _)| file)
    };
    said.contains("index.lock") || file().is_some_and(|file| file.contains(MASK))
}

/// The end of what Git and the hooks wrote, where a hook leaves its verdict, as a person may read it: without
/// what may be a secret, and without a terminal's colours.
pub fn last_lines(run: &GitRun) -> Vec<String> {
    const SHOWN: usize = 12;
    /// A hook may print a whole file on one line.
    const LONGEST: usize = 1_000;
    /// A secret is known by the lines around it, and a private key is longer than what is shown.
    const READ: usize = 200;
    let said = git_error_text(run);
    let lines: Vec<&str> = said.trim_end().lines().collect();
    let read = lines.iter().skip(lines.len().saturating_sub(READ));
    let read: Vec<String> = read
        .map(|line| line.chars().take(2 * LONGEST).collect())
        .collect();
    let told = masked(&read.join("\n"));
    let told: Vec<&str> = told.trim_end().lines().collect();
    let last = told.iter().skip(told.len().saturating_sub(SHOWN));
    last.map(|line| line.trim_end().chars().take(LONGEST).collect())
        .collect()
}

pub fn git_error_text(run: &GitRun) -> String {
    let mut parts = Vec::new();
    if !run.stderr.trim().is_empty() {
        parts.push(run.stderr.clone());
    }
    if !run.stdout.trim().is_empty() {
        parts.push(run.stdout.clone());
    }
    parts.join("\n")
}

/// For a person: without what may be a secret.
pub fn first_nonempty_line(text: &str) -> Option<String> {
    let line = text.lines().map(str::trim).find(|line| !line.is_empty());
    line.map(masked)
}

/// The first line that says more than where Git was sending or reading, with `…` for each address.
fn first_line_without_address(raw: &str) -> Option<String> {
    let is_heading = |line: &&str| line.starts_with("To ") || line.starts_with("From ");
    let mut lines = raw.lines().map(str::trim).filter(|line| !line.is_empty());
    let line = lines.find(|line| !is_heading(line))?;
    if !raw.split_whitespace().any(is_cut_short) {
        return Some(without_addresses(line));
    }
    let address = line.find("://")?;
    let start = line[..address].rfind(char::is_whitespace)?;
    Some(format!("{} …", &line[..start]))
}

/// An unescaped `/` before the `@` of an address ends the host there, so Git repeats what precedes it
/// as the name of a computer or a port. Nothing after such an address is safe to show.
fn is_cut_short(word: &str) -> bool {
    let address = word.split_once("://").map(|(_, rest)| rest);
    let before_host = address.and_then(|address| address.rsplit_once('@'));
    before_host.is_some_and(|(before, _)| before.contains(['/', '\\', '?', '#']))
}

/// Git writes an address in quotes, where a folder's name may hold spaces, and `ssh` writes
/// `<user>@<host>:` bare.
fn without_addresses(line: &str) -> String {
    let mut told = String::new();
    let mut rest = line;
    while let Some((before, quoted, after)) = next_quoted(rest) {
        told.push_str(before);
        told.push_str(if is_address(quoted) || names_remote(before, after) {
            "'…'"
        } else {
            &rest[before.len()..rest.len() - after.len()]
        });
        rest = after;
    }
    told.push_str(rest);
    let words = told
        .split(' ')
        .map(|word| if is_address(word) { "…" } else { word });
    words.collect::<Vec<_>>().join(" ")
}

/// The next `'…'` of `text` with what stands before and after it. An apostrophe in a word opens none,
/// and one in an address closes none.
fn next_quoted(text: &str) -> Option<(&str, &str, &str)> {
    let is_in_word = |next: Option<char>| next.is_some_and(char::is_alphanumeric);
    let mut marks = text.match_indices('\'').map(|(at, _)| at);
    let open = marks.find(|at| !is_in_word(text[..*at].chars().next_back()))?;
    let close = marks.find(|at| !is_in_word(text[at + 1..].chars().next()))?;
    Some((&text[..open], &text[open + 1..close], &text[close + 1..]))
}

fn is_address(word: &str) -> bool {
    word.contains("://") || word.contains('@')
}

/// Where a remote may be a folder. Any other quoted path is a file of this computer, and the only clue
/// to a lock that was left or a file that cannot be written.
fn names_remote(before: &str, after: &str) -> bool {
    before.ends_with("failed to push some refs to ")
        || before.ends_with("repository ")
        || after.starts_with(" does not appear to be a git repository")
}
