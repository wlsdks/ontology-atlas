//! How much of a question each source carries, scored as the desk scores its word leads but for
//! every source, not only those whose passages made the list. What a source matched is kept as a
//! tally apart from its text, so a folder is weighed again without a file being read again.

use std::collections::BTreeMap;

use super::terms::{Term, question_terms};
use super::{SourcePassage, question_coverage, term_weights};

/// The terms of one question, ready to be looked for.
pub struct AskedTerms(Vec<Term>);

/// What the passages of one source matched of one question: how many matched each same pieces, and
/// how many there are.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SourceTally {
    passages: usize,
    matches: BTreeMap<Box<[usize]>, usize>,
}

/// Where a source stands to a question.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SourceReach {
    /// The share of the question its best passage covers, each term weighed by its rarity: 0 to 1.
    pub best: f64,
    /// How many of its passages hold a term of the question.
    pub passages: usize,
}

impl AskedTerms {
    pub fn of(question: &str) -> Self {
        Self(
            question_terms(question)
                .iter()
                .map(|term| Term::new(term))
                .collect(),
        )
    }

    /// The question holds no word to look for.
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// O(P × T × L) for P passages of length L and T terms.
    pub fn tally(&self, passages: &[SourcePassage]) -> SourceTally {
        let mut tallied: BTreeMap<Box<[usize]>, usize> = BTreeMap::new();
        for passage in passages {
            let matched: Box<[usize]> = self
                .0
                .iter()
                .map(|term| term.matched_length(&passage.words))
                .collect();
            if matched.iter().any(|&length| length > 0) {
                *tallied.entry(matched).or_default() += 1;
            }
        }
        SourceTally {
            passages: passages.len(),
            matches: tallied,
        }
    }

    /// Where each source stands, in the order given, with terms weighed by their rarity among all
    /// of `sources`. O(M × T) for M distinct matches.
    pub fn reach(&self, sources: &[&SourceTally]) -> Vec<SourceReach> {
        let scanned = sources.iter().map(|source| source.passages).sum();
        let matches = sources
            .iter()
            .flat_map(|source| &source.matches)
            .map(|(matched, &times)| (&**matched, times));
        let weights = term_weights(&matches, &self.0, scanned);
        sources
            .iter()
            .map(|source| SourceReach {
                best: source
                    .matches
                    .keys()
                    .map(|matched| question_coverage(matched, &weights, &self.0))
                    .fold(0.0, f64::max),
                passages: source.matches.values().sum(),
            })
            .collect()
    }
}
