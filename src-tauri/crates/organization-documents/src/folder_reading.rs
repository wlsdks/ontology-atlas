//! The folder as the brief before a meeting and the org chart read it: each document's standing
//! claims and the overview's lists, computed once by the overview's own signals. Nothing here
//! decides a standing answer a second way.

use std::collections::HashMap;

use serde::Serialize;

use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::organization_document::OpenQuestion;
use crate::overview::folder_signals;
use crate::shape::{DUE, Day, DocumentType, ENDED, ENDED_WITHOUT_DATE, STATE};
use crate::signals::{Signals, commitment_closed, latest_due, past_due};

pub(crate) const PROMISED_BY: &str = "promised_by";
pub(crate) const PROMISED_TO: &str = "promised_to";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentReference {
    pub slug: String,
    pub title: String,
}

/// A commitment that is neither done nor dropped.
pub(crate) struct OpenCommitment<'a> {
    pub(crate) slug: &'a str,
    pub(crate) promised_by: Vec<&'a str>,
    pub(crate) promised_to: Vec<&'a str>,
    pub(crate) due: Option<&'a str>,
    pub(crate) state: Option<&'a str>,
    pub(crate) past_due: bool,
}

/// The folder's standing claims and the overview's lists.
pub(crate) struct Reading<'a> {
    pub(crate) folder: &'a FolderRead,
    pub(crate) signals: Signals,
    /// The open questions of each seat's `ask`, by the seat's slug, in the folder's order.
    pub(crate) asks: HashMap<&'a str, Vec<(&'a str, &'a OpenQuestion)>>,
    today: Day,
}

impl<'a> Reading<'a> {
    pub(crate) fn new(folder: &'a FolderRead, today: &Day) -> Self {
        let mut asks: HashMap<&str, Vec<(&str, &OpenQuestion)>> = HashMap::new();
        for read in folder
            .documents
            .iter()
            .filter(|read| read.judgement.kind.is_some())
        {
            for question in &read.document.open_questions {
                if let Some(ask) = question.ask.as_deref() {
                    asks.entry(ask)
                        .or_default()
                        .push((read.slug.as_str(), question));
                }
            }
        }
        Self {
            folder,
            signals: folder_signals(folder, today),
            asks,
            today: today.clone(),
        }
    }

    /// The day the unit or role `at` ended, or [`ENDED_WITHOUT_DATE`]. `None` while it stands, also
    /// when the day it is to end is known.
    pub(crate) fn ended(&self, at: usize) -> Option<&'a str> {
        self.standing_answers(at, ENDED)
            .into_iter()
            .find(|day| *day == ENDED_WITHOUT_DATE || *day <= self.today.as_str())
    }

    pub(crate) fn title_of(&self, slug: &'a str) -> &'a str {
        self.folder.title_of(slug)
    }

    pub(crate) fn reference(&self, slug: &str) -> DocumentReference {
        DocumentReference {
            slug: slug.to_string(),
            title: self.folder.title_of(slug).to_string(),
        }
    }

    /// The standing claims of document `at`, in its order.
    pub(crate) fn standing_claims(&self, at: usize) -> impl Iterator<Item = &'a Claim> + '_ {
        let claims: &'a [Claim] = self
            .folder
            .documents
            .get(at)
            .map_or_default(|read| read.judgement.claims.as_slice());
        let status = self.signals.status.get(at);
        claims
            .iter()
            .enumerate()
            .filter(move |(position, _)| {
                status.and_then(|status| status.get(*position)) == Some(&None)
            })
            .map(|(_, claim)| claim)
    }

    pub(crate) fn standing(&self, at: usize, says: &str) -> Vec<&'a Claim> {
        self.standing_claims(at)
            .filter(|claim| claim.says == says)
            .collect()
    }

    /// The distinct standing answers of `says` on document `at`, in the overview's order: by the
    /// first claim of each answer, standing or not.
    pub(crate) fn standing_answers(&self, at: usize, says: &str) -> Vec<&'a str> {
        let claims: &'a [Claim] = self
            .folder
            .documents
            .get(at)
            .map_or_default(|read| read.judgement.claims.as_slice());
        let status = self.signals.status.get(at);
        let mut answers: Vec<(&'a str, bool)> = Vec::new();
        for (position, claim) in claims.iter().enumerate() {
            if claim.says != says {
                continue;
            }
            let stands = status.and_then(|status| status.get(position)) == Some(&None);
            match answers
                .iter_mut()
                .find(|(answer, _)| *answer == claim.answer)
            {
                Some((_, standing)) => *standing |= stands,
                None => answers.push((claim.answer.as_str(), stands)),
            }
        }
        answers
            .into_iter()
            .filter(|(_, standing)| *standing)
            .map(|(answer, _)| answer)
            .collect()
    }

    pub(crate) fn position(&self, slug: &str) -> Option<usize> {
        self.folder
            .documents
            .binary_search_by(|read| read.slug.as_str().cmp(slug))
            .ok()
    }

    /// The open commitments, past due first, then by date with no date last, then by slug.
    pub(crate) fn open_commitments(&self, today: &Day) -> Vec<OpenCommitment<'a>> {
        let mut commitments: Vec<OpenCommitment<'a>> = self
            .folder
            .documents
            .iter()
            .enumerate()
            .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Commitment))
            .filter_map(|(at, read)| {
                let due = self.standing(at, DUE);
                let state = self.standing(at, STATE);
                if commitment_closed(&state) {
                    return None;
                }
                Some(OpenCommitment {
                    slug: read.slug.as_str(),
                    promised_by: self.standing_answers(at, PROMISED_BY),
                    promised_to: self.standing_answers(at, PROMISED_TO),
                    due: latest_due(&due),
                    state: state.first().map(|claim| claim.answer.as_str()),
                    past_due: past_due(&due, &state, today).is_some(),
                })
            })
            .collect();
        commitments.sort_by_key(|commitment| {
            (
                !commitment.past_due,
                commitment.due.is_none(),
                commitment.due,
                commitment.slug,
            )
        });
        commitments
    }
}

/// The one answer of `claims` when exactly one distinct answer stands.
pub(crate) fn only_answer<'a>(claims: &[&'a Claim]) -> Option<&'a str> {
    let first = claims.first()?.answer.as_str();
    claims
        .iter()
        .all(|claim| claim.answer == first)
        .then_some(first)
}
