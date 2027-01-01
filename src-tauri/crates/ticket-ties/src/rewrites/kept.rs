//! The file one repository's rewritten lines are kept in: ids of commits and numbers of lines, no name of a
//! file, no ticket and no text.

use std::collections::{HashMap, HashSet};

use serde::de::Error as _;
use serde::{Deserialize, Serialize};

use crate::shelf::Shelved;

/// A commit by its place in [`Commits`].
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[serde(transparent)]
pub(super) struct CommitNumber(u32);

impl CommitNumber {
    pub(super) fn index(self) -> usize {
        usize::try_from(self.0).unwrap_or(usize::MAX)
    }
}

/// Every commit the book names, one id behind the other.
#[derive(Debug, Default)]
pub(super) struct Commits {
    ids: String,
    /// The length of one id.
    digits: usize,
    /// Empty until a commit is added.
    numbers: HashMap<Box<str>, CommitNumber>,
}

impl Commits {
    pub(super) fn count(&self) -> usize {
        self.ids.len().checked_div(self.digits).unwrap_or(0)
    }

    pub(super) fn id(&self, number: CommitNumber) -> &str {
        let start = number.index().saturating_mul(self.digits);
        let end = start.saturating_add(self.digits);
        self.ids.get(start..end).unwrap_or_default()
    }

    /// An id of another length than the rest is of another repository, which [`Book::is_of`] tells first.
    pub(super) fn number_of(&mut self, id: &str) -> CommitNumber {
        if self.numbers.is_empty() {
            self.digits = id.len();
            let known = (0..).map(CommitNumber).take(self.count());
            self.numbers = known.map(|one| (self.id(one).into(), one)).collect();
        }
        if let Some(number) = self.numbers.get(id) {
            return *number;
        }
        let next = self.push(id);
        self.numbers.insert(id.into(), next);
        next
    }

    fn push(&mut self, id: &str) -> CommitNumber {
        let next = CommitNumber(u32::try_from(self.count()).unwrap_or(u32::MAX));
        self.ids.push_str(id);
        next
    }
}

/// A commit that is no merge, and the one before it; `None` where Git knows of none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Written(pub CommitNumber, pub Option<CommitNumber>);

/// The commits a ticket names.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub(super) struct Ends {
    #[serde(rename = "b")]
    pub base: CommitNumber,
    #[serde(rename = "c")]
    pub commit: CommitNumber,
    #[serde(rename = "l", default, skip_serializing_if = "Option::is_none")]
    pub landed: Option<CommitNumber>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum CameToMain {
    /// By its own commits, and what lies between the two ends may be compared at once.
    Whole,
    /// By its own commits, of which each has to be compared alone: the base has changes of its own.
    OneByOne,
    /// As one other commit that holds all of it.
    Squashed(Written),
    /// As one other commit that holds a part of it alone.
    InPart(Written),
}

/// What lies between the ends.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Reach {
    pub ends: Ends,
    /// On the line of first parents.
    pub chain: Vec<Written>,
    pub beside: Vec<Written>,
    pub came: CameToMain,
}

impl Reach {
    pub(super) fn written(&self) -> impl Iterator<Item = &Written> {
        self.chain.iter().chain(&self.beside)
    }
}

/// From one commit to a later one.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub(super) struct Step {
    pub before: CommitNumber,
    pub after: CommitNumber,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct StepLines {
    pub added: u32,
    /// How many lines of each commit it replaced or removed.
    pub replaced: Vec<(CommitNumber, u32)>,
}

#[derive(Debug, Default)]
pub(super) struct Book {
    pub commits: Commits,
    pub reaches: Vec<Reach>,
    pub steps: HashMap<Step, StepLines>,
}

impl Book {
    /// Whether the ids in it are as long as those of the repository, or there are none.
    pub(super) fn is_of(&self, id_length: usize) -> bool {
        self.commits.digits == 0 || self.commits.digits == id_length
    }

    /// Drops what is of no ticket any more: the reaches whose ends are not among `ends`, every step not among
    /// `steps`, and the commits that only those named.
    pub(super) fn keep_only(&mut self, ends: &HashSet<Ends>, steps: &HashSet<Step>) {
        let before = (self.reaches.len(), self.steps.len());
        self.reaches.retain(|reach| ends.contains(&reach.ends));
        self.steps.retain(|step, _| steps.contains(step));
        if before != (self.reaches.len(), self.steps.len()) {
            self.number_anew();
        }
    }

    fn number_anew(&mut self) {
        let old = std::mem::take(&mut self.commits);
        let mut kept = Commits {
            digits: old.digits,
            ..Commits::default()
        };
        let mut numbers: Vec<Option<CommitNumber>> = vec![None; old.count()];
        let mut anew = |number: &mut CommitNumber| {
            if let Some(known) = numbers.get_mut(number.index()) {
                *number = *known.get_or_insert_with(|| kept.push(old.id(*number)));
            }
        };
        let written = |one: &mut Written, anew: &mut dyn FnMut(&mut CommitNumber)| {
            anew(&mut one.0);
            one.1.iter_mut().for_each(anew);
        };
        for reach in &mut self.reaches {
            anew(&mut reach.ends.base);
            anew(&mut reach.ends.commit);
            reach.ends.landed.iter_mut().for_each(&mut anew);
            for one in reach.chain.iter_mut().chain(&mut reach.beside) {
                written(one, &mut anew);
            }
            if let CameToMain::Squashed(one) | CameToMain::InPart(one) = &mut reach.came {
                written(one, &mut anew);
            }
        }
        let steps = std::mem::take(&mut self.steps).into_iter();
        self.steps = steps
            .map(|(mut step, mut lines)| {
                anew(&mut step.before);
                anew(&mut step.after);
                for (commit, _) in &mut lines.replaced {
                    anew(commit);
                }
                (step, lines)
            })
            .collect();
        self.commits = kept;
    }

    fn names_only_known_commits(&self) -> bool {
        let is_known = |number: CommitNumber| number.index() < self.commits.count();
        let is_written = |one: &Written| is_known(one.0) && one.1.is_none_or(is_known);
        let is_reach = |reach: &Reach| {
            let Ends {
                base,
                commit,
                landed,
            } = reach.ends;
            let came = match &reach.came {
                CameToMain::Squashed(one) | CameToMain::InPart(one) => is_written(one),
                CameToMain::Whole | CameToMain::OneByOne => true,
            };
            came && is_known(base)
                && is_known(commit)
                && landed.is_none_or(is_known)
                && reach.written().all(is_written)
        };
        let is_step = |(step, lines): (&Step, &StepLines)| {
            is_known(step.before)
                && is_known(step.after)
                && lines.replaced.iter().all(|(commit, _)| is_known(*commit))
        };
        self.reaches.iter().all(is_reach) && self.steps.iter().all(is_step)
    }
}

type ReachRow = (Ends, Vec<Written>, Vec<Written>, CameToMain);
type StepRow = (CommitNumber, CommitNumber, u32, Vec<(CommitNumber, u32)>);

#[derive(Serialize, Deserialize)]
struct File {
    format: u32,
    /// Two repositories never share a file; this says so of the one that is read.
    repository: String,
    digits: usize,
    commits: String,
    reaches: Vec<ReachRow>,
    steps: Vec<StepRow>,
}

impl Shelved for Book {
    const BUILD: &str = "rewrites-2";
    const FORMAT: u32 = 2;
    /// Some ten times what 30,000 tickets of twenty commits each take.
    const MOST_BYTES: u64 = 512 * 1024 * 1024;

    fn read(bytes: &[u8], repository: &str) -> serde_json::Result<Self> {
        let file: File = serde_json::from_slice(bytes)?;
        if file.repository != repository {
            return Err(serde_json::Error::custom("of another repository"));
        }
        let is_whole = match file.digits {
            0 => file.commits.is_empty(),
            digits => file.commits.is_ascii() && file.commits.len().is_multiple_of(digits),
        };
        let reach = |(ends, chain, beside, came): ReachRow| Reach {
            ends,
            chain,
            beside,
            came,
        };
        let step = |(before, after, added, replaced): StepRow| {
            (Step { before, after }, StepLines { added, replaced })
        };
        let book = Self {
            commits: Commits {
                ids: file.commits,
                digits: file.digits,
                numbers: HashMap::new(),
            },
            reaches: file.reaches.into_iter().map(reach).collect(),
            steps: file.steps.into_iter().map(step).collect(),
        };
        if is_whole && book.names_only_known_commits() {
            Ok(book)
        } else {
            Err(serde_json::Error::custom("a commit that is not in it"))
        }
    }

    fn text(&self, repository: &str) -> serde_json::Result<Vec<u8>> {
        let reach = |reach: &Reach| {
            let (chain, beside) = (reach.chain.clone(), reach.beside.clone());
            (reach.ends, chain, beside, reach.came)
        };
        let step = |(step, lines): (&Step, &StepLines)| {
            (step.before, step.after, lines.added, lines.replaced.clone())
        };
        let mut steps: Vec<StepRow> = self.steps.iter().map(step).collect();
        steps.sort_unstable();
        serde_json::to_vec(&File {
            format: Self::FORMAT,
            repository: repository.to_string(),
            digits: self.commits.digits,
            commits: self.commits.ids.clone(),
            reaches: self.reaches.iter().map(reach).collect(),
            steps,
        })
    }
}
