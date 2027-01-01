//! The files between the two commits of each of many tickets, in one run of Git.

use std::collections::HashSet;
use std::path::Path;

use hardened_git::{CommitId, GitRunError};

use crate::git::{Git, GitFailed};

/// Names alone, of [`PAIRS_AT_ONCE`] changes. More is asked for in halves.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;
const PAIRS_AT_ONCE: usize = 4096;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct Pair {
    pub base: CommitId,
    pub commit: CommitId,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Between {
    /// From the top of the repository; of a moved file both names.
    Files(Vec<String>),
    /// Git has one of the two commits no more, or not the list of its files.
    NotInGit,
    /// Git has both and cannot compare them, as where a folder's list of files is lost.
    Broken,
}

/// Tells `told` of each pair as it is known. An error leaves the pairs that were not told of for a later
/// look.
pub(crate) fn between(
    folder: &Path,
    pairs: &[Pair],
    stop: &dyn Fn() -> bool,
    told: &mut dyn FnMut(&Pair, Between),
) -> Result<(), GitFailed> {
    let git = Git { folder, stop };
    let mut broken = 0;
    for pairs in pairs.chunks(PAIRS_AT_ONCE) {
        let pairs = git.with_both(Part::Commit, pairs.iter().collect(), told)?;
        if !git.compare(&pairs, told)? {
            // Asked only now: Git has to open each commit for it.
            let pairs = git.with_both(Part::Tree, pairs, told)?;
            git.compare_in_halves(&pairs, &mut broken, told)?;
        }
    }
    if broken > 0 {
        return Err(GitFailed::Compare(broken));
    }
    Ok(())
}

/// What Git is asked of a commit. A clone without trees has it and not its files' names.
#[derive(Clone, Copy)]
enum Part {
    Commit,
    Tree,
}

impl Git<'_> {
    /// Those of `pairs` whose two commits Git has this part of, and tells of the others. One it lacks would
    /// end the comparison of all, or be passed over without a word.
    fn with_both<'p>(
        &self,
        part: Part,
        pairs: Vec<&'p Pair>,
        told: &mut dyn FnMut(&Pair, Between),
    ) -> Result<Vec<&'p Pair>, GitFailed> {
        let ids: HashSet<&str> = pairs
            .iter()
            .flat_map(|pair| [pair.base.as_str(), pair.commit.as_str()])
            .collect();
        let (of_it, kind) = match part {
            Part::Commit => (" ", "commit "),
            Part::Tree => ("^{tree} ", "tree "),
        };
        let asked: String = ids.iter().flat_map(|id| [id, of_it, id, "\n"]).collect();
        let check = "--batch-check=%(objecttype) %(rest)";
        let rows = self.text(&["cat-file", check], &asked, MOST_OUTPUT)?;
        let there: HashSet<&str> = rows
            .lines()
            .filter_map(|row| row.strip_prefix(kind))
            .collect();
        let has = |id: &CommitId| there.contains(id.as_str());
        let (there, gone) = pairs
            .into_iter()
            .partition(|pair| has(&pair.base) && has(&pair.commit));
        let gone: Vec<&Pair> = gone;
        for pair in gone {
            told(pair, Between::NotInGit);
        }
        Ok(there)
    }

    /// False where Git could not compare them all in one run.
    fn compare(
        &self,
        pairs: &[&Pair],
        told: &mut dyn FnMut(&Pair, Between),
    ) -> Result<bool, GitFailed> {
        if pairs.is_empty() {
            return Ok(true);
        }
        // With one parent named, Git takes it for the commit's own. `--always` has it name a commit that
        // changed nothing too. A moved file is its old name gone and its new one come, which is all that is
        // asked here; to pair the two took six sevenths of the time.
        let args = [
            "diff-tree",
            "--stdin",
            "--always",
            "-r",
            "--no-renames",
            "-z",
            "--name-status",
            "--no-ext-diff",
            // Else the files checked out, and not the two commits, say whether a submodule counts.
            "--ignore-submodules=none",
        ];
        let asked: String = pairs
            .iter()
            .flat_map(|pair| [pair.commit.as_str(), " ", pair.base.as_str(), "\n"])
            .collect();
        let printed = match self.text(&args, &asked, MOST_OUTPUT) {
            Err(GitFailed::Run(GitRunError::OutputTooLarge) | GitFailed::Ended(_)) => None,
            printed => Some(printed?),
        };
        let Some(all) = printed.and_then(|printed| changed_in_turn(&printed, pairs)) else {
            return Ok(false);
        };
        for (pair, files) in pairs.iter().zip(all) {
            told(pair, Between::Files(files));
        }
        Ok(true)
    }

    fn compare_in_halves(
        &self,
        pairs: &[&Pair],
        broken: &mut usize,
        told: &mut dyn FnMut(&Pair, Between),
    ) -> Result<(), GitFailed> {
        if self.compare(pairs, told)? {
            return Ok(());
        }
        if let [pair] = pairs {
            told(pair, Between::Broken);
            *broken += 1;
            return if *broken < GitFailed::MOST_BROKEN {
                Ok(())
            } else {
                Err(GitFailed::Compare(*broken))
            };
        }
        let (one, other) = pairs.split_at(pairs.len() / 2);
        self.compare_in_halves(one, broken, told)?;
        self.compare_in_halves(other, broken, told)
    }
}

/// The names under each commit. A row names the commit and not what it was compared with, so two pairs of one
/// commit are told apart by their turn; `None` where the turns do not match what was asked.
fn changed_in_turn(printed: &str, pairs: &[&Pair]) -> Option<Vec<Vec<String>>> {
    let mut fields = printed.split_terminator('\0').peekable();
    let mut all = Vec::with_capacity(pairs.len());
    for pair in pairs {
        if fields.next()? != pair.commit.as_str() {
            return None;
        }
        let mut files = Vec::new();
        while fields.next_if(|field| is_a_status(field)).is_some() {
            files.push(fields.next()?.to_string());
        }
        all.push(files);
    }
    fields.next().is_none().then_some(all)
}

/// `M`: a commit's id is longer.
fn is_a_status(field: &str) -> bool {
    field.len() == 1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(commit: char, base: char) -> Pair {
        let id = |of: char| CommitId::new(&of.to_string().repeat(40)).unwrap();
        Pair {
            base: id(base),
            commit: id(commit),
        }
    }

    #[test]
    fn two_pairs_of_one_commit_are_told_apart_by_their_turn() {
        let (one, other) = (pair('c', 'a'), pair('c', 'b'));
        let c = one.commit.as_str();
        let printed = format!("{c}\0D\0a b\0A\0c\0A\0new\0{c}\0M\0new\0");
        let told = changed_in_turn(&printed, &[&one, &other]).unwrap();
        assert_eq!(told, [vec!["a b", "c", "new"], vec!["new"]]);
    }

    #[test]
    fn an_answer_that_does_not_fit_the_question_is_not_taken() {
        let (one, other) = (pair('c', 'a'), pair('d', 'a'));
        let (c, d) = (one.commit.as_str(), other.commit.as_str());
        for printed in [
            format!("{c}\0M\0new\0"),
            format!("{d}\0{c}\0"),
            format!("{c}\0{d}\0{c}\0"),
            format!("{c}\0{d}\0M\0"),
        ] {
            assert_eq!(changed_in_turn(&printed, &[&one, &other]), None);
        }
    }
}
