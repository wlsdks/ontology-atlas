//! Whether the one commit that main has of a ticket's work holds all of it. A squash does; the last commit of a
//! rebase, which main has the work with too, is a part.

use std::collections::HashMap;

use hardened_git::CommitId;

use crate::git::{Git, GitFailed};
use crate::kind::{FileKind, file_kind};

/// Names and counts of [`PAIRS_AT_ONCE`] pairs. More is asked for in halves.
const MOST_OUTPUT: usize = 64 * 1024 * 1024;
const PAIRS_AT_ONCE: usize = 1024;

pub(super) struct Span {
    pub before: CommitId,
    pub after: CommitId,
}

pub(super) struct AsOne {
    pub own: Span,
    pub landed: Span,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Holds {
    AllOfIt,
    APart,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Size {
    added: u32,
    removed: u32,
}

/// Of each code file with changed lines.
type Sizes = HashMap<Vec<u8>, Size>;

impl Holds {
    /// By the lines of each file: a rebase of several commits to one file names that file in its last one too.
    fn of(own: &Sizes, landed: &Sizes) -> Self {
        let is_held = |(path, own): (&Vec<u8>, &Size)| {
            let landed = landed.get(path);
            landed.is_some_and(|it| it.added >= own.added && it.removed >= own.removed)
        };
        if own.iter().all(is_held) {
            Self::AllOfIt
        } else {
            Self::APart
        }
    }
}

impl Git<'_> {
    /// In the order of `asked`; `None` of a pair that Git cannot compare. An error says nothing of any.
    pub(super) fn what_landed_holds(
        &self,
        asked: &[AsOne],
    ) -> Result<Vec<Option<Holds>>, GitFailed> {
        let mut broken = 0;
        let mut told = Vec::with_capacity(asked.len());
        for asked in asked.chunks(PAIRS_AT_ONCE) {
            self.holds_in_halves(asked, &mut broken, &mut told)?;
        }
        Ok(told)
    }

    fn holds_in_halves(
        &self,
        asked: &[AsOne],
        broken: &mut usize,
        told: &mut Vec<Option<Holds>>,
    ) -> Result<(), GitFailed> {
        if *broken >= GitFailed::MOST_BROKEN {
            told.extend(asked.iter().map(|_| None));
            return Ok(());
        }
        match self.sizes_of(asked) {
            Ok(sizes) => {
                let pairs = sizes.as_chunks::<2>().0.iter();
                told.extend(pairs.map(|[own, landed]| Some(Holds::of(own, landed))));
                Ok(())
            }
            Err(error) if !error.is_of_one_part() => Err(error),
            Err(_) if asked.len() > 1 => {
                let (one, other) = asked.split_at(asked.len() / 2);
                self.holds_in_halves(one, broken, told)?;
                self.holds_in_halves(other, broken, told)
            }
            Err(_) => {
                *broken += 1;
                told.push(None);
                Ok(())
            }
        }
    }

    /// Of each pair first the ticket's own, then what landed.
    fn sizes_of(&self, asked: &[AsOne]) -> Result<Vec<Sizes>, GitFailed> {
        let args = [
            "diff-tree",
            "--stdin",
            "--always",
            "-r",
            "-z",
            "--numstat",
            "-w",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--diff-algorithm=myers",
            "--ignore-submodules=all",
        ];
        let spans = asked.iter().flat_map(|one| [&one.own, &one.landed]);
        let asked_of_git: String = spans
            .flat_map(|span| [span.after.as_str(), " ", span.before.as_str(), "\n"])
            .collect();
        let printed = self.bytes(&args, &asked_of_git, MOST_OUTPUT)?;
        let sizes = sizes_in(&printed).ok_or(GitFailed::NotAnAnswer)?;
        if sizes.len() == asked.len() * 2 {
            Ok(sizes)
        } else {
            Err(GitFailed::NotAnAnswer)
        }
    }
}

/// An id alone begins what one pair changed; `<added> <removed> <path>` with tabs between is one file of it.
fn sizes_in(printed: &[u8]) -> Option<Vec<Sizes>> {
    let mut all: Vec<Sizes> = Vec::new();
    for part in printed
        .split(|byte| *byte == 0)
        .filter(|part| !part.is_empty())
    {
        let mut words = part.splitn(3, |byte| *byte == b'\t');
        let (first, removed, path) = (words.next()?, words.next(), words.next());
        let (Some(removed), Some(path)) = (removed, path) else {
            all.push(Sizes::new());
            continue;
        };
        // Of a file that is no text Git counts no lines.
        let (Some(added), Some(removed)) = (count_in(first), count_in(removed)) else {
            continue;
        };
        let is_code = file_kind(&String::from_utf8_lossy(path)) == FileKind::Code;
        if is_code && (added, removed) != (0, 0) {
            let size = Size { added, removed };
            all.last_mut()?.insert(path.to_vec(), size);
        }
    }
    Some(all)
}

fn count_in(word: &[u8]) -> Option<u32> {
    std::str::from_utf8(word).ok()?.parse().ok()
}
