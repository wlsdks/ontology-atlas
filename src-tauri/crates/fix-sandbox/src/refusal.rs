//! Which commands Atlas leaves to the person, said before anything runs: anything that reaches a
//! remote or merges with Git, and the GitHub command line. This list is not the guard, only an
//! early, plain answer, and it reads words conservatively (`echo git push` counts too). The
//! sandbox is the guard: whatever spelling this misses still has no network, and cannot write any
//! ref but the fix branch, the shared objects, the config or the hooks.

const GIT_VERBS: &[&str] = &["push", "pull", "merge", "remote", "fetch"];

/// Why a command is the person's to run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// `git push|pull|merge|remote|fetch`.
    GitRemoteOrMerge,
    /// `gh`.
    Gh,
}

/// Git commands that make a folder in the worktree's administrative folder (`rebase-merge`,
/// `sequencer`, `BISECT_*` logs under `refs`, `rebase-apply`), which no command in a fix may make.
const ADMIN_FOLDER_VERBS: &[&str] = &["rebase", "cherry-pick", "revert", "bisect", "am"];

/// Said after a command that names one of `ADMIN_FOLDER_VERBS`: the sandbox refuses it as
/// `Operation not permitted`, which alone does not say why.
pub(crate) const ADMIN_FOLDER_LINE: &str = "[atlas] git rebase, cherry-pick, revert, bisect and \
     am need a folder in Git's administrative folder, which no command in a fix may create, so \
     they fail here with \"Operation not permitted\". Make the change as plain edits and commits \
     instead.";

/// Why `command` with `args` is the person's to run, if it is. A shell script passed as one word
/// (`sh -c "git push"`) is read word by word too.
pub fn refusal(command: &str, args: &[String]) -> Option<Refusal> {
    let mut found = None;
    for words in segments(command, args) {
        if words.iter().any(|word| word == "gh") {
            return Some(Refusal::Gh);
        }
        if git_verbs(&words).any(|word| GIT_VERBS.contains(&word)) {
            found = Some(Refusal::GitRemoteOrMerge);
        }
    }
    found
}

/// Whether `command` with `args` names a Git command the sandbox stops (`ADMIN_FOLDER_VERBS`).
pub(crate) fn needs_admin_folder(command: &str, args: &[String]) -> bool {
    segments(command, args)
        .iter()
        .any(|words| git_verbs(words).any(|word| ADMIN_FOLDER_VERBS.contains(&word)))
}

fn segments(command: &str, args: &[String]) -> Vec<Vec<String>> {
    let text = std::iter::once(command)
        .chain(args.iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ");
    text.split(['\n', ';', '&', '|', '(', ')', '`', '{', '}'])
        .map(|segment| {
            segment
                .split_whitespace()
                .map(|word| word.trim_matches(['"', '\'', '$', '\\']))
                .map(|word| word.rsplit('/').next().unwrap_or(word).to_string())
                .collect()
        })
        .collect()
}

fn git_verbs(words: &[String]) -> impl Iterator<Item = &str> {
    words
        .iter()
        .map(String::as_str)
        .skip_while(|word| *word != "git")
        .skip(1)
}
