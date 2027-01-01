//! What Atlas says about each line of a deliverable (`docs/specs/2026-12-04-organization-
//! deliverables.md`): the mark of what it rests on, a number found in no answer it cites, and a
//! speaker's words in a document for the customer. A place's standing answers, the claims behind
//! them, whether accounts differ there and whether a ruling settled it are the overview's own
//! signals, read through [`Reading`]; the own-words rule is the report's.

use std::collections::{BTreeSet, HashSet};

use serde::Serialize;

use crate::deliverable_file::{
    Citation, DeliverableFile, DeliverableKind, DeliverableProblem, ReadLine, numbers_in,
    read_deliverable,
};
use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::folder_reading::Reading;
use crate::organization_report::{bare_words, repeats_a_bare_quote};
use crate::shape::{Basis, Day, DocumentType, HELD_BY, fact_name, fact_name_key, relation};
use crate::source_text::squash;

/// What a line rests on, weakest first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mark {
    /// A line that states and cites nothing.
    Unsupported,
    /// A cited document or fact that does not exist, or a place whose every answer was withdrawn
    /// and that its type does not expect.
    Gone,
    /// A place the document's type has and nobody answers: the overview's not known yet, and a
    /// relation nobody has filled.
    Unknown,
    /// A cited place where accounts differ and nobody has ruled.
    Unsettled,
    /// Only said claims stand behind the answer.
    Said,
    /// A seen claim and no written claim stands behind it.
    Seen,
    /// A written claim that still stands is behind it.
    Paper,
}

/// How many lines carry each mark.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct MarkCounts {
    pub unsupported: usize,
    pub gone: usize,
    pub unknown: usize,
    pub unsettled: usize,
    pub said: usize,
    pub seen: usize,
    pub paper: usize,
}

impl MarkCounts {
    fn add(&mut self, mark: Mark) {
        let count = match mark {
            Mark::Unsupported => &mut self.unsupported,
            Mark::Gone => &mut self.gone,
            Mark::Unknown => &mut self.unknown,
            Mark::Unsettled => &mut self.unsettled,
            Mark::Said => &mut self.said,
            Mark::Seen => &mut self.seen,
            Mark::Paper => &mut self.paper,
        };
        *count += 1;
    }
}

/// One standing answer of a cited place: how many standing claims of each basis are behind it
/// and the latest day among them. Never a quote, a speaker or a file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CitedAnswer {
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub written: usize,
    pub said: usize,
    pub seen: usize,
    pub latest: String,
}

/// A place one line cites, and what stands there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Cite {
    /// The citation as written, `<slug>#<says>`.
    pub place: String,
    pub slug: String,
    /// The document's title, its slug when there is no such document.
    pub title: String,
    #[serde(rename = "type")]
    pub kind: Option<DocumentType>,
    /// The relation's word, or for a fact `fact:` and the name the folder shows.
    pub says: String,
    pub state: Mark,
    pub answers: Vec<CitedAnswer>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliverableLine {
    /// The line without its citations.
    pub text: String,
    /// The weakest of its citations' marks; `unsupported` for a line that states and cites
    /// nothing, `None` for a line that proposes and cites nothing.
    pub mark: Option<Mark>,
    pub cites: Vec<Cite>,
    /// The numbers, as written, that no cited place holds: not in a standing answer, a quote
    /// behind one, the document's title or the fact's name.
    pub numbers_not_found: Vec<String>,
    /// In a document for the customer: the line holds a spoken or seen quote of the folder, or
    /// the name of whoever holds a seat that spoke at a place it cites.
    pub carries_speaker_words: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliverableSection {
    pub heading: String,
    pub states: bool,
    pub lines: Vec<DeliverableLine>,
    /// In a document for the customer: the heading holds a speaker's words, as a line would.
    pub carries_speaker_words: bool,
}

/// One deliverable, judged line by line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Deliverable {
    pub path: String,
    /// `None` when the file names no kind of the three. Written `type:`, as an organization
    /// document's is: `kind:` marks a code concept everywhere else in a vault.
    #[serde(rename = "type")]
    pub kind: Option<DeliverableKind>,
    pub title: Option<String>,
    /// In a document for the customer: the title holds a speaker's words, as a line would.
    pub title_carries_speaker_words: bool,
    /// `None` when the file gives no date.
    pub written: Option<String>,
    pub for_customer: bool,
    /// Empty when the file breaks the shape; never holds `## Mine`.
    pub sections: Vec<DeliverableSection>,
    pub counts: MarkCounts,
    /// How many lines, headings and titles carry a flag.
    pub flagged: usize,
    /// Whether the file ends in the engineer's own `## Mine`.
    pub mine: bool,
    pub problem: Option<DeliverableProblem>,
    /// The file's text, only when it breaks the shape.
    pub text: Option<String>,
}

/// A deliverable as the list shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ListedDeliverable {
    pub path: String,
    #[serde(rename = "type")]
    pub kind: Option<DeliverableKind>,
    pub title: Option<String>,
    pub written: Option<String>,
    pub counts: MarkCounts,
    pub flagged: usize,
    /// The problem's code when the file breaks the shape.
    pub problem: Option<&'static str>,
}

/// One read of the folder's deliverables: the list, and every one of them judged line by line
/// from the same read, so a row and the document it opens never disagree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Deliverables {
    /// Newest `written` first, then by path; a file with no date last.
    pub items: Vec<ListedDeliverable>,
    /// Each listed deliverable judged whole, in the order of `items`.
    pub documents: Vec<Deliverable>,
}

/// What a cited place gives the line's flags.
struct JudgedCite<'a> {
    cite: Cite,
    /// Every number, as compared, of its standing answers, the quotes behind them, the
    /// document's title and the fact's name.
    numbers: HashSet<String>,
    /// The names of whoever holds a seat that said or saw something at the place, standing or not.
    speaker_holders: Vec<&'a str>,
}

/// The folder as every deliverable is judged against it, computed once.
struct DeliverableReading<'a> {
    reading: Reading<'a>,
    /// The places where accounts differ, as (slug, says).
    differ: HashSet<(&'a str, &'a str)>,
    /// The places not known yet, as (slug, says).
    not_known: HashSet<(String, String)>,
    /// Every said and seen quote of the folder, set aside or not, reduced for the own-words rule.
    spoken_quotes: Vec<String>,
}

impl<'a> DeliverableReading<'a> {
    fn new(folder: &'a FolderRead, today: &Day) -> Self {
        let reading = Reading::new(folder, today);
        let differ = reading
            .signals
            .accounts_differ
            .iter()
            .filter_map(|row| {
                let read = folder.document(&row.slug)?;
                let claim = read
                    .judgement
                    .claims
                    .iter()
                    .find(|claim| claim.says == row.says)?;
                Some((read.slug.as_str(), claim.says.as_str()))
            })
            .collect();
        let not_known = reading
            .signals
            .not_known
            .iter()
            .map(|row| (row.slug.clone(), row.missing.clone()))
            .collect();
        let spoken_quotes: BTreeSet<String> = folder
            .documents
            .iter()
            .flat_map(|read| read.document.claims())
            .filter(|claim| claim.text("basis") != Some(Basis::Written.name()))
            .filter_map(|claim| claim.text("quote"))
            .map(bare_words)
            .filter(|quote| !quote.is_empty())
            .collect();
        Self {
            reading,
            differ,
            not_known,
            spoken_quotes: spoken_quotes.into_iter().collect(),
        }
    }

    fn folder(&self) -> &'a FolderRead {
        self.reading.folder
    }

    /// The claims of document `at` that answer the cited `says`: a relation's word as written, a
    /// fact's name by its sameness key.
    fn claims_cited(&self, at: usize, says: &str) -> Vec<&'a Claim> {
        let claims: &'a [Claim] = self
            .folder()
            .documents
            .get(at)
            .map_or_default(|read| read.judgement.claims.as_slice());
        let fact_key = fact_name(says).map(fact_name_key);
        claims
            .iter()
            .filter(|claim| match (&fact_key, fact_name(&claim.says)) {
                (Some(key), Some(name)) => fact_name_key(name) == *key,
                (None, None) => claim.says == says,
                _ => false,
            })
            .collect()
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    fn cite(&self, citation: &Citation) -> JudgedCite<'a> {
        let folder = self.folder();
        let at = self.reading.position(&citation.slug).filter(|at| {
            folder
                .documents
                .get(*at)
                .is_some_and(|read| read.judgement.kind.is_some())
        });
        let claims = at.map_or_default(|at| self.claims_cited(at, &citation.says));
        let says = claims
            .first()
            .map_or(citation.says.as_str(), |claim| claim.says.as_str());
        let (standing, answers) = match at {
            Some(at) => (
                self.reading.standing(at, says),
                self.reading.standing_answers(at, says),
            ),
            None => (Vec::new(), Vec::new()),
        };
        let mut numbers: HashSet<String> = HashSet::new();
        // A place with no standing answer lends a line only its document's title.
        let place_names = [
            at.map(|_| folder.title_of(&citation.slug)),
            claims
                .first()
                .filter(|_| !answers.is_empty())
                .and_then(|claim| fact_name(&claim.says)),
        ];
        for text in place_names.into_iter().flatten() {
            numbers.extend(numbers_in(text).into_iter().map(|(_, compared)| compared));
        }
        let mut cited_answers = Vec::with_capacity(answers.len());
        for answer in &answers {
            let behind: Vec<&Claim> = standing
                .iter()
                .copied()
                .filter(|claim| claim.answer == *answer)
                .collect();
            let is_link = behind.first().is_some_and(|claim| claim.is_link);
            let shown = if is_link {
                folder.title_of(answer).to_string()
            } else {
                answer.to_string()
            };
            let count = |basis: Basis| behind.iter().filter(|claim| claim.basis == basis).count();
            for text in [shown.as_str(), answer]
                .into_iter()
                .chain(behind.iter().map(|claim| claim.quote.as_str()))
            {
                numbers.extend(numbers_in(text).into_iter().map(|(_, compared)| compared));
            }
            cited_answers.push(CitedAnswer {
                to: is_link.then(|| answer.to_string()),
                written: count(Basis::Written),
                said: count(Basis::Said),
                seen: count(Basis::Seen),
                latest: behind
                    .iter()
                    .map(|claim| claim.when.as_str())
                    .max()
                    .unwrap_or_default()
                    .to_string(),
                answer: shown,
            });
        }
        let kind = at
            .and_then(|at| folder.documents.get(at))
            .and_then(|read| read.judgement.kind);
        let is_not_known = || {
            let was_never_answered =
                claims.is_empty() && kind.is_some_and(|kind| relation(kind, says).is_some());
            was_never_answered
                || self
                    .not_known
                    .contains(&(citation.slug.clone(), says.to_string()))
        };
        let state = if answers.is_empty() && at.is_some() && is_not_known() {
            Mark::Unknown
        } else if answers.is_empty() {
            Mark::Gone
        } else if self.differ.contains(&(citation.slug.as_str(), says)) {
            Mark::Unsettled
        } else {
            // Each standing answer reads as its strongest basis, and the place as the weakest
            // answer: on a relation that holds several answers at once, a line may state the one
            // that rests only on someone's word.
            answers
                .iter()
                .map(|answer| {
                    standing
                        .iter()
                        .filter(|claim| claim.answer == *answer)
                        .map(|claim| match claim.basis {
                            Basis::Written => Mark::Paper,
                            Basis::Seen => Mark::Seen,
                            Basis::Said => Mark::Said,
                        })
                        .max()
                        .unwrap_or(Mark::Said)
                })
                .min()
                .unwrap_or(Mark::Said)
        };
        let mut speaker_holders: Vec<&'a str> = Vec::new();
        for claim in &claims {
            let Some(by) = claim
                .by
                .as_deref()
                .filter(|_| claim.basis != Basis::Written)
            else {
                continue;
            };
            for holder in self.holders(by) {
                if !speaker_holders.contains(&holder) {
                    speaker_holders.push(holder);
                }
            }
        }
        JudgedCite {
            cite: Cite {
                place: format!("{}#{}", citation.slug, citation.says),
                slug: citation.slug.clone(),
                title: folder.title_of(&citation.slug).to_string(),
                kind,
                says: says.to_string(),
                state,
                answers: cited_answers,
            },
            numbers,
            speaker_holders,
        }
    }

    /// Every `held_by` answer the seat `role` has ever had, standing or not: a former holder's
    /// name is a speaker's name all the same.
    fn holders(&self, role: &str) -> Vec<&'a str> {
        let mut holders: Vec<&'a str> = Vec::new();
        let claims = self
            .reading
            .position(role)
            .map_or_default(|at| self.claims_cited(at, HELD_BY));
        for claim in claims {
            if !holders.contains(&claim.answer.as_str()) {
                holders.push(claim.answer.as_str());
            }
        }
        holders
    }

    /// Whether `text`, in a document for the customer, repeats a spoken or seen quote of the
    /// folder or names one of `holders`.
    fn carries_speaker_words(&self, kind: DeliverableKind, text: &str, holders: &[&str]) -> bool {
        kind.for_customer()
            && (repeats_a_bare_quote(text, &self.spoken_quotes)
                || holders.iter().any(|holder| names(text, holder)))
    }

    /// The line judged, and the speakers' seat holders of the places it cites.
    fn line(
        &self,
        kind: DeliverableKind,
        states: bool,
        line: &ReadLine,
    ) -> (DeliverableLine, Vec<&'a str>) {
        let judged: Vec<JudgedCite<'a>> = line
            .citations
            .iter()
            .map(|citation| self.cite(citation))
            .collect();
        let mark = judged
            .iter()
            .map(|cite| cite.cite.state)
            .min()
            .or_else(|| states.then_some(Mark::Unsupported));
        let mut numbers_not_found: Vec<String> = Vec::new();
        if states || !judged.is_empty() {
            for (written, compared) in numbers_in(&line.own_text) {
                let found = judged.iter().any(|cite| cite.numbers.contains(&compared));
                if !found && !numbers_not_found.contains(&written) {
                    numbers_not_found.push(written);
                }
            }
        }
        let mut holders: Vec<&'a str> = Vec::new();
        for holder in judged.iter().flat_map(|cite| cite.speaker_holders.iter()) {
            if !holders.contains(holder) {
                holders.push(holder);
            }
        }
        let carries_speaker_words = self.carries_speaker_words(kind, &line.text, &holders);
        let judged_line = DeliverableLine {
            text: line.text.clone(),
            mark,
            cites: judged.into_iter().map(|cite| cite.cite).collect(),
            numbers_not_found,
            carries_speaker_words,
        };
        (judged_line, holders)
    }

    fn deliverable(&self, file: &DeliverableFile) -> Deliverable {
        let folder = self.folder();
        let title_of = |slug: &str| {
            folder
                .document(slug)
                .map(|_| folder.title_of(slug).to_string())
        };
        let read = read_deliverable(file, &title_of);
        let mut judged = Deliverable {
            path: file.path.clone(),
            kind: read.kind,
            title: read.title,
            title_carries_speaker_words: false,
            written: read.written,
            for_customer: read.kind.is_some_and(DeliverableKind::for_customer),
            sections: Vec::new(),
            counts: MarkCounts::default(),
            flagged: 0,
            mine: read.mine == Some(true),
            problem: None,
            text: None,
        };
        match (read.sections, read.kind) {
            (Err(problem), _) => {
                judged.problem = Some(problem);
                judged.text = Some(file.text.clone());
            }
            (Ok(_), None) => {}
            (Ok(sections), Some(kind)) => {
                // A heading or the title cites nothing: it is held against the speakers of every
                // place the document cites.
                let mut holders: Vec<&'a str> = Vec::new();
                for section in sections {
                    let mut lines: Vec<DeliverableLine> = Vec::with_capacity(section.lines.len());
                    for line in &section.lines {
                        let (line, speakers) = self.line(kind, section.states, line);
                        for holder in speakers {
                            if !holders.contains(&holder) {
                                holders.push(holder);
                            }
                        }
                        if let Some(mark) = line.mark {
                            judged.counts.add(mark);
                        }
                        if !line.numbers_not_found.is_empty() || line.carries_speaker_words {
                            judged.flagged += 1;
                        }
                        lines.push(line);
                    }
                    judged.sections.push(DeliverableSection {
                        heading: section.heading,
                        states: section.states,
                        lines,
                        carries_speaker_words: false,
                    });
                }
                for section in &mut judged.sections {
                    section.carries_speaker_words =
                        self.carries_speaker_words(kind, &section.heading, &holders);
                    judged.flagged += usize::from(section.carries_speaker_words);
                }
                judged.title_carries_speaker_words = judged
                    .title
                    .as_deref()
                    .is_some_and(|title| self.carries_speaker_words(kind, title, &holders));
                judged.flagged += usize::from(judged.title_carries_speaker_words);
            }
        }
        judged
    }
}

/// Whether `text` names `name` as a word: not inside a longer word before it, and not followed by
/// a Latin letter or digit (a particle written onto a Korean name still counts). Letter case,
/// spacing and Unicode form do not count as a difference.
fn names(text: &str, name: &str) -> bool {
    let name = squash(name).to_lowercase();
    if name.is_empty() {
        return false;
    }
    let text = squash(text).to_lowercase();
    text.match_indices(&name).any(|(at, _)| {
        let before = text.get(..at).and_then(|before| before.chars().next_back());
        let after = text
            .get(at + name.len()..)
            .and_then(|after| after.chars().next());
        before.is_none_or(|character| !character.is_alphanumeric())
            && after.is_none_or(|character| !character.is_ascii_alphanumeric())
    })
}

/// Every deliverable of the folder on `today`, newest first, each judged whole.
pub fn deliverables(folder: &FolderRead, today: &Day) -> Deliverables {
    let reading = DeliverableReading::new(folder, today);
    let mut documents: Vec<Deliverable> = folder
        .deliverable_files
        .iter()
        .map(|file| reading.deliverable(file))
        .collect();
    documents.sort_by(|left, right| {
        right
            .written
            .cmp(&left.written)
            .then_with(|| left.path.cmp(&right.path))
    });
    let items = documents
        .iter()
        .map(|judged| ListedDeliverable {
            path: judged.path.clone(),
            kind: judged.kind,
            title: judged.title.clone(),
            written: judged.written.clone(),
            counts: judged.counts,
            flagged: judged.flagged,
            problem: judged.problem.as_ref().map(|problem| problem.code),
        })
        .collect();
    Deliverables { items, documents }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::{day, type_of_document_slug};
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";

    /// The deliverable at `path` as the folder's one read judges it.
    fn deliverable(folder: &FolderRead, path: &str, today: &Day) -> Option<Deliverable> {
        deliverables(folder, today)
            .documents
            .into_iter()
            .find(|found| found.path == path)
    }
    const LEAD: &str = "organization/roles/lead";
    const CLERK: &str = "organization/roles/clerk";
    const WORK: &str = "organization/work/claims";
    const REVIEW: &str = "organization/work/q4-review";
    const PROMISE: &str = "organization/commitments/sample";
    const SHARED: &str = "organization/work/intake";
    const BOTH_WRITTEN: &str = "organization/work/payout";
    const ONE_WRITTEN: &str = "organization/work/closing";
    const BACKLOG_QUOTE: &str = "We have a backlog of sixty claims right now";

    /// A claim's lines: a fact when `says` starts with `fact:`, a link when the answer is a slug;
    /// said by `by` when given.
    fn claim(says: &str, answer: &str, basis: &str, by: Option<&str>, quote: &str) -> String {
        let says = match fact_name(says) {
            Some(name) => format!("fact\n    name: \"{name}\""),
            None => says.to_string(),
        };
        let key = if answer.starts_with("organization/") {
            "to"
        } else {
            "value"
        };
        let by = by.map_or_default(|by| format!("    by: {by}\n"));
        format!(
            "  - says: {says}\n    {key}: \"{answer}\"\n    basis: {basis}\n{by}    when: 2026-11-12\n    source: sources/notes.md\n    quote: \"{quote}\"\n"
        )
    }

    fn written(says: &str, answer: &str) -> String {
        claim(
            says,
            answer,
            "written",
            None,
            &format!("The manual: {answer}."),
        )
    }

    fn ruled_out(claim: &str) -> String {
        format!("{claim}    ruled_out: 2026-11-21\n")
    }

    fn document(slug: &str, title: &str, claims: &[String]) -> (String, String) {
        let kind = type_of_document_slug(slug).unwrap().name();
        (
            slug.to_string(),
            format!(
                "---\ntype: {kind}\ntitle: {title}\nsummary: S.\nclaims:\n{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
                claims.concat()
            ),
        )
    }

    /// The lead's seat, held by Rui; the clerk's, held by Mina; the claims work with its facts;
    /// the Q4 review; a commitment due 2026-11-20.
    fn folder_with(deliverables: &[(&str, String)]) -> FolderRead {
        let documents = vec![
            document(
                LEAD,
                "Lead",
                &[
                    written("held_by", "Rui"),
                    ruled_out(&written("held_by", "Sora")),
                ],
            ),
            document(CLERK, "Clerk", &[written("held_by", "Mina")]),
            document(
                WORK,
                "Claims handling",
                &[
                    written("fact:monthly claims", "around 3,500"),
                    claim("fact:backlog", "60", "said", Some(LEAD), BACKLOG_QUOTE),
                    claim(
                        "fact:rework",
                        "12%",
                        "seen",
                        None,
                        "Twelve in a hundred came back.",
                    ),
                    written("fact:intake", "40"),
                    claim(
                        "fact:intake",
                        "55",
                        "said",
                        Some(CLERK),
                        "Fifty-five a day, I count.",
                    ),
                    ruled_out(&written("fact:queue", "10")),
                    claim(
                        "fact:queue",
                        "20",
                        "said",
                        Some(CLERK),
                        "Twenty in the queue.",
                    ),
                    written("steps", "3 steps"),
                    claim("steps", "3 steps", "seen", None, "Three steps on screen."),
                    ruled_out(&written("takes", "2 days")),
                    written("fact:보류 사유 1위", "허브 회신 대기"),
                    ruled_out(&written("fact:top 3 reasons", "waiting on the hub")),
                ],
            ),
            document(REVIEW, "Q4 review", &[written("fact:owner", "the clerk")]),
            document(
                SHARED,
                "Intake",
                &[
                    written("done_by", LEAD),
                    claim(
                        "done_by",
                        CLERK,
                        "said",
                        Some(CLERK),
                        "I do the intake too.",
                    ),
                ],
            ),
            document(
                BOTH_WRITTEN,
                "Payout",
                &[written("done_by", LEAD), written("done_by", CLERK)],
            ),
            document(ONE_WRITTEN, "Closing", &[written("done_by", LEAD)]),
            document(PROMISE, "Sample", &[written("due", "2026-11-20")]),
        ];
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug,
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        let mut folder = judge_folder(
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
        let problems: Vec<_> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .collect();
        assert!(problems.is_empty(), "{problems:?}");
        folder.deliverable_files = deliverables
            .iter()
            .map(|(path, text)| DeliverableFile::from_bytes(path.to_string(), text.clone().into()))
            .collect();
        folder
    }

    /// A deliverable of `kind` whose first section (it states) holds `stating` and whose fifth
    /// holds `fifth`, which proposes in every kind.
    fn drafted(kind: &str, stating: &[&str], fifth: &[&str]) -> String {
        let lines =
            |lines: &[&str]| -> String { lines.iter().map(|line| format!("- {line}\n")).collect() };
        let after_fifth = if kind == "scope" {
            "## Six\n\n## Seven\n"
        } else {
            ""
        };
        format!(
            "---\ntype: {kind}\ntitle: T\nwritten: 2026-11-25\n---\n\n## One\n\n{}\n## Two\n\n## Three\n\n## Four\n\n## Five\n\n{}\n{after_fifth}",
            lines(stating),
            lines(fifth)
        )
    }

    /// The lines of one weekly holding `stating` and `proposing`, judged.
    fn judged(kind: &str, stating: &[&str], proposing: &[&str]) -> Vec<DeliverableLine> {
        let path = "deliverables/2026-11-25-weekly.md";
        let folder = folder_with(&[(path, drafted(kind, stating, proposing))]);
        let found = deliverable(&folder, path, &day(TODAY)).unwrap();
        assert_eq!(found.problem, None, "{:?}", found.text);
        found
            .sections
            .into_iter()
            .flat_map(|section| section.lines)
            .collect()
    }

    fn marks(stating: &[&str], proposing: &[&str]) -> Vec<Option<Mark>> {
        judged("weekly", stating, proposing)
            .into_iter()
            .map(|line| line.mark)
            .collect()
    }

    fn at(says: &str) -> String {
        format!("x [[{WORK}#{says}]]")
    }

    #[test]
    fn a_line_is_marked_by_what_stands_at_the_place_it_cites() {
        let lines = [
            at("fact:monthly claims"),
            at("steps"),
            at("fact:backlog"),
            at("fact:rework"),
            at("fact:intake"),
            at("fact:queue"),
            at("takes"),
            at("fact:nobody wrote this"),
            "x [[organization/work/missing#steps]]".to_string(),
            at("fact:MONTHLY   Claims"),
            "x".to_string(),
            at("done_by"),
            format!("x [[{PROMISE}#promised_by]]"),
            at("uses"),
            at("owned_by"),
        ];
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        assert_eq!(
            marks(&lines, &["y", "z [[organization/work/missing#steps]]"]),
            [
                Some(Mark::Paper),
                Some(Mark::Paper),
                Some(Mark::Said),
                Some(Mark::Seen),
                Some(Mark::Unsettled),
                Some(Mark::Said),
                Some(Mark::Gone),
                Some(Mark::Gone),
                Some(Mark::Gone),
                Some(Mark::Paper),
                Some(Mark::Unsupported),
                Some(Mark::Unknown),
                Some(Mark::Unknown),
                Some(Mark::Unknown),
                Some(Mark::Gone),
                None,
                Some(Mark::Gone),
            ]
        );
    }

    #[test]
    fn a_place_holding_several_answers_reads_as_its_weakest_answer() {
        let lines = [SHARED, BOTH_WRITTEN, ONE_WRITTEN].map(|slug| format!("x [[{slug}#done_by]]"));
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        assert_eq!(
            marks(&lines, &[]),
            [Some(Mark::Said), Some(Mark::Paper), Some(Mark::Paper)]
        );
    }

    #[test]
    fn a_line_with_several_citations_takes_the_weakest() {
        let weakest = format!(
            "x [[{WORK}#fact:monthly claims]] [[{WORK}#fact:rework]] [[{WORK}#fact:backlog]]"
        );
        let with_a_gone_place = format!("{weakest} [[{WORK}#takes]]");
        let unknown_and_unsettled = format!("x [[{WORK}#fact:intake]] [[{WORK}#done_by]]");
        let unknown_and_gone = format!("{unknown_and_unsettled} [[{WORK}#takes]]");
        assert_eq!(
            marks(
                &[
                    &weakest,
                    &with_a_gone_place,
                    &unknown_and_unsettled,
                    &unknown_and_gone
                ],
                &[]
            ),
            [
                Some(Mark::Said),
                Some(Mark::Gone),
                Some(Mark::Unknown),
                Some(Mark::Gone)
            ]
        );
    }

    #[test]
    fn a_cited_answer_carries_its_counts_and_date_and_never_a_quote_or_speaker() {
        let lines = judged("weekly", &[&at("fact:intake")], &[]);
        let cite = &lines[0].cites[0];
        assert_eq!(cite.says, "fact:intake");
        assert_eq!(cite.title, "Claims handling");
        let counts: Vec<(&str, usize, usize, usize)> = cite
            .answers
            .iter()
            .map(|answer| {
                (
                    answer.answer.as_str(),
                    answer.written,
                    answer.said,
                    answer.seen,
                )
            })
            .collect();
        assert_eq!(counts, [("40", 1, 0, 0), ("55", 0, 1, 0)]);
        let json = serde_json::to_string(&lines).unwrap();
        assert!(
            !json.contains("Fifty-five") && !json.contains(CLERK),
            "{json}"
        );
    }

    fn numbers(stating: &[&str], proposing: &[&str]) -> Vec<Vec<String>> {
        judged("weekly", stating, proposing)
            .into_iter()
            .map(|line| line.numbers_not_found)
            .collect()
    }

    #[test]
    fn a_full_width_number_is_compared_as_the_number_it_is() {
        // The monthly claims stand at "around 3,500".
        let held = format!(
            "About \u{ff13}\u{ff0c}\u{ff15}\u{ff10}\u{ff10} claims a month [[{WORK}#fact:monthly claims]]"
        );
        let not_held = format!(
            "About \u{ff14}\u{ff0c}\u{ff10}\u{ff10}\u{ff10} claims a month [[{WORK}#fact:monthly claims]]"
        );
        assert_eq!(
            numbers(&[&held, &not_held], &[]),
            [Vec::<String>::new(), vec!["4,000".to_string()]]
        );
    }

    #[test]
    fn a_number_in_no_cited_answer_quote_title_or_fact_name_is_named_as_written() {
        let cited = |text: &str, says: &str| format!("{text} [[{WORK}#{says}]]");
        let found = numbers(
            &[
                &cited("About 3,500 claims a month", "fact:monthly claims"),
                &cited("About 3500 claims a month", "fact:monthly claims"),
                &cited(
                    "About 4,000 claims a month, 4,000 or so",
                    "fact:monthly claims",
                ),
                &cited("Rework is at 12%", "fact:rework"),
                &cited("Rework is at 18%", "fact:rework"),
                &cited("보류 사유 1위는 허브 회신 대기입니다", "fact:보류 사유 1위"),
                &cited("보류 사유 2위는 허브 회신 대기입니다", "fact:보류 사유 1위"),
                &format!("The Q4 review has an owner [[{REVIEW}#fact:owner]]"),
                &format!("The Q5 review has an owner [[{REVIEW}#fact:owner]]"),
                &format!("Due on 2026-11-20 [[{PROMISE}#due]]"),
                &format!("Due on 2026-11-21 [[{PROMISE}#due]]"),
                &cited("It costs 10만원", "fact:monthly claims"),
                "About 3,500 claims a month",
                &format!("Nobody does the Q4 review yet [[{REVIEW}#done_by]]"),
                &format!("Nobody does the Q5 review yet [[{REVIEW}#done_by]]"),
                &cited("The top 3 reasons are not known", "fact:top 3 reasons"),
            ],
            &[
                "Review 4,000 claims",
                &cited("Review 4,000 claims", "fact:monthly claims"),
            ],
        );
        let expected: [&[&str]; 18] = [
            &[],
            &[],
            &["4,000"],
            &[],
            &["18"],
            &[],
            &["2"],
            &[],
            &["5"],
            &[],
            &["21"],
            &["10"],
            &["3,500"],
            &[],
            &["5"],
            &["3"],
            &[],
            &["4,000"],
        ];
        assert_eq!(
            found,
            expected.map(|named| named.iter().map(ToString::to_string).collect::<Vec<_>>())
        );
    }

    fn carries(kind: &str, stating: &[&str]) -> Vec<bool> {
        judged(kind, stating, &[])
            .into_iter()
            .map(|line| line.carries_speaker_words)
            .collect()
    }

    #[test]
    fn a_line_for_the_customer_that_holds_a_spoken_quote_or_a_speaking_holders_name_carries_speaker_words()
     {
        let lines = [
            format!("As they said: {BACKLOG_QUOTE}."),
            format!("Rui says the backlog is 60 [[{WORK}#fact:backlog]]"),
            format!("Mina says the backlog is 60 [[{WORK}#fact:backlog]]"),
            format!("Mina counts the intake [[{WORK}#fact:intake]]"),
            format!("Rui counts the claims [[{WORK}#fact:monthly claims]]"),
            format!("Ruins of the backlog [[{WORK}#fact:backlog]]"),
            // Sora held the lead's seat before Rui: a former holder's name is held all the same.
            format!("Sora says the backlog is 60 [[{WORK}#fact:backlog]]"),
        ];
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        assert_eq!(
            carries("weekly", &lines),
            [true, true, false, true, false, false, true]
        );
        assert_eq!(carries("scope", &lines[..2]), [true, true]);
        assert_eq!(carries("field-note", &lines), [false; 7]);
    }

    #[test]
    fn a_heading_or_title_for_the_customer_that_names_a_speaker_carries_speaker_words() {
        let path = "deliverables/2026-11-25-weekly.md";
        let held = |kind: &str, title: &str, heading: &str| {
            let text = drafted(kind, &[&format!("x [[{WORK}#fact:backlog]]")], &[])
                .replace("title: T", &format!("title: {title}"))
                .replace("## Two", &format!("## {heading}"));
            let found = deliverable(&folder_with(&[(path, text)]), path, &day(TODAY)).unwrap();
            let headings: Vec<bool> = found
                .sections
                .iter()
                .map(|section| section.carries_speaker_words)
                .collect();
            (found.title_carries_speaker_words, headings, found.flagged)
        };
        // Rui holds the seat that said the backlog the line cites.
        assert_eq!(
            held("weekly", "Week", "What Rui told us"),
            (false, vec![false, true, false, false, false], 1)
        );
        assert_eq!(
            held("weekly", "Rui's week", "Two"),
            (true, vec![false; 5], 1)
        );
        // Mina's seat spoke nowhere this document cites.
        assert_eq!(
            held("weekly", "Week", "What Mina told us"),
            (false, vec![false; 5], 0)
        );
        assert!(!held("field-note", "Rui's week", "What Rui told us").0);
    }

    #[test]
    fn a_file_that_breaks_the_shape_is_a_problem_with_its_text_and_its_neighbour_is_judged() {
        let good = drafted("weekly", &[&at("fact:monthly claims"), "x"], &[]);
        let unknown_key = good.replace("written:", "author: Dana\nwritten:");
        let unknown_kind = good.replace("type: weekly", "type: monthly");
        let six_sections = format!("{good}\n## Six\n");
        let folder = folder_with(&[
            ("deliverables/a.md", unknown_key.clone()),
            ("deliverables/b.md", unknown_kind),
            ("deliverables/c.md", six_sections),
            (
                "deliverables/d.md",
                good.replace("2026-11-25", "2026-11-24"),
            ),
        ]);
        let list = deliverables(&folder, &day(TODAY));
        let rows: Vec<(&str, Option<&str>, usize, usize)> = list
            .items
            .iter()
            .map(|item| {
                (
                    item.path.as_str(),
                    item.problem,
                    item.counts.paper,
                    item.counts.unsupported,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("deliverables/a.md", Some("unknownKeys"), 0, 0),
                ("deliverables/b.md", Some("badType"), 0, 0),
                ("deliverables/c.md", Some("sectionCount"), 0, 0),
                ("deliverables/d.md", None, 1, 1),
            ]
        );
        let broken = deliverable(&folder, "deliverables/a.md", &day(TODAY)).unwrap();
        assert_eq!(broken.text.as_deref(), Some(unknown_key.as_str()));
        assert!(broken.sections.is_empty());
        let valid = deliverable(&folder, "deliverables/d.md", &day(TODAY)).unwrap();
        assert_eq!(valid.text, None);
        assert_eq!(valid.flagged, 0);
        assert!(deliverable(&folder, "deliverables/none.md", &day(TODAY)).is_none());
    }
}
