//! The one value the Organization screen reads: every document with its answers and the claims
//! behind them, the five lists, the sources nobody has read, and the problems.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::document_judgement::{Claim, Problem};
use crate::folder_read::FolderRead;
use crate::organization_document::OpenQuestion;
use crate::shape::{Basis, DocumentType, RELATIONS};
use crate::signals::{
    signals, AccountsDiffer, NotKnown, PaperOutOfDate, PastDue, Retired, Secondhand,
    SignalDocument, Signals,
};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewClaim {
    pub basis: Basis,
    pub by: Option<String>,
    pub when: String,
    pub since: Option<String>,
    pub until: Option<String>,
    pub ruled_out: Option<String>,
    pub source: String,
    pub quote: String,
    pub quote_checked: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OverviewAnswer {
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub standing: bool,
    /// Why the answer no longer stands: its newest claim's reason.
    pub retired: Option<Retired>,
    pub claims: Vec<OverviewClaim>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OverviewRelation {
    pub says: &'static str,
    pub one: bool,
    pub answers: Vec<OverviewAnswer>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewDocument {
    pub slug: String,
    #[serde(rename = "type")]
    pub kind: DocumentType,
    pub title: String,
    pub summary: String,
    pub relations: Vec<OverviewRelation>,
    pub open_questions: Vec<OpenQuestion>,
    pub has_reading: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Overview {
    pub documents: Vec<OverviewDocument>,
    pub accounts_differ: Vec<AccountsDiffer>,
    pub paper_out_of_date: Vec<PaperOutOfDate>,
    pub secondhand: Vec<Secondhand>,
    pub not_known: Vec<NotKnown>,
    pub past_due: Vec<PastDue>,
    pub sources_unread: Vec<String>,
    pub problems: Vec<Problem>,
    pub documents_read: usize,
    pub documents_unreadable: usize,
}

/// The signals of a judged folder on `today`.
pub fn folder_signals(folder: &FolderRead, today: &str) -> Signals {
    let documents: Vec<SignalDocument<'_>> = folder
        .documents
        .iter()
        .map(|read| SignalDocument {
            slug: &read.slug,
            kind: read.judgement.kind,
            claims: &read.judgement.claims,
        })
        .collect();
    signals(&documents, today)
}

/// The overview of a judged folder on `today`.
pub fn overview(folder: &FolderRead, today: &str) -> Overview {
    let signals = folder_signals(folder, today);
    let title_of = |slug: &str| {
        folder
            .document(slug)
            .and_then(|read| read.document.text("title"))
            .unwrap_or(slug)
            .to_string()
    };
    let documents = folder
        .documents
        .iter()
        .zip(&signals.status)
        .filter_map(|(read, status)| {
            let kind = read.judgement.kind?;
            Some(OverviewDocument {
                slug: read.slug.clone(),
                kind,
                title: read.document.text("title").unwrap_or_default().to_string(),
                summary: read
                    .document
                    .text("summary")
                    .unwrap_or_default()
                    .to_string(),
                relations: relations(&read.judgement.claims, status, &title_of),
                open_questions: read.document.open_questions.clone(),
                has_reading: !read.document.my_reading.is_empty(),
            })
        })
        .collect();
    let cited: BTreeSet<&str> = folder
        .documents
        .iter()
        .flat_map(|read| crate::document_judgement::cited_sources(&read.document))
        .collect();
    let sources_unread = folder
        .source_files
        .iter()
        .filter(|path| !cited.contains(path.as_str()) && !folder.logged_sources.contains(*path))
        .cloned()
        .collect();
    let mut problems = folder.unreadable.clone();
    problems.extend(
        folder
            .documents
            .iter()
            .flat_map(|read| read.judgement.problems.iter().cloned()),
    );
    Overview {
        documents,
        accounts_differ: signals.accounts_differ,
        paper_out_of_date: signals.paper_out_of_date,
        secondhand: signals.secondhand,
        not_known: signals.not_known,
        past_due: signals.past_due,
        sources_unread,
        problems,
        documents_read: folder.documents.len(),
        documents_unreadable: folder.unreadable.len(),
    }
}

/// One relation while its claims are gathered: the row in the shape table, and for each answer
/// the newest claim's day and why that claim no longer stands.
struct GatheredRelation {
    row: usize,
    relation: OverviewRelation,
    newest: Vec<(String, Option<Retired>)>,
}

/// A document's relations in the shape table's order, each answer once, standing answers first.
/// Quadratic in the claims of one document, which are a few dozen.
fn relations(
    claims: &[Claim],
    status: &[Option<Retired>],
    title_of: &impl Fn(&str) -> String,
) -> Vec<OverviewRelation> {
    let mut gathered: Vec<GatheredRelation> = Vec::new();
    for (claim, why) in claims.iter().zip(status) {
        let at = match gathered
            .iter()
            .position(|relation| relation.row == claim.relation)
        {
            Some(at) => at,
            None => {
                let one = RELATIONS
                    .get(claim.relation)
                    .is_some_and(|row| row.one_at_a_time);
                gathered.push(GatheredRelation {
                    row: claim.relation,
                    relation: OverviewRelation {
                        says: claim.says,
                        one,
                        answers: Vec::new(),
                    },
                    newest: Vec::new(),
                });
                gathered.len() - 1
            }
        };
        let Some(GatheredRelation {
            relation, newest, ..
        }) = gathered.get_mut(at)
        else {
            continue;
        };
        let answer_at = match relation
            .answers
            .iter()
            .position(|answer| answer_key(answer) == claim.answer)
        {
            Some(answer_at) => answer_at,
            None => {
                relation.answers.push(OverviewAnswer {
                    answer: if claim.is_link {
                        title_of(&claim.answer)
                    } else {
                        claim.answer.clone()
                    },
                    to: claim.is_link.then(|| claim.answer.clone()),
                    standing: false,
                    retired: None,
                    claims: Vec::new(),
                });
                newest.push((String::new(), None));
                relation.answers.len() - 1
            }
        };
        if let (Some(answer), Some((when, reason))) = (
            relation.answers.get_mut(answer_at),
            newest.get_mut(answer_at),
        ) {
            answer.standing |= why.is_none();
            if claim.when >= *when {
                *when = claim.when.clone();
                *reason = *why;
            }
            answer.claims.push(OverviewClaim {
                basis: claim.basis,
                by: claim.by.clone(),
                when: claim.when.clone(),
                since: claim.since.clone(),
                until: claim.until.clone(),
                ruled_out: claim.ruled_out.clone(),
                source: claim.source.clone(),
                quote: claim.quote.clone(),
                quote_checked: claim.quote_checked,
            });
        }
    }
    gathered.sort_by_key(|relation| relation.row);
    gathered
        .into_iter()
        .map(
            |GatheredRelation {
                 mut relation,
                 newest,
                 ..
             }| {
                for (answer, (_, reason)) in relation.answers.iter_mut().zip(newest) {
                    answer.retired = if answer.standing { None } else { reason };
                }
                relation.answers.sort_by_key(|answer| !answer.standing);
                relation
            },
        )
        .collect()
}

fn answer_key(answer: &OverviewAnswer) -> &str {
    answer.to.as_deref().unwrap_or(&answer.answer)
}
