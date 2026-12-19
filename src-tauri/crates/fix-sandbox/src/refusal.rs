//! Which commands never run without the person, whatever the sandbox would allow: anything that
//! reaches a remote or merges with Git, and the GitHub command line. Read conservatively: a word
//! that only looks like one (`echo git push`) still counts. The sandbox stays the guard for any
//! spelling this misses: it has no network and cannot write the repository's `.git`.

const GIT_VERBS: &[&str] = &["push", "pull", "merge", "remote", "fetch"];

/// Why a command is the person's to run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// `git push|pull|merge|remote|fetch`.
    GitRemoteOrMerge,
    /// `gh`.
    Gh,
}

/// Why `command` with `args` is the person's to run, if it is. A shell script passed as one word
/// (`sh -c "git push"`) is read word by word too.
pub fn refusal(command: &str, args: &[String]) -> Option<Refusal> {
    let text = std::iter::once(command)
        .chain(args.iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ");
    let mut found = None;
    for segment in text.split(['\n', ';', '&', '|', '(', ')', '`', '{', '}']) {
        let words: Vec<&str> = segment
            .split_whitespace()
            .map(|word| word.trim_matches(['"', '\'', '$', '\\']))
            .map(|word| word.rsplit('/').next().unwrap_or(word))
            .collect();
        if words.contains(&"gh") {
            return Some(Refusal::Gh);
        }
        let mut after_git = words.iter().skip_while(|word| **word != "git").skip(1);
        if after_git.any(|word| GIT_VERBS.contains(word)) {
            found = Some(Refusal::GitRemoteOrMerge);
        }
    }
    found
}
