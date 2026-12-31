//! Whether a run may change its repository. One that may shows the turn of whoever changes it; every
//! other is a question, and `git` starts for it only with arguments that change nothing.

use crate::HardeningError;
use crate::argv::subcommand_at;
use crate::kept_index::Question;

/// Whoever may change a repository now: that a turn is held, and not that it is the one of the
/// repository the run is for, which the caller claims. `act-door`'s `Turn` is the one there is outside tests
/// (`source-rules/tests/structure_rules/turns.rs`), and `act-door` is above this crate.
pub trait MayChange {}

/// What a run is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Purpose {
    /// It answers a question and changes nothing.
    Ask,
    /// It changes files, the index, a ref or a setting.
    Change(Permit),
}

/// That whoever starts the run may change the repository. It borrows no turn: a run the system holds
/// past its deadline is left behind, and may outlive the turn it began in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Permit(());

impl Purpose {
    pub fn change(_: &impl MayChange) -> Self {
        Self::Change(Permit(()))
    }

    /// `index` is whose index the run reads and writes.
    pub(crate) fn check<S: AsRef<str>>(
        self,
        args: &[S],
        index: Index,
    ) -> Result<(), HardeningError> {
        match self {
            Self::Change(_) => Ok(()),
            Self::Ask if only_asks(args, index) => Ok(()),
            Self::Ask => Err(HardeningError::ChangeWithoutTurn(verb_of(args).to_string())),
        }
    }
}

/// The index a run works on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Index {
    OfTheRepository,
    /// A file only the run uses: the caller's own
    /// ([`GitInvocation::index_file`](crate::GitInvocation::index_file)), or a copy made for it
    /// (`crate::index_copy`).
    OfTheRun,
    /// A copy of the one kept for the questions asked most (`crate::kept_index`).
    Kept(Question),
}

/// These change nothing, whatever stands behind them. `merge-tree` and `mktree` keep what they make
/// as objects that nothing names, as a question that has to fetch one does.
const ONLY_ASK: [&str; 22] = [
    "blame",
    "cat-file",
    "check-attr",
    "check-ignore",
    "diff",
    "diff-index",
    "diff-tree",
    "fmt-merge-msg",
    "for-each-ref",
    "log",
    "ls-files",
    "ls-remote",
    "ls-tree",
    "merge-base",
    "merge-tree",
    "mktree",
    "rev-list",
    "rev-parse",
    "show",
    "show-ref",
    "status",
    "var",
];

/// Whether `args` changes nothing. A verb that is not known here is a change.
fn only_asks<S: AsRef<str>>(args: &[S], index: Index) -> bool {
    let Some(at) = subcommand_at(args) else {
        // `git --version`, or a help text.
        return true;
    };
    let verb = verb_of(args);
    let words = args.iter().skip(at + 1).map(AsRef::as_ref);
    let words: Vec<&str> = words.take_while(|word| *word != "--").collect();
    let has = |one_of: &[&str]| words.iter().any(|word| one_of.contains(word));
    match verb {
        "config" => has(&["--get", "--get-all", "--get-regexp", "--list"]),
        // The words of a program to open what it finds in.
        "grep" => !words
            .iter()
            .any(|word| has_letter(word, 'O') || word.starts_with("--op")),
        "hash-object" => !words.iter().any(|word| has_letter(word, 'w')),
        // Otherwise the first of its files becomes what it made; a later option could say so again.
        "merge-file" => {
            matches!(words.as_slice(), ["-p", files @ ..] if files.iter().all(|file| !file.starts_with('-')))
        }
        "remote" => matches!(words.as_slice(), [] | ["get-url", ..]),
        "sparse-checkout" => words.first() == Some(&"check-rules"),
        "symbolic-ref" => {
            // The second name would be the one it is set to.
            let (options, names): (Vec<&str>, Vec<&str>) =
                words.iter().partition(|word| word.starts_with('-'));
            let only_reads = |option: &&str| ["-q", "--quiet", "--short"].contains(option);
            names.len() == 1 && options.iter().all(only_reads)
        }
        "update-index" => index == Index::OfTheRun,
        "worktree" => words.first() == Some(&"list"),
        verb => ONLY_ASK.contains(&verb) && !words.iter().any(|word| is_output_file(word)),
    }
}

fn verb_of<S: AsRef<str>>(args: &[S]) -> &str {
    let at = subcommand_at(args);
    at.and_then(|at| args.get(at)).map_or("", AsRef::as_ref)
}

/// Whether `word` is a group of short options with `letter` in it. The value of one can stand in the
/// same word, so this may say yes for a question.
fn has_letter(word: &str, letter: char) -> bool {
    word.starts_with('-') && !word.starts_with("--") && word.contains(letter)
}

/// `diff` and `log` write what they say into the file that `--output` names.
fn is_output_file(word: &str) -> bool {
    word == "--output" || word.starts_with("--output=")
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Alone;
    impl MayChange for Alone {}

    fn asked(args: &[&str]) -> Result<(), HardeningError> {
        Purpose::Ask.check(args, Index::OfTheRepository)
    }

    #[test]
    fn a_command_that_changes_a_repository_is_refused_as_a_question_and_runs_as_a_change() {
        for args in [
            &["add", "-A"][..],
            &["branch", "-D", "main"],
            &["checkout", "main"],
            &["commit", "-m", "x"],
            &["-c", "a=b", "commit", "-m", "--get"],
            &["-C", "/elsewhere", "status"],
            &["config", "user.name", "x"],
            &["config", "--unset", "user.name"],
            &["config", "--file", "f", "--add", "k", "v"],
            &["config", "k", "--", "--get"],
            &["diff", "--output=/elsewhere"],
            &["fetch", "--prune", "origin"],
            &["grep", "-Oless", "x"],
            &["grep", "-nO", "x"],
            &["grep", "--open-files-in-pager=less", "x"],
            &["hash-object", "-w", "--stdin"],
            &["hash-object", "-tw", "blob", "note.md"],
            &["hash-object", "-wt", "blob", "note.md"],
            &["init"],
            &["log", "--output", "/elsewhere"],
            &["merge", "--abort"],
            &["merge-file", "a", "b", "c"],
            &["merge-file", "-L", "-p", "a", "b", "c"],
            &["merge-file", "-p", "--no-stdout", "a", "b", "c"],
            &["pull"],
            &["push"],
            &["read-tree", "--empty"],
            &["remote", "set-url", "origin", "x"],
            &["reset", "--hard"],
            &["restore", "--", "a"],
            &["sparse-checkout", "set", "a"],
            &["stash"],
            &["symbolic-ref", "HEAD", "refs/heads/x"],
            &["symbolic-ref", "--delete", "HEAD"],
            &["symbolic-ref", "--delet", "HEAD"],
            &["symbolic-ref", "-qd", "HEAD"],
            &["symbolic-ref", "-m", "why", "HEAD"],
            &["tag", "v1"],
            &["update-index", "-z", "--index-info"],
            &["update-ref", "-d", "refs/heads/x"],
            &["worktree", "add", "/elsewhere"],
            &["a-verb-of-a-later-git"],
        ] {
            let refused = HardeningError::ChangeWithoutTurn(verb_of(args).to_string());
            assert_eq!(asked(args), Err(refused), "{args:?}");
            let change = Purpose::change(&Alone);
            assert_eq!(
                change.check(args, Index::OfTheRepository),
                Ok(()),
                "{args:?}"
            );
        }
    }

    #[test]
    fn a_question_needs_no_turn() {
        for args in [
            &["--version"][..],
            &["-c", "core.quotepath=false", "status", "--porcelain"],
            &[
                "--git-dir=/a",
                "--work-tree=/b",
                "diff",
                "--cached",
                "--quiet",
            ],
            &["config", "--local", "-z", "--get-regexp", "^branch"],
            &["diff", "--output-indicator-new=+", "--", "--output=note.md"],
            &["grep", "-n", "-I", "x", "--", "-O"],
            &["hash-object", "--stdin", "--no-filters"],
            &["merge-file", "-p", "a", "b", "c"],
            &["remote"],
            &["remote", "get-url", "--all", "origin"],
            &["symbolic-ref", "--quiet", "--short", "HEAD"],
            &["worktree", "list", "--porcelain"],
        ] {
            assert_eq!(asked(args), Ok(()), "{args:?}");
        }
        let on_a_copy = ["update-index", "-z", "--index-info"];
        assert_eq!(Purpose::Ask.check(&on_a_copy, Index::OfTheRun), Ok(()));
    }
}
