//! The one value the Organization screen reads: every document with its answers and the claims
//! behind them, the five lists, the sources nobody has read, and the problems.

use std::collections::BTreeSet;

use serde::Serialize;

use crate::document_judgement::{Claim, Problem};
use crate::folder_read::FolderRead;
use crate::organization_document::OpenQuestion;
use crate::shape::{Basis, Day, DocumentType};
use crate::signals::{
    AccountsDiffer, NotKnown, PaperOutOfDate, PastDue, Retired, Secondhand, SignalDocument,
    Signals, signals,
};
use crate::source_text::composed_path;
use crate::work_bands::{ByWork, WorkBand, by_work};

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

impl From<&Claim> for OverviewClaim {
    fn from(claim: &Claim) -> Self {
        Self {
            basis: claim.basis,
            by: claim.by.clone(),
            when: claim.when.clone(),
            since: claim.since.clone(),
            until: claim.until.clone(),
            ruled_out: claim.ruled_out.clone(),
            source: claim.source.clone(),
            quote: claim.quote.clone(),
            quote_checked: claim.quote_checked,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewAnswer {
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub standing: bool,
    /// Why the answer no longer stands: its newest claim's reason.
    pub retired: Option<Retired>,
    pub claims: Vec<OverviewClaim>,
    /// What identifies each of its claims that is not ruled out: what a person who says it is not
    /// so was shown ([`crate::ruling::ask_rule_out`]).
    pub claim_ids: Vec<String>,
    /// Of an answer ruled out, the ruling to take back.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ruling: Option<AnswerRuling>,
}

/// The newest ruling against an answer, as [`crate::ruling::restore_ruled_out`] takes it back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AnswerRuling {
    /// What identifies each claim it marked.
    pub claims: Vec<String>,
    /// The day it was made.
    pub on: String,
}

impl AnswerRuling {
    /// `ruling` once `claim` is counted in: an older day is another ruling's, and is left out.
    fn with(ruling: Option<Self>, claim: &Claim) -> Option<Self> {
        let Some(on) = claim.ruled_out.as_deref() else {
            return ruling;
        };
        match ruling {
            Some(mut ruling) if ruling.on == on => {
                ruling.claims.push(claim.id.clone());
                Some(ruling)
            }
            Some(ruling) if ruling.on.as_str() > on => Some(ruling),
            _ => Some(Self {
                claims: vec![claim.id.clone()],
                on: on.to_string(),
            }),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OverviewRelation {
    /// The relation's word, or for a fact `fact:` and its name.
    pub says: String,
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
    /// The folder by its work, the one with the most pressing finding first.
    pub work_bands: Vec<WorkBand>,
    /// The documents with a finding that belong to no work, ordered the same way.
    pub unattached: Vec<String>,
    pub sources_unread: Vec<String>,
    pub problems: Vec<Problem>,
    pub documents_read: usize,
    pub documents_unreadable: usize,
}

/// The signals of a judged folder on `today`.
pub fn folder_signals(folder: &FolderRead, today: &Day) -> Signals {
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

/// The files under `sources/` that no claim cites and no read entry of the log names, in name
/// order, every name compared composed ([`composed_path`]). None when the log could not be read,
/// since any of them may be in it. Linear in the claims and the files.
pub(crate) fn sources_unread(folder: &FolderRead) -> Vec<String> {
    if folder.log_unreadable.is_some() {
        return Vec::new();
    }
    let known: BTreeSet<String> = folder
        .documents
        .iter()
        .flat_map(|read| crate::document_judgement::cited_sources(&read.document))
        .chain(folder.logged_sources.iter().map(String::as_str))
        .map(|path| composed_path(path).into_owned())
        .collect();
    folder
        .source_files
        .iter()
        .filter(|path| !known.contains(composed_path(path).as_ref()))
        .cloned()
        .collect()
}

/// The overview of a judged folder on `today`.
pub fn overview(folder: &FolderRead, today: &Day) -> Overview {
    let signals = folder_signals(folder, today);
    let title_of = |slug: &str| folder.title_of(slug).to_string();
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
                has_reading: read.document.has_reading(),
            })
        })
        .collect();
    let sources_unread = sources_unread(folder);
    let mut problems = folder.unreadable.clone();
    problems.extend(folder.log_unreadable.clone());
    problems.extend(
        folder
            .documents
            .iter()
            .flat_map(|read| read.judgement.problems.iter().cloned()),
    );
    let mut overview = Overview {
        documents,
        accounts_differ: signals.accounts_differ,
        paper_out_of_date: signals.paper_out_of_date,
        secondhand: signals.secondhand,
        not_known: signals.not_known,
        past_due: signals.past_due,
        work_bands: Vec::new(),
        unattached: Vec::new(),
        sources_unread,
        problems,
        documents_read: folder.documents.len(),
        documents_unreadable: folder.unreadable.len(),
    };
    let ByWork { bands, unattached } = by_work(&overview);
    overview.work_bands = bands;
    overview.unattached = unattached;
    overview
}

/// One relation while its claims are gathered: the row in the shape table, and for each answer
/// the newest claim's day and why that claim no longer stands.
struct GatheredRelation {
    row: usize,
    relation: OverviewRelation,
    newest: Vec<(String, Option<Retired>)>,
}

/// A document's relations in the shape table's order and then its facts in the order first
/// written, each answer once, standing answers first.
/// Quadratic in the claims of one document, which are a few dozen.
pub(crate) fn relations(
    claims: &[Claim],
    status: &[Option<Retired>],
    title_of: &impl Fn(&str) -> String,
) -> Vec<OverviewRelation> {
    let mut gathered: Vec<GatheredRelation> = Vec::new();
    for (claim, why) in claims.iter().zip(status) {
        let at = if let Some(at) = gathered
            .iter()
            .position(|relation| relation.row == claim.relation)
        {
            at
        } else {
            gathered.push(GatheredRelation {
                row: claim.relation,
                relation: OverviewRelation {
                    says: claim.says.clone(),
                    one: claim.one_at_a_time(),
                    answers: Vec::new(),
                },
                newest: Vec::new(),
            });
            gathered.len() - 1
        };
        let Some(GatheredRelation {
            relation, newest, ..
        }) = gathered.get_mut(at)
        else {
            continue;
        };
        let answer_at = if let Some(answer_at) = relation
            .answers
            .iter()
            .position(|answer| answer_key(answer) == claim.answer)
        {
            answer_at
        } else {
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
                claim_ids: Vec::new(),
                ruling: None,
            });
            newest.push((String::new(), None));
            relation.answers.len() - 1
        };
        if let (Some(answer), Some((when, reason))) = (
            relation.answers.get_mut(answer_at),
            newest.get_mut(answer_at),
        ) {
            answer.standing |= why.is_none();
            if claim.when >= *when {
                when.clone_from(&claim.when);
                *reason = *why;
            }
            answer.claims.push(OverviewClaim::from(claim));
            answer.ruling = AnswerRuling::with(answer.ruling.take(), claim);
            if claim.ruled_out.is_none() {
                answer.claim_ids.push(claim.id.clone());
            }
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
                    if answer.retired != Some(Retired::RuledOut) {
                        answer.ruling = None;
                    }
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

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::day;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";
    const LEAD: &str = "organization/roles/lead";
    const WORK: &str = "organization/work/claims";
    const DECISION: &str = "organization/decisions/refunds";

    /// A fact's lines: said by `by` when given, written otherwise.
    fn fact(name: &str, value: &str, by: Option<&str>, when: &str) -> String {
        let basis = match by {
            Some(by) => format!("basis: said\n    by: {by}"),
            None => "basis: written".to_string(),
        };
        format!(
            "  - says: fact\n    name: {name}\n    value: \"{value}\"\n    {basis}\n    when: {when}\n    source: sources/notes.md\n    quote: \"{value} a month\"\n"
        )
    }

    fn link(says: &str, to: &str) -> String {
        format!(
            "  - says: {says}\n    to: {to}\n    basis: written\n    when: 2025-06-01\n    source: sources/notes.md\n    quote: \"{says} {to}\"\n"
        )
    }

    fn document(kind: &str, claims: &[String]) -> String {
        format!(
            "---\ntype: {kind}\ntitle: T\nsummary: S.\nclaims:\n{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
            claims.concat()
        )
    }

    /// The overview of the lead's seat, held by Dana, and `more` documents.
    fn overview_of(more: Vec<(&str, String)>) -> Overview {
        let held_by = "  - says: held_by\n    value: Dana\n    basis: written\n    when: 2025-06-01\n    source: sources/notes.md\n    quote: \"Dana leads\"\n";
        let mut documents = vec![(LEAD, document("role", &[held_by.to_string()]))];
        documents.extend(more);
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug.to_string(),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        let folder = judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        assert_eq!(
            folder
                .documents
                .iter()
                .flat_map(|read| &read.judgement.problems)
                .count(),
            0
        );
        overview(&folder, &day(TODAY))
    }

    fn differing(overview: &Overview) -> Vec<(&str, &str, &[String])> {
        overview
            .accounts_differ
            .iter()
            .map(|row| (row.slug.as_str(), row.says.as_str(), row.between.as_slice()))
            .collect()
    }

    #[test]
    fn two_standing_values_of_one_fact_differ_and_not_across_documents_or_names() {
        let one_fact = overview_of(vec![(
            WORK,
            document(
                "work",
                &[
                    fact("monthly claims", "over 3,000", None, "2026-11-01"),
                    fact("Monthly  CLAIMS", "around 3,500", Some(LEAD), "2026-11-10"),
                ],
            ),
        )]);
        assert_eq!(
            differing(&one_fact),
            [(
                WORK,
                "fact:monthly claims",
                &["written-said".to_string()][..]
            )]
        );
        let two_documents = overview_of(vec![
            (
                WORK,
                document(
                    "work",
                    &[fact("monthly claims", "over 3,000", None, "2026-11-01")],
                ),
            ),
            (
                "organization/work/payments",
                document(
                    "work",
                    &[fact(
                        "monthly claims",
                        "around 3,500",
                        Some(LEAD),
                        "2026-11-10",
                    )],
                ),
            ),
        ]);
        assert!(two_documents.accounts_differ.is_empty());
        let two_names = overview_of(vec![(
            WORK,
            document(
                "work",
                &[
                    fact("monthly claims", "over 3,000", None, "2026-11-01"),
                    fact(
                        "monthly claims paid",
                        "around 3,500",
                        Some(LEAD),
                        "2026-11-10",
                    ),
                ],
            ),
        )]);
        assert!(two_names.accounts_differ.is_empty());
    }

    #[test]
    fn a_fact_has_one_value_at_a_time_as_a_threshold_has() {
        let corrected = overview_of(vec![(
            WORK,
            document(
                "work",
                &[
                    fact("monthly claims", "about 3,000", Some(LEAD), "2026-11-01"),
                    fact("monthly claims", "around 3,500", Some(LEAD), "2026-11-10"),
                ],
            ),
        )]);
        assert!(corrected.accounts_differ.is_empty());
        let answers = &corrected.documents[1].relations[0].answers;
        assert_eq!(
            answers
                .iter()
                .map(|answer| (answer.answer.as_str(), answer.retired))
                .collect::<Vec<_>>(),
            [
                ("around 3,500", None),
                ("about 3,000", Some(Retired::OlderWord))
            ]
        );
        let replaced = overview_of(vec![(
            WORK,
            document(
                "work",
                &[
                    fact("monthly claims", "over 3,000", None, "2025-06-01"),
                    format!(
                        "{}    since: 2026-11-01\n",
                        fact("monthly claims", "around 3,500", None, "2026-11-10")
                    ),
                ],
            ),
        )]);
        assert!(replaced.accounts_differ.is_empty());
        assert_eq!(replaced.paper_out_of_date[0].says, "fact:monthly claims");
        assert_eq!(replaced.paper_out_of_date[0].paper, "over 3,000");
    }

    #[test]
    fn a_document_lists_its_facts_after_its_relations_in_the_order_first_written() {
        let found = overview_of(vec![(
            DECISION,
            document(
                "decision",
                &[
                    fact("refunds a month", "40", None, "2026-11-01"),
                    link("decided_by", LEAD),
                    fact("threshold", "500", None, "2026-11-01"),
                    fact("Refunds a month", "40", None, "2026-11-02"),
                ],
            ),
        )]);
        let relations: Vec<(&str, usize)> = found.documents[0]
            .relations
            .iter()
            .map(|relation| (relation.says.as_str(), relation.answers[0].claims.len()))
            .collect();
        assert_eq!(
            relations,
            [
                ("decided_by", 1),
                ("fact:refunds a month", 2),
                ("fact:threshold", 1)
            ]
        );
        assert!(found.documents[0].relations[1].one);
    }

    #[test]
    fn facts_never_answer_an_expected_relation_and_are_never_expected() {
        let missing = |claims: &[String]| -> Vec<String> {
            overview_of(vec![(DECISION, document("decision", claims))])
                .not_known
                .into_iter()
                .filter(|row| row.slug == DECISION)
                .map(|row| row.missing)
                .collect()
        };
        assert_eq!(
            missing(&[fact("decided_by", "the lead", None, "2026-11-01")]),
            ["decided_by"]
        );
        assert_eq!(missing(&[link("decided_by", LEAD)]), Vec::<String>::new());
        assert_eq!(
            missing(&[
                link("decided_by", LEAD),
                fact("refunds a month", "40", None, "2026-11-01")
            ]),
            Vec::<String>::new()
        );
    }

    /// A `due` read from a file that is not a calendar day written `YYYY-MM-DD` is the claim's
    /// problem (an empty one has no value at all), and the claim is left out: as text each of these sorts before today, yet the
    /// commitment is never past due on it. Written right, the same day is past due.
    #[test]
    fn a_due_day_not_written_yyyy_mm_dd_is_a_problem_and_never_past_due() {
        const COMMITMENT: &str = "organization/commitments/refunds";
        let commitment = |due: &str| {
            let claim = |says: &str, value: &str| {
                format!(
                    "  - says: {says}\n    value: \"{value}\"\n    basis: written\n    when: 2025-06-01\n    source: sources/notes.md\n    quote: \"as the notes say\"\n"
                )
            };
            document(
                "commitment",
                &[claim("state", "promised"), claim("due", due)],
            )
        };
        let read = |text: String| {
            judge_folder(
                vec![(
                    COMMITMENT.to_string(),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )],
                |cited| {
                    cited
                        .into_iter()
                        .map(|path| (path, SourceText::NotReadableHere))
                        .collect()
                },
                Vec::new(),
                BTreeSet::new(),
            )
        };
        let right = read(commitment("2026-01-05"));
        let past_due = |folder: &FolderRead| -> Vec<String> {
            overview(folder, &day(TODAY))
                .past_due
                .into_iter()
                .map(|row| row.slug)
                .collect()
        };
        assert_eq!(past_due(&right), [COMMITMENT]);
        for (wrong, code) in [
            ("2026-1-5", "bad-date-value"),
            ("2025/01/05", "bad-date-value"),
            ("2026-01-05Z", "bad-date-value"),
            ("12025-01-05", "bad-date-value"),
            ("2026-01-0\u{665}", "bad-date-value"),
            ("", "claim-value"),
        ] {
            assert!(wrong < TODAY, "{wrong:?} sorts before today as text");
            let folder = read(commitment(wrong));
            let codes: Vec<&str> = folder.documents[0]
                .judgement
                .problems
                .iter()
                .map(|problem| problem.code.as_str())
                .collect();
            assert_eq!(codes, [code], "{wrong:?}");
            assert_eq!(past_due(&folder), Vec::<String>::new(), "{wrong:?}");
        }
    }

    /// macOS lists a Korean file name decomposed (NFD) while a claim's `source:` and a typed log
    /// line are composed (NFC): a file cited, or named by the log, in the other form is not
    /// offered as new.
    #[test]
    fn a_source_cited_or_logged_in_another_unicode_form_is_not_offered_as_new() {
        let decomposed = |text: &str| {
            icu_normalizer::DecomposingNormalizerBorrowed::new_nfd()
                .normalize(text)
                .into_owned()
        };
        let cited = "sources/회의록.md";
        let logged = "sources/메모.md";
        assert_ne!(decomposed(cited), cited);
        let held_by = format!(
            "  - says: held_by\n    value: Dana\n    basis: written\n    when: 2025-06-01\n    source: {cited}\n    quote: \"Dana leads\"\n"
        );
        let folder = judge_folder(
            vec![(
                LEAD.to_string(),
                OrganizationDocument::read(document("role", &[held_by]))
                    .map_err(|reason| reason.to_string()),
            )],
            |paths| {
                paths
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            vec![
                decomposed(cited),
                decomposed(logged),
                "sources/plain.md".to_string(),
            ],
            BTreeSet::from([logged.to_string()]),
        );
        assert_eq!(sources_unread(&folder), ["sources/plain.md"]);
    }
}
