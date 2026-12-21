//! The report: what the organization folder found, arranged for the customer's sponsor
//! (`docs/specs/2026-12-04-organization-report.md`). Every standing answer, retirement,
//! disagreement, out-of-date paper, secondhand stance, tray row and past due date is the
//! overview's and the chart's own; this only sorts them into sections.
//!
//! The report never says who said something and never repeats what was said: no type here has a
//! field for a speaker, nor for the quote or the source of a `said` or `seen` claim. Those claims
//! reach the report only as a count and a date. Two fields hold words a writer chose, a literal
//! answer and a fact's name in `says`; the own-words rule withholds either when it repeats a
//! spoken quote of its place, and a fact's name is also withheld when it names a file a spoken or
//! seen claim cites, leaving `says: fact`.
//!
//! A goal's measure reaches the report as its numbers: baseline, latest, target and verdict, the
//! measures' own (`measures.rs`). Its claims are cited as any other: a written one quoted, a spoken
//! or seen one counted and dated; its name is withheld by a fact name's rule, and a caution that
//! names who said the baseline loses the name.

use std::collections::{BTreeSet, HashMap, HashSet};

use icu_normalizer::ComposingNormalizerBorrowed;
use serde::Serialize;

use crate::document_judgement::{Claim, MeasureClaim};
use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, PROMISED_BY, Reading, only_answer};
use crate::measures::{
    MeasureCaution, MeasureValue, MeasureVerdictKind, OrganizationMeasure, TargetBound,
    organization_measures,
};
use crate::organization_chart::{Hold, HoldingType, days_between, held_by_no_one, missing_holder};
use crate::overview::{OverviewAnswer, OverviewRelation, relations};
use crate::shape::{self, Day, DocumentType, FACT, STANCES, fact_name, fact_name_key};
use crate::signals::Retired;

const WANTED_BY: &str = "wanted_by";
/// How many written claims a side shows; the rest are counted.
const WRITTEN_SHOWN: usize = 3;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationReport {
    pub basis: Basis,
    /// Each goal's measures that have a value, goals in the folder's order.
    pub measures: Vec<MeasureLine>,
    /// Where paper and practice differ.
    pub paper_and_practice: Vec<Finding>,
    /// Where there is more than one answer.
    pub more_than_one_answer: Vec<Finding>,
    pub held_by_no_one: Vec<Holding>,
    /// Goals that pull against each other.
    pub goals_pull: Vec<Pull>,
    pub not_known: Vec<Missing>,
    pub past_due: Vec<Late>,
    pub left_out: LeftOut,
}

/// What the report rests on: every claim of the folder that is not ruled out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Basis {
    /// The distinct source files those claims cite.
    pub sources: usize,
    pub claims: usize,
    /// The earliest `when`, `None` when there is no claim.
    pub from: Option<String>,
    /// The latest `when`, `None` when there is no claim.
    pub to: Option<String>,
}

/// A document and one of its relations.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub slug: String,
    pub title: String,
    #[serde(rename = "type")]
    pub kind: DocumentType,
    pub says: String,
    /// Standing first, then by answer. Empty in "more than one answer".
    pub paper: Vec<Side>,
    /// Standing first, then by answer.
    pub practice: Vec<Side>,
}

/// One answer of a finding and the evidence behind it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Side {
    /// The target's title for a link, the literal otherwise; `None` when the literal is the
    /// speaker's own words: it rests only on spoken or seen claims, is long enough to be a
    /// sentence and occurs word for word in one of their quotes.
    pub answer: Option<String>,
    /// The target's slug for a link.
    pub to: Option<String>,
    /// Why the answer no longer stands.
    pub retired: Option<Retired>,
    /// The newest written claims, newest first, ruled out or not.
    pub written: Vec<Written>,
    /// The written claims not shown.
    pub written_more: usize,
    pub said: Option<Heard>,
    pub seen: Option<Heard>,
}

/// A written claim: the customer's own document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Written {
    pub when: String,
    /// `None` when a spoken or seen claim cites the same file: its name could say who spoke.
    pub source: Option<String>,
    pub quote: String,
    pub quote_checked: bool,
}

/// The `said` or `seen` claims of an answer: how many, and the latest day.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Heard {
    pub count: usize,
    pub latest: String,
}

/// A decision, system or work nobody holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    pub slug: String,
    pub title: String,
    #[serde(rename = "type")]
    pub kind: HoldingType,
    pub hold: Hold,
}

/// Two goals that pull against each other, `goal` the one whose title sorts first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pull {
    pub goal: DocumentReference,
    pub against: DocumentReference,
    /// Who wants `goal`, firsthand, on a written claim.
    pub wanted_by: Vec<DocumentReference>,
    /// How many others want `goal` firsthand on spoken or seen claims only: an opinion someone
    /// voiced, so counted and never named.
    pub wanted_by_spoken_only: usize,
    /// Who wants `against`, firsthand, on a written claim.
    pub against_wanted_by: Vec<DocumentReference>,
    /// How many others want `against` firsthand on spoken or seen claims only.
    pub against_wanted_by_spoken_only: usize,
}

/// A relation a document should answer and nobody has.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    pub slug: String,
    pub title: String,
    #[serde(rename = "type")]
    pub kind: DocumentType,
    pub says: String,
}

/// A promise past its date.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Late {
    pub slug: String,
    pub title: String,
    /// The standing `promised_by` when exactly one stands.
    pub promised_by: Option<DocumentReference>,
    pub due: String,
    pub days_late: i64,
}

/// A reading's value, its day and how it is known: never who read it nor its words. The basis
/// keeps two accounts of one value (said in a meeting, written in a tally) from reading as a
/// change between them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportValue {
    pub value: MeasureValue,
    pub when: String,
    pub basis: shape::Basis,
}

/// A measure's standing target: the side it is met on, its value and the day it is judged.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportTarget {
    pub bound: TargetBound,
    pub value: MeasureValue,
    pub judged: Option<String>,
}

/// One goal's measure, as a customer reads it: from the baseline to the latest value, against
/// the target, and the verdict with how far off it is or why it cannot say. Every field is the
/// measures' own answer; the claims behind it are cited as a finding's are.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasureLine {
    pub goal: DocumentReference,
    /// `None` when the name repeats a spoken or seen quote of the measure or names a file a spoken
    /// or seen claim cites.
    pub name: Option<String>,
    pub unit: Option<String>,
    /// The earliest value.
    pub baseline: ReportValue,
    /// The latest value; `None` when the baseline is the only one.
    pub latest: Option<ReportValue>,
    pub target: Option<ReportTarget>,
    pub verdict: MeasureVerdictKind,
    /// The value the verdict speaks of: the judged one for met, not met and cannot say, else the
    /// latest.
    pub verdict_value: ReportValue,
    /// How far that value is outside the target, when it is.
    pub gap: Option<MeasureValue>,
    /// For cannot say, the first caution that keeps it from met; a baseline caution never names
    /// who said it.
    pub reason: Option<MeasureCaution>,
    /// The written claims the line rests on (its values and its target), newest first.
    pub written: Vec<Written>,
    pub written_more: usize,
    pub said: Option<Heard>,
    pub seen: Option<Heard>,
}

/// How much of the folder the report leaves out, by kind.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftOut {
    /// The `said` and `seen` claims the report counts and dates without their words.
    pub spoken: usize,
    /// Stances known only secondhand.
    pub secondhand: usize,
    pub open_questions: usize,
    /// Documents with the person's own reading.
    pub readings: usize,
    /// Measures with no value yet: nothing to report of them.
    pub measures_without_value: usize,
}

/// How long a literal answer is, in characters, before a quote that holds it gives it away.
const OWN_WORDS_MIN_CHARS: usize = 24;

/// The claims of one relation of one document, each with whether it stands.
type RelationClaims<'a> = [(&'a Claim, bool)];

/// A source path as the folder's reader finds the file: a leading `./` dropped, composed (NFC)
/// and lower-cased, so another letter case or Unicode form names the same file.
fn same_file_key(path: &str) -> String {
    let mut path = path.trim();
    while let Some(rest) = path.strip_prefix("./") {
        path = rest;
    }
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(path)
        .to_lowercase()
}

/// The files a `said` or `seen` claim cites, ruled out or set aside or not, by
/// [`same_file_key`]: a written claim citing one of them is shown without its file's name.
fn spoken_sources(folder: &FolderRead) -> HashSet<String> {
    folder
        .documents
        .iter()
        .flat_map(|read| read.document.claims())
        .filter(|claim| claim.text("basis") != Some(shape::Basis::Written.name()))
        .filter_map(|claim| claim.text("source"))
        .map(same_file_key)
        .collect()
}

/// Words as compared for the own-words rule: composed (NFC), lower-cased, and only letters and
/// digits, so spacing and punctuation never count.
pub(crate) fn bare_words(text: &str) -> String {
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(text)
        .to_lowercase()
        .chars()
        .filter(|character| character.is_alphanumeric())
        .collect()
}

/// Whether a literal answer repeats what someone said: it holds the whole of one of the quotes,
/// or it is long enough to be a sentence and lies inside one.
fn repeats_a_quote(answer: &str, quotes: &[&str]) -> bool {
    let bare_quotes: Vec<String> = quotes.iter().map(|quote| bare_words(quote)).collect();
    repeats_a_bare_quote(answer, &bare_quotes)
}

/// [`repeats_a_quote`] for quotes already reduced by [`bare_words`], so a caller that asks of many
/// texts reduces each quote once.
pub(crate) fn repeats_a_bare_quote(text: &str, bare_quotes: &[String]) -> bool {
    let bare_text = bare_words(text);
    let long = text.chars().count() >= OWN_WORDS_MIN_CHARS;
    bare_quotes.iter().any(|quote| {
        !quote.is_empty()
            && (bare_text.contains(quote.as_str()) || (long && quote.contains(&bare_text)))
    })
}

/// What a place's `says` shows in the report: a relation's word, or a fact's name unless the name
/// repeats a spoken or seen quote of the place by the own-words rule or names a file a spoken or
/// seen claim cites (as [`same_file_key`] finds it, with or without its folder or its extension).
/// A withheld name leaves `fact`.
fn shown_says(says: &str, claims: &RelationClaims<'_>, spoken_sources: &HashSet<String>) -> String {
    let Some(name) = fact_name(says) else {
        return says.to_string();
    };
    let spoken_quotes: Vec<&str> = claims
        .iter()
        .filter(|(claim, _)| claim.basis != shape::Basis::Written)
        .map(|(claim, _)| claim.quote.as_str())
        .collect();
    if name_is_withheld(name, &spoken_quotes, spoken_sources) {
        FACT.to_string()
    } else {
        says.to_string()
    }
}

/// Whether a name a writer chose is withheld: it repeats one of `spoken_quotes` by the own-words
/// rule, or names a file a spoken or seen claim cites, with or without its folder or extension.
fn name_is_withheld(name: &str, spoken_quotes: &[&str], spoken_sources: &HashSet<String>) -> bool {
    let name_key = same_file_key(name);
    let names_a_file = spoken_sources.iter().any(|path| {
        let file = path.rsplit('/').next().unwrap_or(path);
        let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
        !stem.is_empty() && name_key.contains(stem)
    });
    names_a_file || repeats_a_quote(name, spoken_quotes)
}

/// The measure claim a reading or target of the measures' answer is: the goal's claim of that
/// word group, day, file and quote.
fn claim_of<'a>(
    claims: &'a [MeasureClaim],
    target: bool,
    when: &str,
    source: &str,
    quote: &str,
) -> Option<&'a MeasureClaim> {
    claims.iter().find(|claim| {
        claim.word.is_target() == target
            && claim.word != shape::MeasureWord::Measure
            && claim.claim.when == when
            && claim.claim.source == source
            && claim.claim.quote == quote
    })
}

/// The line of one measure of `goal` that has a value, citing its baseline, the value its verdict
/// speaks of, its latest value and its target; `None` for a measure with no value.
fn measure_line(
    goal: &DocumentReference,
    claims: &[MeasureClaim],
    measure: &OrganizationMeasure,
    spoken_sources: &HashSet<String>,
) -> Option<MeasureLine> {
    let value_of = |at: usize| {
        measure.readings.get(at).map(|reading| ReportValue {
            value: reading.value,
            when: reading.when.clone(),
            basis: reading.basis,
        })
    };
    let last = measure.readings.len().checked_sub(1)?;
    let verdict_at = measure.verdict.reading.unwrap_or(last);
    let mut cited: Vec<&MeasureClaim> = Vec::new();
    for at in [0, verdict_at, last] {
        let Some(reading) = measure.readings.get(at) else {
            continue;
        };
        if let Some(claim) = claim_of(
            claims,
            false,
            &reading.when,
            &reading.source,
            &reading.quote,
        ) && !cited.iter().any(|held| std::ptr::eq(*held, claim))
        {
            cited.push(claim);
        }
    }
    if let Some(target) = &measure.target
        && let Some(claim) = claim_of(claims, true, &target.when, &target.source, &target.quote)
    {
        cited.push(claim);
    }
    let key = fact_name_key(&measure.name);
    let spoken_quotes: Vec<&str> = claims
        .iter()
        .filter(|claim| {
            fact_name_key(&claim.name) == key && claim.claim.basis != shape::Basis::Written
        })
        .map(|claim| claim.claim.quote.as_str())
        .collect();
    let mut written: Vec<&Claim> = cited
        .iter()
        .map(|claim| &claim.claim)
        .filter(|claim| claim.basis == shape::Basis::Written)
        .collect();
    written.sort_by(|left, right| right.when.cmp(&left.when));
    let heard = |basis: shape::Basis| -> Option<Heard> {
        let days: Vec<&str> = cited
            .iter()
            .filter(|claim| claim.claim.basis == basis)
            .map(|claim| claim.claim.when.as_str())
            .collect();
        let latest = days.iter().max()?;
        Some(Heard {
            count: days.len(),
            latest: latest.to_string(),
        })
    };
    let reason = (measure.verdict.kind == MeasureVerdictKind::CannotSay)
        .then(|| measure.cautions.iter().find(|caution| caution.blocks_met()))
        .flatten()
        .map(|caution| match caution {
            MeasureCaution::BaselineSaid { latest_basis, .. } => MeasureCaution::BaselineSaid {
                role: None,
                latest_basis: *latest_basis,
            },
            other => other.clone(),
        });
    Some(MeasureLine {
        goal: goal.clone(),
        name: (!name_is_withheld(&measure.name, &spoken_quotes, spoken_sources))
            .then(|| measure.name.clone()),
        unit: measure.unit.clone(),
        baseline: value_of(0)?,
        latest: (last > 0).then(|| value_of(last)).flatten(),
        target: measure.target.as_ref().map(|target| ReportTarget {
            bound: target.bound,
            value: target.value,
            judged: target.judged.clone(),
        }),
        verdict: measure.verdict.kind,
        verdict_value: value_of(verdict_at)?,
        gap: measure.verdict.gap,
        reason,
        written_more: written.len().saturating_sub(WRITTEN_SHOWN),
        written: written
            .into_iter()
            .take(WRITTEN_SHOWN)
            .map(|claim| Written {
                when: claim.when.clone(),
                source: (!spoken_sources.contains(&same_file_key(&claim.source)))
                    .then(|| claim.source.clone()),
                quote: claim.quote.clone(),
                quote_checked: claim.quote_checked,
            })
            .collect(),
        said: heard(shape::Basis::Said),
        seen: heard(shape::Basis::Seen),
    })
}

/// Each goal's measures that have a value, and how many have none.
fn measure_lines(
    folder: &FolderRead,
    today: &Day,
    spoken_sources: &HashSet<String>,
) -> (Vec<MeasureLine>, usize) {
    let mut lines = Vec::new();
    let mut without_value = 0;
    for goal in organization_measures(folder, today).goals {
        let claims = folder
            .document(&goal.slug)
            .map_or(&[][..], |read| read.judgement.measure_claims.as_slice());
        let reference = DocumentReference {
            slug: goal.slug.clone(),
            title: goal.title.clone(),
        };
        for measure in &goal.measures {
            match measure_line(&reference, claims, measure, spoken_sources) {
                Some(line) => lines.push(line),
                None => without_value += 1,
            }
        }
    }
    (lines, without_value)
}

fn side(
    answer: &OverviewAnswer,
    claims: &RelationClaims<'_>,
    spoken_sources: &HashSet<String>,
) -> Side {
    let own: Vec<(&Claim, bool)> = claims
        .iter()
        .copied()
        .filter(|(claim, _)| claim.answer == answer_key(answer))
        .collect();
    let is_written = |claim: &Claim| claim.basis == shape::Basis::Written;
    // A standing answer is on paper only by written claims that still stand. A retired one keeps
    // every written claim, ruled out or not: the finding is that the paper says it.
    let mut written: Vec<&Claim> = own
        .iter()
        .filter(|(claim, stands)| is_written(claim) && (*stands || !answer.standing))
        .map(|(claim, _)| *claim)
        .collect();
    written.sort_by(|left, right| right.when.cmp(&left.when));
    let heard = |basis: shape::Basis| -> Option<Heard> {
        let days: Vec<&str> = own
            .iter()
            .filter(|(claim, _)| claim.basis == basis && claim.ruled_out.is_none())
            .map(|(claim, _)| claim.when.as_str())
            .collect();
        let latest = days.iter().max()?;
        Some(Heard {
            count: days.len(),
            latest: latest.to_string(),
        })
    };
    // Only a written claim that still stands makes the words the paper's.
    let spoken_quotes: Vec<&str> = own
        .iter()
        .filter(|(claim, _)| !is_written(claim))
        .map(|(claim, _)| claim.quote.as_str())
        .collect();
    let own_words = answer.to.is_none()
        && !own
            .iter()
            .any(|(claim, stands)| is_written(claim) && *stands)
        && repeats_a_quote(&answer.answer, &spoken_quotes);
    Side {
        answer: (!own_words).then(|| answer.answer.clone()),
        to: answer.to.clone(),
        retired: answer.retired,
        written_more: written.len().saturating_sub(WRITTEN_SHOWN),
        written: written
            .into_iter()
            .take(WRITTEN_SHOWN)
            .map(|claim| Written {
                when: claim.when.clone(),
                source: (!spoken_sources.contains(&same_file_key(&claim.source)))
                    .then(|| claim.source.clone()),
                quote: claim.quote.clone(),
                quote_checked: claim.quote_checked,
            })
            .collect(),
        said: heard(shape::Basis::Said),
        seen: heard(shape::Basis::Seen),
    }
}

/// Standing first, then by answer.
fn sort_sides(sides: &mut [Side]) {
    sides.sort_by(|left, right| {
        (left.retired.is_some(), &left.answer, &left.to).cmp(&(
            right.retired.is_some(),
            &right.answer,
            &right.to,
        ))
    });
}

fn answer_key(answer: &OverviewAnswer) -> &str {
    answer.to.as_deref().unwrap_or(&answer.answer)
}

/// Which section a place goes to, and its two sides.
enum Place {
    PaperAndPractice {
        paper: Vec<Side>,
        practice: Vec<Side>,
    },
    MoreThanOneAnswer(Vec<Side>),
}

/// A relation that is out of date on paper (`paper_out_of_date` names its retired written
/// answers), whose accounts differ, or both. Paper and practice differ where paper is out of date,
/// or where accounts differ and some standing answers rest on a written claim that stands and
/// others on none; any other place whose accounts differ has more than one answer. A place is in
/// one section only.
fn place(
    relation: &OverviewRelation,
    claims: &RelationClaims<'_>,
    spoken_sources: &HashSet<String>,
    paper_out_of_date: &[&str],
    differs: bool,
) -> Place {
    let side = |answer: &OverviewAnswer| side(answer, claims, spoken_sources);
    let standing: Vec<Side> = relation
        .answers
        .iter()
        .filter(|answer| answer.standing)
        .map(side)
        .collect();
    let (on_paper, in_practice): (Vec<Side>, Vec<Side>) = standing
        .iter()
        .cloned()
        .partition(|side| !side.written.is_empty());
    let written_against_spoken = differs && !on_paper.is_empty() && !in_practice.is_empty();
    if paper_out_of_date.is_empty() && !written_against_spoken {
        return Place::MoreThanOneAnswer(standing);
    }
    let mut paper: Vec<Side> = relation
        .answers
        .iter()
        .filter(|answer| !answer.standing && paper_out_of_date.contains(&answer_key(answer)))
        .map(side)
        .collect();
    let practice = if written_against_spoken {
        paper.extend(on_paper);
        in_practice
    } else {
        standing
    };
    Place::PaperAndPractice { paper, practice }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The report of the folder on `today` (`YYYY-MM-DD`). Linear in the folder's claims; the claims
/// of a document are gathered into answers only when one of its relations is a finding.
pub fn organization_report(folder: &FolderRead, today: &Day) -> OrganizationReport {
    let reading = Reading::new(folder, today);
    let signals = &reading.signals;

    let mut paper_out_of_date: HashMap<(&str, &str), Vec<&str>> = HashMap::new();
    for row in &signals.paper_out_of_date {
        paper_out_of_date
            .entry((row.slug.as_str(), row.says.as_str()))
            .or_default()
            .push(row.paper.as_str());
    }
    let differs: HashSet<(&str, &str)> = signals
        .accounts_differ
        .iter()
        .map(|row| (row.slug.as_str(), row.says.as_str()))
        .collect();
    let with_finding: HashSet<&str> = paper_out_of_date
        .keys()
        .chain(&differs)
        .map(|(slug, _)| *slug)
        .collect();

    let spoken_sources = spoken_sources(folder);
    let title_of = |slug: &str| folder.title_of(slug).to_string();
    let mut paper_and_practice = Vec::new();
    let mut more_than_one_answer = Vec::new();
    for (read, status) in folder.documents.iter().zip(&signals.status) {
        let Some(kind) = read.judgement.kind else {
            continue;
        };
        if !with_finding.contains(read.slug.as_str()) {
            continue;
        }
        for relation in relations(&read.judgement.claims, status, &title_of) {
            let key = (read.slug.as_str(), relation.says.as_str());
            let paper = paper_out_of_date.get(&key).map_or(&[][..], Vec::as_slice);
            let differ = differs.contains(&key);
            // What a goal's units and seats want or oppose is an opinion: it appears only under
            // the goals that pull, by that section's rule. The order of steps is Flow's, never
            // the report's.
            if (paper.is_empty() && !differ)
                || STANCES.contains(&relation.says.as_str())
                || shape::is_order_word(kind, &relation.says)
            {
                continue;
            }
            let claims: Vec<(&Claim, bool)> = read
                .judgement
                .claims
                .iter()
                .zip(status)
                .filter(|(claim, _)| claim.says == relation.says)
                .map(|(claim, why)| (claim, why.is_none()))
                .collect();
            let finding = |mut paper: Vec<Side>, mut practice: Vec<Side>| {
                sort_sides(&mut paper);
                sort_sides(&mut practice);
                Finding {
                    slug: read.slug.clone(),
                    title: reading.title_of(&read.slug).to_string(),
                    kind,
                    says: shown_says(&relation.says, &claims, &spoken_sources),
                    paper,
                    practice,
                }
            };
            match place(&relation, &claims, &spoken_sources, paper, differ) {
                Place::PaperAndPractice { paper, practice } => {
                    paper_and_practice.push(finding(paper, practice));
                }
                Place::MoreThanOneAnswer(practice) => {
                    more_than_one_answer.push(finding(Vec::new(), practice));
                }
            }
        }
    }

    let tray = held_by_no_one(&reading);
    let not_known = signals
        .not_known
        .iter()
        .filter_map(|row| {
            let kind = folder.document(&row.slug)?.judgement.kind?;
            (!missing_holder(kind, &row.missing)).then(|| Missing {
                slug: row.slug.clone(),
                title: reading.title_of(&row.slug).to_string(),
                kind,
                says: row.missing.clone(),
            })
        })
        .collect();

    let mut past_due: Vec<Late> = signals
        .past_due
        .iter()
        .map(|row| {
            let promised_by = reading
                .position(&row.slug)
                .and_then(|at| only_answer(&reading.standing(at, PROMISED_BY)));
            Late {
                slug: row.slug.clone(),
                title: reading.title_of(&row.slug).to_string(),
                promised_by: promised_by.map(|seat| reading.reference(seat)),
                due: row.due.clone(),
                days_late: days_between(&row.due, today),
            }
        })
        .collect();
    past_due.sort_by_key(|late| std::cmp::Reverse(late.days_late));

    let (goals_pull, counted_stances) = goals_pull(&reading);
    let heard_in_findings: usize = paper_and_practice
        .iter()
        .chain(&more_than_one_answer)
        .flat_map(|finding| finding.paper.iter().chain(&finding.practice))
        .flat_map(|side| side.said.iter().chain(&side.seen))
        .map(|heard| heard.count)
        .sum();
    // Stances are never findings, so a counted stance's claims are counted here only.
    let heard_in_pulls = counted_stances
        .iter()
        .flat_map(|(goal, target)| {
            folder
                .document(goal)
                .into_iter()
                .flat_map(|read| &read.judgement.claims)
                .filter(move |claim| {
                    claim.says == WANTED_BY
                        && claim.answer == *target
                        && claim.basis != shape::Basis::Written
                        && claim.ruled_out.is_none()
                })
        })
        .count();
    let (measures, measures_without_value) = measure_lines(folder, today, &spoken_sources);
    let heard_in_measures: usize = measures
        .iter()
        .flat_map(|line| line.said.iter().chain(&line.seen))
        .map(|heard| heard.count)
        .sum();
    let spoken = heard_in_findings + heard_in_pulls + heard_in_measures;
    let typed = || {
        folder
            .documents
            .iter()
            .filter(|read| read.judgement.kind.is_some())
    };
    OrganizationReport {
        basis: basis(folder),
        measures,
        paper_and_practice,
        more_than_one_answer,
        held_by_no_one: tray
            .into_iter()
            .map(|holding| Holding {
                slug: holding.slug,
                title: holding.title,
                kind: holding.kind,
                hold: holding.hold,
            })
            .collect(),
        goals_pull,
        not_known,
        past_due,
        left_out: LeftOut {
            spoken,
            secondhand: signals.secondhand.len(),
            open_questions: typed().map(|read| read.document.open_questions.len()).sum(),
            readings: typed().filter(|read| read.document.has_reading()).count(),
            measures_without_value,
        },
    }
}

/// Every claim of the folder that is not ruled out, a measure's among them: how many, the sources
/// they cite and their first and last day.
fn basis(folder: &FolderRead) -> Basis {
    let claims = folder
        .documents
        .iter()
        .flat_map(|read| {
            read.judgement.claims.iter().chain(
                read.judgement
                    .measure_claims
                    .iter()
                    .map(|claim| &claim.claim),
            )
        })
        .filter(|claim| claim.ruled_out.is_none());
    let mut sources: BTreeSet<&str> = BTreeSet::new();
    let mut count = 0;
    let mut from: Option<&str> = None;
    let mut to: Option<&str> = None;
    for claim in claims {
        count += 1;
        sources.insert(&claim.source);
        let when = claim.when.as_str();
        from = Some(from.map_or(when, |day| day.min(when)));
        to = Some(to.map_or(when, |day| day.max(when)));
    }
    Basis {
        sources: sources.len(),
        claims: count,
        from: from.map(str::to_string),
        to: to.map(str::to_string),
    }
}

/// Who wants one goal of a pull, firsthand: named on a written claim, counted otherwise.
struct Wanted<'a> {
    goal: DocumentReference,
    named: Vec<DocumentReference>,
    /// The targets wanted on spoken or seen claims only.
    spoken_only: Vec<&'a str>,
}

/// The pulls, and each (goal, target) of a stance counted and not named.
type GoalsPull<'a> = (Vec<Pull>, BTreeSet<(&'a str, &'a str)>);

/// Each pair of goals joined by a standing `pulls_against`, once, with who wants each side
/// firsthand; by the first goal's title. Linear in the goals' claims.
fn goals_pull<'a>(reading: &Reading<'a>) -> GoalsPull<'a> {
    let goal_pulls = reading.goal_pulls();
    let secondhand = reading.secondhand_stances();
    let mut pairs: BTreeSet<(usize, usize)> = BTreeSet::new();
    for (from, to) in &goal_pulls.pulls {
        if from != to {
            pairs.insert((*from.min(to), *from.max(to)));
        }
    }
    let mut counted_stances: BTreeSet<(&'a str, &'a str)> = BTreeSet::new();
    let mut wanted = |place: usize| -> Option<Wanted<'a>> {
        let (at, slug) = goal_pulls.goals.get(place)?;
        let standing = reading.standing(*at, WANTED_BY);
        let on_paper = |target: &str| {
            standing
                .iter()
                .any(|claim| claim.answer == target && claim.basis == shape::Basis::Written)
        };
        let mut named = Vec::new();
        let mut spoken_only = Vec::new();
        for target in reading.standing_answers(*at, WANTED_BY) {
            if secondhand.contains(&(*slug, WANTED_BY, target)) {
                continue;
            }
            if on_paper(target) {
                named.push(reading.reference(target));
            } else {
                spoken_only.push(target);
                counted_stances.insert((*slug, target));
            }
        }
        Some(Wanted {
            goal: reading.reference(slug),
            named,
            spoken_only,
        })
    };
    let mut pulls: Vec<Pull> = Vec::new();
    for (one, other) in pairs {
        let (Some(one), Some(other)) = (wanted(one), wanted(other)) else {
            continue;
        };
        let order = |side: &Wanted<'_>| (side.goal.title.clone(), side.goal.slug.clone());
        let (goal, against) = if order(&one) <= order(&other) {
            (one, other)
        } else {
            (other, one)
        };
        pulls.push(Pull {
            goal: goal.goal,
            against: against.goal,
            wanted_by: goal.named,
            wanted_by_spoken_only: goal.spoken_only.len(),
            against_wanted_by: against.named,
            against_wanted_by_spoken_only: against.spoken_only.len(),
        });
    }
    pulls.sort_by(|left, right| {
        (
            &left.goal.title,
            &left.goal.slug,
            &left.against.title,
            &left.against.slug,
        )
            .cmp(&(
                &right.goal.title,
                &right.goal.slug,
                &right.against.title,
                &right.against.slug,
            ))
    });
    (pulls, counted_stances)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_chart::organization_chart;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::{day, type_of_document_slug};
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";
    const LEAD: &str = "organization/roles/lead";
    const CLERK: &str = "organization/roles/clerk";
    const FINANCE: &str = "organization/roles/finance";
    const TEAM: &str = "organization/units/team";
    const OFFICE: &str = "organization/units/office";
    const THRESHOLD: &str = "organization/decisions/threshold";
    const VENDOR: &str = "organization/decisions/vendor";
    const DATABASE: &str = "organization/systems/database";

    /// A claim's lines; an answer that is a slug is a link.
    fn claim(
        says: &str,
        answer: &str,
        basis: &str,
        when: &str,
        source: &str,
        quote: &str,
    ) -> String {
        let key = if answer.starts_with("organization/") {
            "to"
        } else {
            "value"
        };
        format!(
            "  - says: {says}\n    {key}: {answer}\n    basis: {basis}\n    when: {when}\n    source: {source}\n    quote: \"{quote}\"\n"
        )
    }

    /// A claim of the manual, dated 2025-06-01.
    fn written(says: &str, answer: &str) -> String {
        claim(
            says,
            answer,
            "written",
            "2025-06-01",
            "sources/manual.md",
            &format!("The manual says {says} is {answer}."),
        )
    }

    /// A claim `by` said in the meeting of 2026-11-12.
    fn said(says: &str, answer: &str, by: &str) -> String {
        with(
            &claim(
                says,
                answer,
                "said",
                "2026-11-12",
                "sources/meeting.md",
                &format!("In the meeting {says} was {answer}."),
            ),
            "by",
            by,
        )
    }

    /// A claim seen while shadowing on 2026-11-20.
    fn seen(says: &str, answer: &str) -> String {
        claim(
            says,
            answer,
            "seen",
            "2026-11-20",
            "sources/shadowing.md",
            &format!("Shadowing showed {says} as {answer}."),
        )
    }

    /// `claim` with one more key.
    fn with(claim: &str, key: &str, value: &str) -> String {
        format!("{claim}    {key}: {value}\n")
    }

    /// A document whose type is its folder's, with open questions and the person's reading.
    fn noted(
        slug: &str,
        title: &str,
        claims: &[String],
        questions: &[&str],
        reading: &str,
    ) -> (String, String) {
        let kind = type_of_document_slug(slug).unwrap().name();
        let claims = if claims.is_empty() {
            " []\n".to_string()
        } else {
            format!("\n{}", claims.concat())
        };
        let questions: String = questions
            .iter()
            .map(|question| format!("- {question}\n"))
            .collect();
        (
            slug.to_string(),
            format!(
                "---\ntype: {kind}\ntitle: {title}\nsummary: S.\nclaims:{claims}---\n\n## Summary\n\n## Open questions\n{questions}\n## My reading\n{reading}\n"
            ),
        )
    }

    fn document(slug: &str, title: &str, claims: &[String]) -> (String, String) {
        noted(slug, title, claims, &[], "")
    }

    /// The lead and the clerk in the team, the finance seat in the office, the team and the
    /// office, with `more`; every claim must be read.
    fn folder(more: Vec<(String, String)>) -> FolderRead {
        let folder = judged(more);
        let problems: Vec<_> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .collect();
        assert!(problems.is_empty(), "{problems:?}");
        folder
    }

    /// The base folder with `more`, judged, whatever it sets aside.
    fn judged(more: Vec<(String, String)>) -> FolderRead {
        let mut documents = vec![
            document(LEAD, "Lead", &[written("in", TEAM)]),
            document(CLERK, "Clerk", &[written("in", TEAM)]),
            document(FINANCE, "Finance", &[written("in", OFFICE)]),
            document(TEAM, "Team", &[]),
            document(OFFICE, "Office", &[]),
        ];
        for (slug, text) in more {
            documents.retain(|(known, _)| *known != slug);
            documents.push((slug, text));
        }
        let read = documents
            .into_iter()
            .map(|(slug, text)| {
                (
                    slug,
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .collect();
        judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        )
    }

    fn report(more: Vec<(String, String)>) -> OrganizationReport {
        organization_report(&folder(more), &day(TODAY))
    }

    fn places(findings: &[Finding]) -> Vec<(&str, &str)> {
        findings
            .iter()
            .map(|finding| (finding.slug.as_str(), finding.says.as_str()))
            .collect()
    }

    fn finding<'a>(findings: &'a [Finding], slug: &str, says: &str) -> &'a Finding {
        findings
            .iter()
            .find(|finding| finding.slug == slug && finding.says == says)
            .unwrap()
    }

    /// Each side as (answer slug or literal, retired).
    fn answers(sides: &[Side]) -> Vec<(&str, Option<Retired>)> {
        sides
            .iter()
            .map(|side| {
                let answer = side.to.as_deref().or(side.answer.as_deref());
                (answer.unwrap_or("withheld"), side.retired)
            })
            .collect()
    }

    #[test]
    fn a_spoken_claim_is_counted_and_dated_and_neither_its_speaker_nor_words_nor_file_appear() {
        let quote = "Only the clerk ever told me this.";
        let source = "sources/2026-11-14-hallway-with-the-clerk.md";
        let found = report(vec![document(
            THRESHOLD,
            "Threshold",
            &[
                written("decided_by", LEAD),
                with(
                    &claim("decided_by", OFFICE, "said", "2026-11-14", source, quote),
                    "by",
                    CLERK,
                ),
                seen("decided_by", OFFICE),
            ],
        )]);
        let json = serde_json::to_string(&found).unwrap();
        assert!(!json.contains(quote), "{json}");
        assert!(!json.contains("hallway-with-the-clerk"), "{json}");
        assert!(!json.contains(CLERK), "{json}");
        let place = finding(&found.paper_and_practice, THRESHOLD, "decided_by");
        assert_eq!(answers(&place.practice), [(OFFICE, None)]);
        let practice = place.practice.first().unwrap();
        assert_eq!(
            practice.said,
            Some(Heard {
                count: 1,
                latest: "2026-11-14".into()
            })
        );
        assert_eq!(
            practice.seen,
            Some(Heard {
                count: 1,
                latest: "2026-11-20".into()
            })
        );
        assert!(practice.written.is_empty());
        assert_eq!(found.left_out.spoken, 2);
    }

    #[test]
    fn a_stance_known_only_secondhand_is_left_out_of_the_pull_and_counted_and_a_firsthand_one_is_in()
     {
        let pull = |wanted: String| {
            report(vec![
                document(
                    "organization/goals/fast",
                    "Fast",
                    &[wanted, written("pulls_against", "organization/goals/cheap")],
                ),
                document(
                    "organization/goals/cheap",
                    "Cheap",
                    &[said("wanted_by", FINANCE, FINANCE)],
                ),
            ])
        };
        let secondhand = pull(said("wanted_by", TEAM, FINANCE));
        assert_eq!(secondhand.goals_pull.len(), 1);
        let only = secondhand.goals_pull.first().unwrap();
        assert_eq!(only.against.slug, "organization/goals/fast");
        assert_eq!(only.against_wanted_by, []);
        assert_eq!(only.against_wanted_by_spoken_only, 0);
        assert_eq!(only.wanted_by_spoken_only, 1);
        assert_eq!(secondhand.left_out.secondhand, 1);
        assert_eq!(secondhand.left_out.spoken, 1);

        let firsthand = pull(said("wanted_by", TEAM, LEAD));
        let only = firsthand.goals_pull.first().unwrap();
        assert_eq!(only.against_wanted_by_spoken_only, 1);
        assert_eq!(firsthand.left_out.secondhand, 0);
        assert_eq!(firsthand.left_out.spoken, 2);
    }

    #[test]
    fn a_stance_on_a_written_claim_is_named_and_one_only_spoken_is_counted_and_named_nowhere_in_the_pull()
     {
        let found = report(vec![
            document(
                "organization/goals/fast",
                "Fast",
                &[
                    written("wanted_by", TEAM),
                    said("wanted_by", OFFICE, FINANCE),
                    written("pulls_against", "organization/goals/cheap"),
                ],
            ),
            document(
                "organization/goals/cheap",
                "Cheap",
                &[
                    written("wanted_by", FINANCE),
                    said("wanted_by", FINANCE, FINANCE),
                ],
            ),
        ]);
        let pull = found.goals_pull.first().unwrap();
        assert_eq!(pull.goal.title, "Cheap");
        assert_eq!(slugs(&pull.wanted_by), [FINANCE]);
        assert_eq!(pull.wanted_by_spoken_only, 0);
        assert_eq!(slugs(&pull.against_wanted_by), [TEAM]);
        assert_eq!(pull.against_wanted_by_spoken_only, 1);
        let json = serde_json::to_string(pull).unwrap();
        assert!(!json.contains(OFFICE) && !json.contains("Office"), "{json}");
        assert_eq!(found.left_out.spoken, 1);
    }

    fn slugs(references: &[DocumentReference]) -> Vec<&str> {
        references
            .iter()
            .map(|reference| reference.slug.as_str())
            .collect()
    }

    #[test]
    fn a_stance_is_never_a_finding_so_a_spoken_or_secondhand_seat_is_named_nowhere() {
        let ruled_out_paper = |says: &str| with(&written(says, TEAM), "ruled_out", "2026-11-21");
        let secondhand = report(vec![document(
            "organization/goals/fast",
            "Fast",
            &[
                ruled_out_paper("wanted_by"),
                said("wanted_by", OFFICE, CLERK),
            ],
        )]);
        let spoken = report(vec![document(
            "organization/goals/fast",
            "Fast",
            &[
                ruled_out_paper("opposed_by"),
                said("opposed_by", FINANCE, FINANCE),
            ],
        )]);
        for (found, slug, title) in [
            (&secondhand, OFFICE, "\"Office\""),
            (&spoken, FINANCE, "\"Finance\""),
        ] {
            let json = serde_json::to_string(found).unwrap();
            assert!(!json.contains(slug) && !json.contains(title), "{json}");
            assert_eq!(found.paper_and_practice, []);
            assert_eq!(found.more_than_one_answer, []);
        }
        let neighbour = report(vec![document(
            THRESHOLD,
            "Threshold",
            &[
                ruled_out_paper("decided_by"),
                said("decided_by", OFFICE, CLERK),
            ],
        )]);
        assert_eq!(
            places(&neighbour.paper_and_practice),
            [(THRESHOLD, "decided_by")]
        );
    }

    /// The serialized report of a threshold decided by the lead on paper, citing `paper_file`, by
    /// the office as the clerk said, citing `spoken_file` (set aside when that is no source path),
    /// and by the team as the lead said in the meeting.
    fn decided_with_files(paper_file: &str, spoken_file: &str) -> String {
        let found = organization_report(
            &judged(vec![document(
                THRESHOLD,
                "Threshold",
                &[
                    claim(
                        "decided_by",
                        LEAD,
                        "written",
                        "2026-11-14",
                        paper_file,
                        "Policy 4.2: the lead decides.",
                    ),
                    with(
                        &claim(
                            "decided_by",
                            OFFICE,
                            "said",
                            "2026-11-14",
                            spoken_file,
                            "Honestly the office decides.",
                        ),
                        "by",
                        CLERK,
                    ),
                    said("decided_by", TEAM, LEAD),
                ],
            )]),
            &day(TODAY),
        );
        let place = finding(&found.paper_and_practice, THRESHOLD, "decided_by");
        assert_eq!(answers(&place.paper), [(LEAD, None)]);
        serde_json::to_string(&found).unwrap()
    }

    #[test]
    fn a_written_claims_file_name_is_withheld_when_a_spoken_claim_cites_the_same_file_in_any_spelling()
     {
        let hallway = "sources/2026-11-14-hallway-with-the-clerk.md";
        for spoken_file in [
            hallway,
            "sources/2026-11-14-Hallway-With-The-Clerk.md",
            "./sources/2026-11-14-hallway-with-the-clerk.md",
        ] {
            let json = decided_with_files(hallway, spoken_file);
            assert!(json.contains("\"source\":null"), "{spoken_file}: {json}");
            assert!(!json.contains("hallway"), "{spoken_file}: {json}");
            assert!(json.contains("Policy 4.2: the lead decides."), "{json}");
        }
        let composed = "sources/\u{D68C}\u{C758}.md";
        let decomposed = "sources/\u{1112}\u{116C}\u{110B}\u{1174}.md";
        let json = decided_with_files(composed, decomposed);
        assert!(json.contains("\"source\":null"), "{json}");

        let json = decided_with_files(hallway, "sources/2026-11-14-meeting.md");
        assert!(
            json.contains(&format!("\"source\":\"{hallway}\"")),
            "{json}"
        );
    }

    /// The serialized report of a threshold whose outcome is on paper "held for review" and, as
    /// the clerk said, `value` in one claim per quote; plus `more` claims.
    fn outcome_said(value: &str, quotes: &[&str], more: &[String]) -> String {
        let mut claims: Vec<String> = quotes
            .iter()
            .map(|quote| {
                with(
                    &claim(
                        "outcome",
                        value,
                        "said",
                        "2026-11-12",
                        "sources/meeting.md",
                        quote,
                    ),
                    "by",
                    CLERK,
                )
            })
            .collect();
        claims.push(written("outcome", "held for review"));
        claims.extend(more.iter().cloned());
        serde_json::to_string(&report(vec![document(THRESHOLD, "Threshold", &claims)])).unwrap()
    }

    fn withheld(json: &str, value: &str) -> bool {
        json.contains("\"answer\":null") && !json.contains(value)
    }

    fn shown(json: &str, value: &str) -> bool {
        !json.contains("\"answer\":null") && json.contains(&format!("\"answer\":\"{value}\""))
    }

    #[test]
    fn a_spoken_literal_that_holds_a_quote_or_lies_inside_one_is_withheld_and_still_counted() {
        let sentence = "we pay them all and never tell finance";
        let json = outcome_said(sentence, &["never tell finance"], &[]);
        assert!(withheld(&json, sentence), "{json}");
        assert!(json.contains("\"said\":{\"count\":1"), "{json}");

        let short = "I sign them, not Dana!";
        assert!(withheld(&outcome_said(short, &[short], &[]), short));

        let korean = "보상은 모두 바로 지급합니다";
        assert!(withheld(&outcome_said(korean, &[korean], &[]), korean));

        let cased = "We pay them all at once";
        let json = outcome_said(cased, &["we pay them all at once."], &[]);
        assert!(withheld(&json, cased), "{json}");

        let json = outcome_said(
            sentence,
            &["we pay them all", "and never tell finance"],
            &[],
        );
        assert!(withheld(&json, sentence), "{json}");

        let inside = "pay them all";
        let json = outcome_said(inside, &[sentence], &[]);
        assert!(shown(&json, inside), "{json}");
    }

    #[test]
    fn only_a_standing_written_claim_makes_a_long_spoken_literal_the_papers() {
        let sentence = "we pay them all and never tell finance";
        let on_paper = |paper: String| outcome_said(sentence, &[sentence], &[paper]);
        let json = on_paper(with(
            &written("outcome", sentence),
            "ruled_out",
            "2026-11-21",
        ));
        assert!(withheld(&json, sentence), "{json}");
        let json = on_paper(written("outcome", sentence));
        assert!(
            json.contains(&format!("\"answer\":\"{sentence}\"")),
            "{json}"
        );

        let link_title = "A unit whose title is long enough to be a sentence";
        let found = report(vec![
            document(OFFICE, link_title, &[]),
            document(
                THRESHOLD,
                "Threshold",
                &[
                    with(
                        &claim(
                            "decided_by",
                            OFFICE,
                            "said",
                            "2026-11-12",
                            "sources/meeting.md",
                            link_title,
                        ),
                        "by",
                        CLERK,
                    ),
                    said("decided_by", TEAM, LEAD),
                ],
            ),
        ]);
        let place = finding(&found.more_than_one_answer, THRESHOLD, "decided_by");
        assert!(place.practice.iter().all(|side| side.answer.is_some()));
    }

    #[test]
    fn only_a_written_claim_that_still_stands_puts_an_answer_on_paper() {
        let lead_on_paper = |paper: String| {
            report(vec![document(
                THRESHOLD,
                "Threshold",
                &[
                    paper,
                    said("decided_by", LEAD, CLERK),
                    said("decided_by", OFFICE, FINANCE),
                ],
            )])
        };
        let ruled_out = lead_on_paper(with(
            &written("decided_by", LEAD),
            "ruled_out",
            "2026-11-21",
        ));
        assert_eq!(ruled_out.paper_and_practice, []);
        let place = finding(&ruled_out.more_than_one_answer, THRESHOLD, "decided_by");
        assert!(place.practice.iter().all(|side| side.written.is_empty()));

        let ended = lead_on_paper(with(&written("decided_by", LEAD), "until", "2026-01-01"));
        assert_eq!(
            places(&ended.more_than_one_answer),
            [(THRESHOLD, "decided_by")]
        );

        let stands = lead_on_paper(written("decided_by", LEAD));
        let place = finding(&stands.paper_and_practice, THRESHOLD, "decided_by");
        assert_eq!(answers(&place.paper), [(LEAD, None)]);
        assert_eq!(answers(&place.practice), [(OFFICE, None)]);
    }

    #[test]
    fn a_stance_whose_only_written_claim_no_longer_stands_is_counted_and_not_named() {
        for paper in [
            with(&written("wanted_by", TEAM), "ruled_out", "2026-11-21"),
            with(&written("wanted_by", TEAM), "until", "2026-01-01"),
        ] {
            let found = report(vec![
                document(
                    "organization/goals/fast",
                    "Fast",
                    &[
                        paper,
                        said("wanted_by", TEAM, LEAD),
                        written("pulls_against", "organization/goals/cheap"),
                    ],
                ),
                document("organization/goals/cheap", "Cheap", &[]),
            ]);
            let pull = found.goals_pull.first().unwrap();
            assert_eq!(pull.against_wanted_by, []);
            assert_eq!(pull.against_wanted_by_spoken_only, 1);
            assert_eq!(found.left_out.spoken, 1);
            let json = serde_json::to_string(pull).unwrap();
            assert!(!json.contains(TEAM), "{json}");
        }
    }

    #[test]
    fn paper_and_practice_take_out_of_date_paper_and_written_against_spoken_and_the_rest_has_more_than_one_answer()
     {
        let found = report(vec![
            document(
                THRESHOLD,
                "Threshold",
                &[
                    written("decided_by", LEAD),
                    with(&said("decided_by", FINANCE, LEAD), "since", "2026-11-01"),
                    said("threshold", "500", LEAD),
                    said("threshold", "700", CLERK),
                ],
            ),
            document(
                DATABASE,
                "Database",
                &[written("owned_by", TEAM), said("owned_by", OFFICE, LEAD)],
            ),
            document(
                VENDOR,
                "Vendor",
                &[
                    written("decided_by", LEAD),
                    written("threshold", "300"),
                    claim(
                        "threshold",
                        "400",
                        "written",
                        "2025-07-01",
                        "sources/policy.md",
                        "The policy says 400.",
                    ),
                ],
            ),
        ]);
        assert_eq!(
            places(&found.paper_and_practice),
            [(THRESHOLD, "decided_by"), (DATABASE, "owned_by")]
        );
        let out_of_date = finding(&found.paper_and_practice, THRESHOLD, "decided_by");
        assert_eq!(
            answers(&out_of_date.paper),
            [(LEAD, Some(Retired::Replaced))]
        );
        assert_eq!(answers(&out_of_date.practice), [(FINANCE, None)]);
        let differing = finding(&found.paper_and_practice, DATABASE, "owned_by");
        assert_eq!(answers(&differing.paper), [(TEAM, None)]);
        assert_eq!(answers(&differing.practice), [(OFFICE, None)]);

        assert_eq!(
            places(&found.more_than_one_answer),
            [(THRESHOLD, "threshold"), (VENDOR, "threshold")]
        );
        for place in &found.more_than_one_answer {
            assert_eq!(place.paper, []);
            assert_eq!(place.practice.len(), 2);
        }
    }

    #[test]
    fn a_place_out_of_date_and_differing_is_one_finding_with_both_kinds_of_paper() {
        let found = report(vec![document(
            THRESHOLD,
            "Threshold",
            &[
                written("decided_by", LEAD),
                with(
                    &claim(
                        "decided_by",
                        OFFICE,
                        "written",
                        "2026-10-01",
                        "sources/memo.md",
                        "The memo moves it to the office.",
                    ),
                    "since",
                    "2026-10-01",
                ),
                said("decided_by", FINANCE, CLERK),
            ],
        )]);
        assert_eq!(
            places(&found.paper_and_practice),
            [(THRESHOLD, "decided_by")]
        );
        assert_eq!(found.more_than_one_answer, []);
        let place = finding(&found.paper_and_practice, THRESHOLD, "decided_by");
        assert_eq!(
            answers(&place.paper),
            [(OFFICE, None), (LEAD, Some(Retired::Replaced))]
        );
        assert_eq!(answers(&place.practice), [(FINANCE, None)]);
    }

    #[test]
    fn an_answer_shows_its_three_newest_written_claims_and_counts_the_rest() {
        let dated = |when: &str| {
            claim(
                "owned_by",
                TEAM,
                "written",
                when,
                "sources/manual.md",
                &format!("Written on {when}."),
            )
        };
        let found = report(vec![document(
            DATABASE,
            "Database",
            &[
                dated("2025-01-01"),
                dated("2025-03-01"),
                dated("2025-02-01"),
                dated("2025-04-01"),
                said("owned_by", TEAM, LEAD),
                said("owned_by", OFFICE, LEAD),
                with(
                    &claim(
                        "owned_by",
                        OFFICE,
                        "said",
                        "2026-11-13",
                        "sources/meeting.md",
                        "The clerk said the office.",
                    ),
                    "by",
                    CLERK,
                ),
            ],
        )]);
        let place = finding(&found.paper_and_practice, DATABASE, "owned_by");
        let paper = place.paper.first().unwrap();
        let days: Vec<&str> = paper
            .written
            .iter()
            .map(|written| written.when.as_str())
            .collect();
        assert_eq!(days, ["2025-04-01", "2025-03-01", "2025-02-01"]);
        assert_eq!(paper.written_more, 1);
        assert_eq!(
            paper.said,
            Some(Heard {
                count: 1,
                latest: "2026-11-12".into()
            })
        );
        assert_eq!(paper.seen, None);
        let practice = place.practice.first().unwrap();
        assert_eq!(practice.said.as_ref().map(|heard| heard.count), Some(2));
    }

    #[test]
    fn ruled_out_paper_keeps_its_written_quote_but_a_ruled_out_spoken_claim_is_not_counted() {
        let quote = "The manual says threshold is 300.";
        let spoken_and_ruled_out =
            with(&said("threshold", "300", CLERK), "ruled_out", "2026-11-21");
        let found = report(vec![document(
            THRESHOLD,
            "Threshold",
            &[
                with(&written("threshold", "300"), "ruled_out", "2026-11-21"),
                spoken_and_ruled_out,
                said("threshold", "500", LEAD),
            ],
        )]);
        let place = finding(&found.paper_and_practice, THRESHOLD, "threshold");
        assert_eq!(answers(&place.paper), [("300", Some(Retired::RuledOut))]);
        assert_eq!(answers(&place.practice), [("500", None)]);
        let paper = place.paper.first().unwrap();
        let quotes: Vec<&str> = paper
            .written
            .iter()
            .map(|written| written.quote.as_str())
            .collect();
        assert_eq!(quotes, [quote]);
        assert_eq!(paper.said, None);
        assert_eq!(found.left_out.spoken, 1);
        assert_eq!(found.basis.claims, 4);
    }

    #[test]
    fn the_basis_counts_claims_not_ruled_out_their_sources_and_their_first_and_last_day() {
        let found = report(vec![document(
            THRESHOLD,
            "Threshold",
            &[
                with(
                    &claim(
                        "threshold",
                        "100",
                        "written",
                        "2024-01-01",
                        "sources/old.md",
                        "Old 100.",
                    ),
                    "ruled_out",
                    "2026-11-21",
                ),
                said("threshold", "500", LEAD),
                seen("threshold", "500"),
            ],
        )]);
        assert_eq!(
            found.basis,
            Basis {
                sources: 3,
                claims: 5,
                from: Some("2025-06-01".into()),
                to: Some("2026-11-20".into()),
            }
        );
        let empty = organization_report(&FolderRead::default(), &day(TODAY));
        assert_eq!(
            empty.basis,
            Basis {
                sources: 0,
                claims: 0,
                from: None,
                to: None
            }
        );
    }

    #[test]
    fn what_no_one_holds_is_the_charts_tray_and_not_known_holds_only_the_other_missing_relations() {
        let more = vec![
            document(THRESHOLD, "Threshold", &[]),
            document(DATABASE, "Database", &[written("owned_by", TEAM)]),
            document("organization/work/refunds", "Refunds", &[]),
            document(CLERK, "Clerk", &[]),
        ];
        let read = folder(more);
        let found = organization_report(&read, &day(TODAY));
        let tray: Vec<(String, HoldingType, Hold)> = organization_chart(&read, &day(TODAY))
            .held_by_no_one
            .into_iter()
            .map(|holding| (holding.slug, holding.kind, holding.hold))
            .collect();
        let held: Vec<(String, HoldingType, Hold)> = found
            .held_by_no_one
            .iter()
            .map(|holding| (holding.slug.clone(), holding.kind, holding.hold))
            .collect();
        assert_eq!(held, tray);
        assert_eq!(
            held.iter()
                .map(|(slug, _, _)| slug.as_str())
                .collect::<Vec<_>>(),
            [THRESHOLD, "organization/work/refunds"]
        );
        let missing: Vec<(&str, &str)> = found
            .not_known
            .iter()
            .map(|row| (row.slug.as_str(), row.says.as_str()))
            .collect();
        assert_eq!(missing, [(CLERK, "in")]);
    }

    #[test]
    fn a_pull_recorded_from_both_goals_is_one_pair_under_the_title_that_sorts_first() {
        let found = report(vec![
            document(
                "organization/goals/a",
                "Zero waste",
                &[written("pulls_against", "organization/goals/b")],
            ),
            document(
                "organization/goals/b",
                "Speed",
                &[
                    written("pulls_against", "organization/goals/a"),
                    written("pulls_against", "organization/goals/b"),
                ],
            ),
            document(
                "organization/goals/c",
                "Calm",
                &[with(
                    &written("pulls_against", "organization/goals/a"),
                    "ruled_out",
                    "2026-11-21",
                )],
            ),
        ]);
        let pairs: Vec<(&str, &str)> = found
            .goals_pull
            .iter()
            .map(|pull| (pull.goal.title.as_str(), pull.against.title.as_str()))
            .collect();
        assert_eq!(pairs, [("Speed", "Zero waste")]);
    }

    #[test]
    fn a_promise_past_due_counts_its_days_late_names_its_one_maker_and_the_latest_comes_last() {
        let commitment = |name: &str, makers: &[&str], due: &str| {
            let mut claims: Vec<String> = makers
                .iter()
                .map(|maker| written("promised_by", maker))
                .collect();
            claims.push(written("due", due));
            document(&format!("organization/commitments/{name}"), name, &claims)
        };
        let found = report(vec![
            commitment("a-recent", &[LEAD], "2026-11-24"),
            commitment("b-long", &[LEAD, CLERK], "2026-10-26"),
            commitment("c-soon", &[LEAD], "2026-12-01"),
        ]);
        let late: Vec<(&str, Option<&str>, i64)> = found
            .past_due
            .iter()
            .map(|late| {
                (
                    late.title.as_str(),
                    late.promised_by.as_ref().map(|seat| seat.slug.as_str()),
                    late.days_late,
                )
            })
            .collect();
        assert_eq!(late, [("b-long", None, 30), ("a-recent", Some(LEAD), 1)]);
    }

    #[test]
    fn open_questions_and_readings_are_counted_and_their_words_appear_nowhere() {
        let question = "Who really signs the vendor contract?";
        let mine = "The finance seat seems to dodge this.";
        let found = report(vec![
            noted(
                VENDOR,
                "Vendor",
                &[],
                &[question, "Is there a backup vendor?"],
                mine,
            ),
            noted(DATABASE, "Database", &[written("owned_by", TEAM)], &[], ""),
        ]);
        let json = serde_json::to_string(&found).unwrap();
        assert!(!json.contains(question), "{json}");
        assert!(!json.contains(mine), "{json}");
        assert_eq!(found.left_out.open_questions, 2);
        assert_eq!(found.left_out.readings, 1);
    }

    #[test]
    fn spoken_claims_count_as_left_out_only_where_the_report_counts_them() {
        let found = report(vec![
            document(DATABASE, "Database", &[said("owned_by", TEAM, LEAD)]),
            document(
                THRESHOLD,
                "Threshold",
                &[
                    said("threshold", "500", LEAD),
                    said("threshold", "700", CLERK),
                ],
            ),
        ]);
        assert_eq!(
            places(&found.more_than_one_answer),
            [(THRESHOLD, "threshold")]
        );
        assert_eq!(found.left_out.spoken, 2);
    }

    #[test]
    fn findings_keep_the_folders_order_then_the_relations_and_sides_go_standing_first_then_by_answer()
     {
        let found = report(vec![
            document(
                THRESHOLD,
                "Threshold",
                &[
                    said("outcome", "pay", LEAD),
                    said("outcome", "hold", CLERK),
                    said("threshold", "700", LEAD),
                    said("threshold", "500", CLERK),
                    seen("threshold", "600"),
                ],
            ),
            document(
                DATABASE,
                "Database",
                &[
                    said("owned_by", TEAM, LEAD),
                    said("owned_by", OFFICE, CLERK),
                ],
            ),
        ]);
        assert_eq!(
            places(&found.more_than_one_answer),
            [
                (THRESHOLD, "threshold"),
                (THRESHOLD, "outcome"),
                (DATABASE, "owned_by")
            ]
        );
        let threshold = finding(&found.more_than_one_answer, THRESHOLD, "threshold");
        assert_eq!(
            answers(&threshold.practice),
            [("500", None), ("600", None), ("700", None)]
        );
    }

    #[test]
    fn a_facts_name_that_repeats_spoken_words_or_names_a_spoken_file_is_withheld_as_fact() {
        const WORK: &str = "organization/work/refunds";
        const INTERVIEW: &str = "sources/2026-11-10-claims-lead-interview.md";
        let fact = |name: &str, value: &str, spoken: Option<&str>, quote: &str| {
            let basis = match spoken {
                Some(by) => format!(
                    "basis: said\n    by: {by}\n    when: 2026-11-10\n    source: {INTERVIEW}"
                ),
                None => {
                    "basis: written\n    when: 2025-01-01\n    source: sources/2025-01-01-policy.md"
                        .to_string()
                }
            };
            format!(
                "  - says: fact\n    name: \"{name}\"\n    value: \"{value}\"\n    {basis}\n    quote: \"{quote}\"\n"
            )
        };
        let pair = |name: &str, spoken_quote: &str, written_quote: &str| {
            vec![
                fact(name, "said", Some(LEAD), spoken_quote),
                fact(name, "written", None, written_quote),
            ]
        };
        let claims: Vec<String> = [
            pair(
                "CFO overrides every refund we approve",
                "Honestly the CFO overrides every refund we approve, it is a joke.",
                "The CFO does not review individual refunds.",
            ),
            pair(
                "we will miss the audit again",
                "we will miss the audit again",
                "The audit is on track.",
            ),
            pair(
                "2026-11-10-claims-lead-interview.md",
                "We get around 3,500 a month.",
                "About 3,000 claims arrive a month.",
            ),
            pair(
                "notes 2026-11-10-Claims-Lead-Interview",
                "The backlog is sixty claims.",
                "The backlog is forty claims.",
            ),
            pair(
                "refunds approved",
                "We have refunds approved by the lead, every one.",
                "Refunds are approved by finance.",
            ),
        ]
        .concat();
        let found = report(vec![document(WORK, "Refunds", &claims)]);
        let says: Vec<&str> = found
            .paper_and_practice
            .iter()
            .chain(&found.more_than_one_answer)
            .map(|finding| finding.says.as_str())
            .collect();
        assert_eq!(
            says,
            ["fact", "fact", "fact", "fact", "fact:refunds approved"]
        );
        let serialized = serde_json::to_string(&found).unwrap();
        for withheld in [
            "CFO overrides every refund we approve",
            "we will miss the audit again",
            "2026-11-10-claims-lead-interview",
        ] {
            assert!(!serialized.contains(withheld), "{withheld}");
        }
        assert!(
            found
                .not_known
                .iter()
                .all(|missing| fact_name(&missing.says).is_none() && missing.says != FACT)
        );
    }
}
