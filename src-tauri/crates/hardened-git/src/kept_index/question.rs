//! The questions a kept index answers, and what `git` is told for them.

use crate::argv::subcommand_at;
use crate::index_copy::compares_the_disk;

/// A question that a kept index answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Question {
    /// `remembers` which files `git` found untracked in each folder.
    Status {
        remembers: bool,
    },
    Diff,
}

/// One thread: several take three times the processor time to end a few hundredths of a second
/// sooner.
const ONE_THREAD: &str = "core.preloadIndex=false";
/// `git` would put the second part of a split one into the repository's folder.
const IN_ONE_FILE: &str = "core.splitIndex=false";
const LEAVES_TOUCHED_FILES_OUT: &str = "diff.autoRefreshIndex=true";

impl Question {
    /// `None` for any other run, and for one with settings of its own: what `git` finds out under
    /// them holds for no other.
    pub(super) fn of<S: AsRef<str>>(args: &[S]) -> Option<Self> {
        if subcommand_at(args) != Some(0) {
            return None;
        }
        let words: Vec<&str> = args.iter().map(AsRef::as_ref).collect();
        match words.split_first()? {
            (&"status", words) => {
                let names_no_file = |word: &&str| {
                    *word == "-z"
                        || word.starts_with("--")
                            && *word != "--"
                            && !word.starts_with("--ignored")
                            && !word.starts_with("--pathspec")
                };
                (words.contains(&"--untracked-files=all") && words.iter().all(names_no_file))
                    .then_some(Self::Status { remembers: true })
            }
            (&"diff", words) => {
                // `--raw` names the object of a file on disk only where the index knows that file,
                // and the others end like a run that failed.
                let is_another = |word: &&str| ["--raw", "--quiet", "--exit-code"].contains(word);
                (compares_the_disk(args) && !words.iter().any(is_another)).then_some(Self::Diff)
            }
            _ => None,
        }
    }

    /// What stands before the verb.
    pub(crate) const fn settings(self) -> &'static [&'static str] {
        match self {
            Self::Status { remembers: true } => &[
                "-c",
                ONE_THREAD,
                "-c",
                IN_ONE_FILE,
                "-c",
                "core.untrackedCache=true",
                // `git` uses its memory only for what this setting shows.
                "-c",
                "status.showUntrackedFiles=all",
            ],
            Self::Status { remembers: false } => &[
                "-c",
                ONE_THREAD,
                "-c",
                IN_ONE_FILE,
                "-c",
                "core.untrackedCache=false",
            ],
            Self::Diff => &[
                "-c",
                ONE_THREAD,
                "-c",
                IN_ONE_FILE,
                "-c",
                LEAVES_TOUCHED_FILES_OUT,
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_whole_question_without_settings_of_its_own_is_one() {
        let status = Some(Question::Status { remembers: true });
        for (args, question) in [
            ("status -z --porcelain=v2 --untracked-files=all", status),
            ("status --porcelain", None),
            ("status --untracked-files=no", None),
            ("status --untracked-files=all --ignored=matching", None),
            ("status --untracked-files=all -- src", None),
            ("status --untracked-files=all src", None),
            ("status --untracked-files=all --pathspec-from-file=x", None),
            ("-c core.fileMode=false status --untracked-files=all", None),
            ("--git-dir=/x status --untracked-files=all", None),
            ("diff --numstat -z HEAD", Some(Question::Diff)),
            ("diff --cached --numstat", None),
            ("diff --raw HEAD", None),
            ("diff --quiet", None),
            ("diff --exit-code", None),
            ("-c core.autocrlf=true diff", None),
            ("add --all", None),
            ("", None),
        ] {
            let words: Vec<&str> = args.split_whitespace().collect();
            assert_eq!(Question::of(&words), question, "{args}");
        }
    }
}
