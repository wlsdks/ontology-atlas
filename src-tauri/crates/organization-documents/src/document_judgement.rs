//! One document against the shape, given the folder's other documents and the sources its claims
//! cite. Every problem has a stable code; a claim with a problem is reported and left out of the
//! signals, and the rest of its document still counts.

use std::collections::HashMap;

use serde::Serialize;

use crate::organization_document::{ClaimsField, OrganizationDocument, RawClaim};
use crate::shape::{
    AnswerKind, Basis, CLAIM_KEYS, DOCUMENT_KEYS, DUE, DocumentType, ENDED, ENDED_WITHOUT_DATE,
    FACT, FACT_NAME_MAX_CHARS, FACT_NAME_MIN_CHARS, FACT_VALUE_MAX_CHARS, IF, IF_MAX_CHARS, JUDGED,
    MEASURE_VALUE_MAX_CHARS, MeasureWord, NUMBER_DIGITS_MAX, ORGANIZATION_DIR, PART_OF,
    QUOTE_MAX_CHARS, QUOTE_MIN_CHARS, RELATIONS, RULED_OUT, SAMPLE, SECTIONS, STATE, THEN, UNIT,
    UNIT_MAX_CHARS, commitment_state_rank, fact_name, fact_name_key, fact_says, is_date,
    plain_number, positive_whole_number, relation, visible_text,
};
use crate::source_text::{SourceText, squash};
use raw_source_text::PartStop;

/// One finding: where (a slug, or `<slug> claim <n>`), its code, and the value it is about.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Problem {
    #[serde(rename = "where")]
    pub location: String,
    pub code: String,
    pub detail: String,
}

impl Problem {
    pub fn new(
        location: impl Into<String>,
        code: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        Self {
            location: location.into(),
            code: code.into(),
            detail: detail.into(),
        }
    }
}

/// The codes of a measure word's shape: a write that brings one is refused, never set aside, so
/// every reading in the folder can be drawn.
pub const MEASURE_REFUSALS: [&str; 10] = [
    "measure-not-on-goal",
    "measure-value",
    "measure-without-name",
    "measure-too-long",
    "measure-value-not-a-number",
    "unit-not-on-measure",
    "sample-not-on-reading",
    "judged-not-on-target",
    "bad-sample",
    "bad-date:judged",
];

/// A claim that passed every check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claim {
    /// Its place in the document's `claims` list, from 0.
    pub index: usize,
    /// What identifies it wherever it stands in that list ([`RawClaim::identity`]).
    pub id: String,
    /// Its place among the document's relations: its row in [`RELATIONS`], or for a fact
    /// `RELATIONS.len()` plus the order its name was first written among the document's facts.
    pub relation: usize,
    /// The relation's word, or for a fact `fact:` and the name shown.
    pub says: String,
    /// The answer as compared: the target's slug or the literal, squashed.
    pub answer: String,
    pub is_link: bool,
    pub basis: Basis,
    pub by: Option<String>,
    pub when: String,
    pub since: Option<String>,
    pub until: Option<String>,
    pub ruled_out: Option<String>,
    pub source: String,
    pub quote: String,
    pub quote_checked: bool,
    /// A `then` claim's `if`: the condition under which a case goes that way, its visible text.
    pub condition: Option<String>,
}

impl Claim {
    pub fn is_fact(&self) -> bool {
        self.relation >= RELATIONS.len()
    }

    /// The organization has one answer at a time, so two standing answers differ.
    pub fn one_at_a_time(&self) -> bool {
        RELATIONS
            .get(self.relation)
            .is_none_or(|row| row.one_at_a_time)
    }
}

/// A goal's claim in one of the four measure words that passed every check. It is never among a
/// document's [`DocumentJudgement::claims`], so no answer that lists relations sees it.
#[derive(Debug, Clone, PartialEq)]
pub struct MeasureClaim {
    /// The claim as every claim is judged: `says` is the word, `answer` the value's visible text.
    /// Its `relation` is past the table's rows and means nothing here.
    pub claim: Claim,
    pub word: MeasureWord,
    /// The measure's name as written, its visible text.
    pub name: String,
    /// A reading's or a target's value; `None` for a `measure`.
    pub number: Option<f64>,
    pub unit: Option<String>,
    pub sample: Option<u32>,
    pub judged: Option<String>,
}

/// What the judge found in one document.
#[derive(Debug, Clone, Default)]
pub struct DocumentJudgement {
    /// `None` when the type is not one of the seven.
    pub kind: Option<DocumentType>,
    pub problems: Vec<Problem>,
    /// Every kept claim but a measure's: the claims every answer about relations and facts reads.
    pub claims: Vec<Claim>,
    /// A goal's kept claims in the four measure words, in the document's order.
    pub measure_claims: Vec<MeasureClaim>,
}

/// The type each document of the folder states, by slug; `None` for a type that is not one of
/// the seven.
pub type FolderTypes = HashMap<String, Option<DocumentType>>;

/// The source paths `document`'s claims cite, as written.
pub fn cited_sources(document: &OrganizationDocument) -> impl Iterator<Item = &str> {
    document
        .claims()
        .iter()
        .filter_map(|claim| claim.text("source"))
}

#[expect(
    clippy::implicit_hasher,
    reason = "every caller passes the default hasher; a hasher parameter would add nothing"
)]
/// Judges `document`, whose slug is `slug`, against the shape. Linear in its claims, with one
/// hash look per target, speaker and source; a quote is found with a linear substring search.
pub fn judge_document(
    slug: &str,
    document: &OrganizationDocument,
    folder: &FolderTypes,
    sources: &HashMap<String, SourceText>,
) -> DocumentJudgement {
    let mut problems = Vec::new();
    if document.get("kind").is_some() {
        problems.push(Problem::new(
            slug,
            "kind-present",
            "an organization document never carries kind",
        ));
    }
    let type_text = document.text("type").unwrap_or_default();
    let Some(kind) = DocumentType::parse(type_text) else {
        problems.push(Problem::new(slug, "unknown-type", type_text));
        return DocumentJudgement {
            kind: None,
            problems,
            ..DocumentJudgement::default()
        };
    };
    let parts: Vec<&str> = slug.split('/').collect();
    if parts.len() != 3
        || parts.first() != Some(&ORGANIZATION_DIR)
        || parts.get(1) != Some(&kind.folder())
    {
        problems.push(Problem::new(
            slug,
            "wrong-folder",
            format!(
                "a {} lives under {ORGANIZATION_DIR}/{}/",
                kind.name(),
                kind.folder()
            ),
        ));
    }
    let mut extra: Vec<&str> = document
        .keys
        .iter()
        .map(|(key, _)| key.as_str())
        .filter(|key| !DOCUMENT_KEYS.contains(key))
        .collect();
    extra.sort_unstable();
    if !extra.is_empty() {
        problems.push(Problem::new(slug, "unknown-key", extra.join(", ")));
    }
    for key in ["title", "summary"] {
        if !document
            .get(key)
            .is_some_and(super::organization_document::FieldValue::is_filled)
        {
            problems.push(Problem::new(slug, format!("missing-field:{key}"), ""));
        }
    }
    match document.claims {
        ClaimsField::Absent => problems.push(Problem::new(slug, "missing-field:claims", "")),
        ClaimsField::NotAList => {
            problems.push(Problem::new(slug, "claim-shape", "claims is not a list"));
        }
        ClaimsField::List(_) => {}
    }
    if document.headings != SECTIONS {
        problems.push(Problem::new(
            slug,
            "section-order",
            document.headings.join(" / "),
        ));
    }
    let mut claims = Vec::new();
    let mut measure_claims = Vec::new();
    for (index, raw) in document.claims().iter().enumerate() {
        let before = problems.len();
        let judged = judge_claim(slug, index, kind, raw, folder, sources, &mut problems);
        match judged.filter(|_| problems.len() == before) {
            Some((claim, None)) => claims.push(claim),
            Some((claim, Some(keys))) => measure_claims.push(MeasureClaim {
                claim,
                word: keys.word,
                name: keys.name,
                number: keys.number,
                unit: keys.unit,
                sample: keys.sample,
                judged: keys.judged,
            }),
            None => {}
        }
    }
    name_facts(&mut claims);
    DocumentJudgement {
        kind: Some(kind),
        problems,
        claims,
        measure_claims,
    }
}

/// What a measure word's claim carries beside every claim's keys.
struct MeasureKeys {
    word: MeasureWord,
    name: String,
    number: Option<f64>,
    unit: Option<String>,
    sample: Option<u32>,
    judged: Option<String>,
}

/// The measure's name, value and own keys, or the problems with them: a name as a fact's, a
/// definition of at most [`MEASURE_VALUE_MAX_CHARS`], a unit of at most [`UNIT_MAX_CHARS`], a
/// reading's or a target's value a plain number, a sample a positive whole number, a judged day a
/// date.
fn judge_measure(
    raw: &RawClaim,
    word: MeasureWord,
    value: &str,
    report: &mut impl FnMut(String, String),
) -> MeasureKeys {
    let name = visible_text(raw.text("name").unwrap_or_default());
    let name_chars = name.chars().count();
    if name_chars < FACT_NAME_MIN_CHARS {
        report(
            "measure-without-name".into(),
            format!(
                "a {} needs a name of {FACT_NAME_MIN_CHARS} to {FACT_NAME_MAX_CHARS} characters",
                word.name()
            ),
        );
    }
    let mut too_long = Vec::new();
    if name_chars > FACT_NAME_MAX_CHARS {
        too_long.push(format!(
            "name {name_chars} characters, at most {FACT_NAME_MAX_CHARS}"
        ));
    }
    let value = visible_text(value);
    let value_chars = value.chars().count();
    if word == MeasureWord::Measure && value_chars > MEASURE_VALUE_MAX_CHARS {
        too_long.push(format!(
            "value {value_chars} characters, at most {MEASURE_VALUE_MAX_CHARS}"
        ));
    }
    let unit = raw.text(UNIT).map(visible_text);
    let unit_chars = unit.as_deref().map_or(0, |unit| unit.chars().count());
    if unit_chars > UNIT_MAX_CHARS {
        too_long.push(format!(
            "unit {unit_chars} characters, at most {UNIT_MAX_CHARS}"
        ));
    }
    if !too_long.is_empty() {
        report("measure-too-long".into(), too_long.join("; "));
    }
    let number = (word != MeasureWord::Measure).then(|| plain_number(&value));
    if number == Some(None) {
        report(
            "measure-value-not-a-number".into(),
            format!(
                "{value:?}: a {} is a plain number of at most {NUMBER_DIGITS_MAX} digits such as 14, 11.2 or -3, its unit the measure's",
                word.name()
            ),
        );
    }
    let sample = raw.get(SAMPLE).map(|sample| {
        let text = sample.text().unwrap_or_default();
        let number = positive_whole_number(text);
        if number.is_none() && word == MeasureWord::Reading {
            report("bad-sample".into(), text.into());
        }
        number
    });
    let judged = raw.get(JUDGED).map(|judged| {
        let text = judged.text().unwrap_or_default();
        if !is_date(text) && word.is_target() {
            report(format!("bad-date:{JUDGED}"), text.into());
        }
        text.to_string()
    });
    MeasureKeys {
        word,
        name,
        number: number.flatten(),
        unit: unit.filter(|unit| !unit.is_empty()),
        sample: sample.flatten(),
        judged,
    }
}

/// Gives each kept fact its place after the table's relations, one per name in the order first
/// written, and the name written first as its `says`.
fn name_facts(claims: &mut [Claim]) {
    let mut names: Vec<(String, String)> = Vec::new();
    for claim in claims.iter_mut().filter(|claim| claim.is_fact()) {
        let key = fact_name_key(fact_name(&claim.says).unwrap_or_default());
        let at = if let Some(at) = names.iter().position(|(held, _)| *held == key) {
            at
        } else {
            names.push((key, claim.says.clone()));
            names.len() - 1
        };
        claim.relation = RELATIONS.len() + at;
        if let Some((_, says)) = names.get(at) {
            claim.says.clone_from(says);
        }
    }
}

/// The fact's name, squashed, or the problem with its name and value.
fn judge_fact(raw: &RawClaim, value: &str, report: &mut impl FnMut(String, String)) -> String {
    let name = visible_text(raw.text("name").unwrap_or_default());
    let name_chars = name.chars().count();
    if name_chars < FACT_NAME_MIN_CHARS {
        report(
            "fact-without-name".into(),
            format!(
                "a fact needs a name of {FACT_NAME_MIN_CHARS} to {FACT_NAME_MAX_CHARS} characters"
            ),
        );
    }
    let value_chars = visible_text(value).chars().count();
    let mut too_long = Vec::new();
    if name_chars > FACT_NAME_MAX_CHARS {
        too_long.push(format!(
            "name {name_chars} characters, at most {FACT_NAME_MAX_CHARS}"
        ));
    }
    if value_chars > FACT_VALUE_MAX_CHARS {
        too_long.push(format!(
            "value {value_chars} characters, at most {FACT_VALUE_MAX_CHARS}"
        ));
    }
    if !too_long.is_empty() {
        report("fact-too-long".into(), too_long.join("; "));
    }
    name
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// One claim judged, claim `index` of the document `slug`: the claim, and what a measure word's
/// claim carries beside it.
fn judge_claim(
    slug: &str,
    index: usize,
    kind: DocumentType,
    raw: &RawClaim,
    folder: &FolderTypes,
    sources: &HashMap<String, SourceText>,
    problems: &mut Vec<Problem>,
) -> Option<(Claim, Option<MeasureKeys>)> {
    let location = format!("{slug} claim {}", index + 1);
    let mut report =
        |code: String, detail: String| problems.push(Problem::new(&location, code, detail));
    let Some(fields) = &raw.fields else {
        report("claim-shape".into(), "not a map".into());
        return None;
    };
    let mut unknown: Vec<&str> = fields
        .iter()
        .map(|(key, _)| key.as_str())
        .filter(|key| !CLAIM_KEYS.contains(key))
        .collect();
    unknown.sort_unstable();
    if !unknown.is_empty() {
        report("unknown-claim-key".into(), unknown.join(", "));
    }
    let says = raw.text("says").unwrap_or_default();
    let is_fact = says == FACT;
    let measure_word = MeasureWord::parse(says);
    let table_row = relation(kind, says);
    if measure_word.is_some() && kind != DocumentType::Goal {
        report(
            "measure-not-on-goal".into(),
            format!(
                "a {} cannot say {says}: a measure belongs to a goal",
                kind.name()
            ),
        );
        return None;
    }
    if !is_fact && measure_word.is_none() && table_row.is_none() {
        report(
            "unknown-relation".into(),
            format!("a {} cannot say {says:?}", kind.name()),
        );
        return None;
    }
    if !is_fact && measure_word.is_none() && raw.has("name") {
        report("name-not-on-fact".into(), format!("{says} takes no name"));
    }
    let measure_keys_allowed = [
        (
            UNIT,
            measure_word == Some(MeasureWord::Measure),
            "unit-not-on-measure",
        ),
        (
            SAMPLE,
            measure_word == Some(MeasureWord::Reading),
            "sample-not-on-reading",
        ),
        (
            JUDGED,
            measure_word.is_some_and(MeasureWord::is_target),
            "judged-not-on-target",
        ),
    ];
    for (key, allowed, code) in measure_keys_allowed {
        if raw.has(key) && !allowed {
            report(code.into(), format!("{says} takes no {key}"));
        }
    }
    let condition = judge_condition(raw, says, &mut report);
    let (answer_kind, answer_key) = match table_row {
        Some((_, row)) => (row.answer, row.answer_key()),
        None => (AnswerKind::Literal, "value"),
    };
    let other_key = if answer_key == "to" { "value" } else { "to" };
    let answer_text = raw
        .get(answer_key)
        .filter(|value| value.is_filled())
        .and_then(|value| value.text());
    let Some(answer_text) = answer_text.filter(|_| !raw.has(other_key)) else {
        let code = if measure_word.is_some() {
            "measure-value"
        } else {
            "claim-value"
        };
        report(code.into(), format!("{says} takes `{answer_key}`"));
        return None;
    };
    let mut measure_keys = None;
    let (relation_index, says) = match (table_row, measure_word) {
        (Some((index, row)), _) => (index, row.says.to_string()),
        (None, Some(word)) => {
            measure_keys = Some(judge_measure(raw, word, answer_text, &mut report));
            (RELATIONS.len(), word.name().to_string())
        }
        (None, None) => (
            RELATIONS.len(),
            fact_says(&judge_fact(raw, answer_text, &mut report)),
        ),
    };
    if let AnswerKind::Link(targets) = answer_kind {
        match folder.get(answer_text) {
            None => report("target-missing".into(), answer_text.into()),
            Some(target) if !target.is_some_and(|target| targets.contains(&target)) => report(
                "target-type".into(),
                format!(
                    "{answer_text} is a {}",
                    target.map_or("document of no known type", DocumentType::name)
                ),
            ),
            Some(_) => {}
        }
    }
    if says == THEN && answer_text == slug {
        report(
            "then-to-itself".into(),
            format!("{slug} cannot be the step after itself"),
        );
    }
    if kind == DocumentType::Work && says == PART_OF && answer_text == slug {
        report(
            "part-of-itself".into(),
            format!("{slug} cannot be a step of itself"),
        );
    }
    if says == STATE && commitment_state_rank(answer_text).is_none() {
        report("bad-state".into(), answer_text.into());
    }
    let undated_end = says == ENDED && answer_text == ENDED_WITHOUT_DATE;
    if (says == DUE || says == ENDED) && !is_date(answer_text) && !undated_end {
        report("bad-date-value".into(), answer_text.into());
    }
    let basis_text = raw.text("basis").unwrap_or_default();
    let basis = Basis::parse(basis_text);
    if basis.is_none() {
        report("bad-basis".into(), basis_text.into());
    }
    let by = raw.text("by");
    if basis == Some(Basis::Said) {
        let speaker_is_a_role = by.and_then(|by| folder.get(by)) == Some(&Some(DocumentType::Role));
        if !speaker_is_a_role {
            report("speaker-missing".into(), by.unwrap_or_default().into());
        }
    } else if raw.has("by") {
        report(
            "speaker-unexpected".into(),
            format!("basis {basis_text} names no speaker"),
        );
    }
    for key in ["when", "since", "until", RULED_OUT] {
        let present = key == "when" || raw.has(key);
        if present && !raw.text(key).is_some_and(is_date) {
            report(
                format!("bad-date:{key}"),
                raw.text(key).unwrap_or_default().into(),
            );
        }
    }
    let source = raw.text("source").unwrap_or_default();
    let quote = squash(raw.text("quote").unwrap_or_default());
    let text = sources.get(source);
    let mut quote_checked = true;
    match text {
        _ if !source.starts_with("sources/") => report("source-missing".into(), source.into()),
        None => report("source-missing".into(), source.into()),
        Some(SourceText::Missing(reason)) => {
            report("source-missing".into(), format!("{source}: {reason}"));
        }
        Some(_) if quote.is_empty() => report("quote-missing".into(), String::new()),
        Some(_) if quote.chars().filter(|c| !c.is_whitespace()).count() < QUOTE_MIN_CHARS => {
            report("quote-too-short".into(), quote.clone());
        }
        Some(_) if quote.chars().count() > QUOTE_MAX_CHARS => {
            report("quote-too-long".into(), quote.chars().count().to_string());
        }
        Some(SourceText::NotReadableHere) => quote_checked = false,
        Some(SourceText::Squashed(text)) => {
            if !text.contains(quote.as_str()) {
                report(
                    "quote-not-in-source".into(),
                    quote.chars().take(80).collect(),
                );
            }
        }
        Some(SourceText::Html(html)) => {
            if !html.holds(&quote) {
                report(
                    "quote-not-in-source".into(),
                    quote.chars().take(80).collect(),
                );
            }
        }
        Some(SourceText::Units(units)) => {
            if !units.holds(&quote) {
                let detail = if units.stops.is_empty() {
                    quote.chars().take(80).collect()
                } else {
                    not_in_text_read_before(&quote, &units.stops)
                };
                report("quote-not-in-source".into(), detail);
            }
        }
    }
    let owned = |key: &str| raw.text(key).map(str::to_string);
    let claim = Claim {
        index,
        id: raw.identity(),
        relation: relation_index,
        says,
        answer: if is_fact || measure_word.is_some() {
            visible_text(answer_text)
        } else {
            squash(answer_text)
        },
        is_link: matches!(answer_kind, AnswerKind::Link(_)),
        basis: basis?,
        by: by.map(str::to_string),
        when: owned("when").unwrap_or_default(),
        since: owned("since"),
        until: owned("until"),
        ruled_out: owned(RULED_OUT),
        source: source.to_string(),
        quote,
        quote_checked,
        condition,
    };
    Some((claim, measure_keys))
}

/// The detail of a quote missing from a source whose reading stopped partway: the quote may lie
/// past the point each part stopped at.
fn not_in_text_read_before(quote: &str, stops: &[PartStop]) -> String {
    let excerpt: String = quote.chars().take(80).collect();
    let stopped: Vec<String> = stops
        .iter()
        .map(|stop| {
            format!(
                "reading {} stopped at byte {}: {}",
                stop.part,
                stop.at_byte,
                stop.why()
            )
        })
        .collect();
    format!(
        "{excerpt} (not in the text read before {}; the quote may lie after that point)",
        stopped.join("; ")
    )
}

/// A claim's `if`, its visible text, or the problem with it: only a `then` claim carries one, and
/// it is one line of 1 to [`IF_MAX_CHARS`] visible characters.
fn judge_condition(
    raw: &RawClaim,
    says: &str,
    report: &mut impl FnMut(String, String),
) -> Option<String> {
    let written = raw.get(IF)?;
    if says != THEN {
        report(
            "if-not-on-then".into(),
            format!("{says} takes no if: a condition goes on a then"),
        );
        return None;
    }
    let condition = visible_text(written.text().unwrap_or_default());
    let chars = condition.chars().count();
    if chars == 0 || chars > IF_MAX_CHARS {
        report(
            "bad-if".into(),
            format!("an if is one line of 1 to {IF_MAX_CHARS} characters, this has {chars}"),
        );
        return None;
    }
    Some(condition)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LEAD: &str = "organization/roles/lead";
    const NOTES: &str = "sources/notes.md";
    const BODY: &str = "## Summary\n\n## Open questions\n\n## My reading\n";

    fn claim_lines(fields: &[(&str, &str)]) -> String {
        fields
            .iter()
            .enumerate()
            .map(|(at, (key, value))| {
                format!("{}{key}: {value}\n", if at == 0 { "  - " } else { "    " })
            })
            .collect()
    }

    fn decided_by(changes: &[(&str, &str)]) -> Vec<(&'static str, String)> {
        let mut fields: Vec<(&'static str, String)> = [
            ("says", "decided_by"),
            ("to", LEAD),
            ("basis", "said"),
            ("by", LEAD),
            ("when", "2026-11-12"),
            ("source", NOTES),
            ("quote", "\"the lead signs\""),
        ]
        .into_iter()
        .map(|(key, value)| (key, value.to_string()))
        .collect();
        for (key, value) in changes {
            match fields.iter_mut().find(|(held, _)| held == key) {
                Some(field) if value.is_empty() && *key != "quote" => field.1 = "\u{0}".into(),
                Some(field) => field.1 = (*value).to_string(),
                None => fields.push((leak(key), (*value).to_string())),
            }
        }
        fields.retain(|(_, value)| value != "\u{0}");
        fields
    }

    fn leak(key: &str) -> &'static str {
        Box::leak(key.to_string().into_boxed_str())
    }

    fn document(kind: &str, fields: &[(&'static str, String)]) -> String {
        let pairs: Vec<(&str, &str)> = fields
            .iter()
            .map(|(key, value)| (*key, value.as_str()))
            .collect();
        format!(
            "---\ntype: {kind}\ntitle: Refunds\nsummary: Who approves.\nclaims:\n{}---\n\n{BODY}",
            claim_lines(&pairs)
        )
    }

    fn judged(slug: &str, text: &str) -> DocumentJudgement {
        let folder: FolderTypes = [
            (LEAD, Some(DocumentType::Role)),
            ("organization/units/team", Some(DocumentType::Unit)),
            (
                "organization/decisions/refunds",
                Some(DocumentType::Decision),
            ),
        ]
        .into_iter()
        .map(|(slug, kind)| (slug.to_string(), kind))
        .collect();
        let sources: HashMap<String, SourceText> = [
            (
                NOTES.to_string(),
                SourceText::Squashed(squash(
                    "We agreed: the lead  signs above 500. \u{D55C}\u{AE00}\u{D55C}\u{AE00}",
                )),
            ),
            ("sources/scan.pdf".to_string(), SourceText::NotReadableHere),
            (
                "sources/gone.md".to_string(),
                SourceText::Missing("nothing is at that path".into()),
            ),
        ]
        .into_iter()
        .collect();
        let document = OrganizationDocument::read(text).unwrap();
        judge_document(slug, &document, &folder, &sources)
    }

    fn codes(slug: &str, text: &str) -> Vec<String> {
        judged(slug, text)
            .problems
            .into_iter()
            .map(|problem| problem.code)
            .collect()
    }

    const SLUG: &str = "organization/decisions/refunds";

    /// A case's name, its claim's fields and the codes it must give.
    type ClaimCase<'a> = (&'a str, Vec<(&'static str, String)>, &'a [&'a str]);

    #[test]
    fn a_well_formed_document_has_no_problem_and_its_claim_counts() {
        let judgement = judged(SLUG, &document("decision", &decided_by(&[])));
        assert_eq!(judgement.problems, []);
        assert_eq!(judgement.claims.len(), 1);
        assert!(judgement.claims[0].quote_checked);
    }

    #[test]
    fn each_document_rule_has_its_own_code() {
        let valid = document("decision", &decided_by(&[]));
        let cases: [(&str, String, &[&str]); 7] = [
            (
                "unknown type",
                valid.replace("type: decision", "type: person"),
                &["unknown-type"],
            ),
            (
                "a kind key",
                valid.replace("type: decision\n", "type: decision\nkind: decision\n"),
                &["kind-present", "unknown-key"],
            ),
            (
                "another key",
                valid.replace("title:", "owner: x\ntitle:"),
                &["unknown-key"],
            ),
            (
                "no title",
                valid.replace("title: Refunds\n", ""),
                &["missing-field:title"],
            ),
            (
                "an empty summary",
                valid.replace("summary: Who approves.", "summary:"),
                &["missing-field:summary"],
            ),
            (
                "sections out of order",
                valid.replace(
                    "## Summary\n\n## Open questions",
                    "## Open questions\n\n## Summary",
                ),
                &["section-order"],
            ),
            (
                "claims not a list",
                format!("---\ntype: decision\ntitle: T\nsummary: S\nclaims: many\n---\n\n{BODY}"),
                &["claim-shape"],
            ),
        ];
        for (case, text, expected) in cases {
            assert_eq!(codes(SLUG, &text), expected, "{case}");
        }
        let no_claims = format!("---\ntype: decision\ntitle: T\nsummary: S\n---\n\n{BODY}");
        assert_eq!(codes(SLUG, &no_claims), ["missing-field:claims"]);
        assert_eq!(
            codes("organization/roles/refunds", &valid),
            ["wrong-folder"]
        );
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    #[test]
    fn each_claim_rule_has_its_own_code_and_leaves_the_claim_out() {
        let long_quote = format!("\"{}\"", "a".repeat(QUOTE_MAX_CHARS + 1));
        let cases: Vec<ClaimCase<'_>> = vec![
            (
                "an unknown claim key",
                decided_by(&[("mood", "calm")]),
                &["unknown-claim-key"],
            ),
            (
                "a relation the type cannot say",
                decided_by(&[("says", "owned_by")]),
                &["unknown-relation"],
            ),
            (
                "a literal where a link goes",
                decided_by(&[("to", ""), ("value", "the lead")]),
                &["claim-value"],
            ),
            (
                "both a link and a literal",
                decided_by(&[("value", "the lead")]),
                &["claim-value"],
            ),
            (
                "a target that is not there",
                decided_by(&[("to", "organization/roles/nobody")]),
                &["target-missing"],
            ),
            (
                "a target of the wrong type",
                decided_by(&[("to", SLUG)]),
                &["target-type"],
            ),
            (
                "an unknown basis",
                decided_by(&[("basis", "heard"), ("by", "")]),
                &["bad-basis"],
            ),
            (
                "a speaker that is not a role",
                decided_by(&[("by", "organization/units/team")]),
                &["speaker-missing"],
            ),
            (
                "no speaker for said",
                decided_by(&[("by", "")]),
                &["speaker-missing"],
            ),
            (
                "a speaker for seen",
                decided_by(&[("basis", "seen")]),
                &["speaker-unexpected"],
            ),
            (
                "a day that is not a date",
                decided_by(&[("when", "yesterday")]),
                &["bad-date:when"],
            ),
            (
                "a since that is not a date",
                decided_by(&[("since", "November")]),
                &["bad-date:since"],
            ),
            (
                "a ruling that is not a date",
                decided_by(&[("ruled_out", "yes")]),
                &["bad-date:ruled_out"],
            ),
            (
                "a source that is not there",
                decided_by(&[("source", "sources/gone.md")]),
                &["source-missing"],
            ),
            (
                "a source outside sources",
                decided_by(&[("source", "notes.md")]),
                &["source-missing"],
            ),
            (
                "an empty quote",
                decided_by(&[("quote", "\"\"")]),
                &["quote-missing"],
            ),
            (
                "a quote of three characters",
                decided_by(&[("quote", "\" 500 \"")]),
                &["quote-too-short"],
            ),
            (
                "a quote too long",
                decided_by(&[("quote", long_quote.as_str())]),
                &["quote-too-long"],
            ),
            (
                "a quote one character off",
                decided_by(&[("quote", "\"the lead sings\"")]),
                &["quote-not-in-source"],
            ),
        ];
        for (case, fields, expected) in cases {
            let judgement = judged(SLUG, &document("decision", &fields));
            let found: Vec<&str> = judgement
                .problems
                .iter()
                .map(|problem| problem.code.as_str())
                .collect();
            assert_eq!(found, expected, "{case}");
            assert!(judgement.claims.is_empty(), "{case}");
            assert_eq!(
                judgement.problems[0].location,
                format!("{SLUG} claim 1"),
                "{case}"
            );
        }
    }

    #[test]
    fn literal_rules_hold_for_states_and_dates() {
        let commitment = |says: &str, value: &str| {
            let fields = decided_by(&[("says", says), ("to", ""), ("value", value)]);
            codes(
                "organization/commitments/refunds",
                &document("commitment", &fields),
            )
        };
        assert_eq!(commitment("state", "wobbly"), ["bad-state"]);
        assert_eq!(commitment("state", "done"), Vec::<String>::new());
        assert_eq!(commitment("due", "soon"), ["bad-date-value"]);
        let ended = |value: &str| {
            let fields = decided_by(&[("says", "ended"), ("to", ""), ("value", value)]);
            codes("organization/units/refunds", &document("unit", &fields))
        };
        assert_eq!(ended("unknown"), Vec::<String>::new());
        assert_eq!(ended("2026-03-01"), Vec::<String>::new());
        assert_eq!(ended("March"), ["bad-date-value"]);
    }

    #[test]
    fn a_quote_is_found_across_whitespace_and_unicode_composition_and_unchecked_in_a_pdf() {
        let spaced = decided_by(&[("quote", "\"the   lead\\tsigns\"")]);
        assert_eq!(
            codes(SLUG, &document("decision", &spaced)),
            Vec::<String>::new()
        );
        let decomposed = decided_by(&[(
            "quote",
            "\"\\u1112\\u1161\\u11AB\\u1100\\u1173\\u11AF\\u1112\\u1161\\u11AB\\u1100\\u1173\\u11AF\"",
        )]);
        assert_eq!(
            codes(SLUG, &document("decision", &decomposed)),
            Vec::<String>::new()
        );
        let scanned = judged(
            SLUG,
            &document("decision", &decided_by(&[("source", "sources/scan.pdf")])),
        );
        assert_eq!(scanned.problems, []);
        assert!(!scanned.claims[0].quote_checked);
    }

    /// A fact on the decision, with `changes` applied as [`decided_by`] applies them.
    fn fact(changes: &[(&str, &str)]) -> Vec<(&'static str, String)> {
        let mut all = vec![
            ("says", "fact"),
            ("to", ""),
            ("name", "monthly claims"),
            ("value", "\"around 3,500\""),
        ];
        all.extend_from_slice(changes);
        decided_by(&all)
    }

    /// The codes `fields` gives, and the claims kept, when a valid `decided_by` follows it.
    fn beside_a_valid_claim(fields: &[(&'static str, String)]) -> (Vec<String>, Vec<Claim>) {
        let lines = |fields: &[(&'static str, String)]| {
            claim_lines(
                &fields
                    .iter()
                    .map(|(key, value)| (*key, value.as_str()))
                    .collect::<Vec<_>>(),
            )
        };
        let text = format!(
            "---\ntype: decision\ntitle: T\nsummary: S\nclaims:\n{}{}---\n\n{BODY}",
            lines(fields),
            lines(&decided_by(&[]))
        );
        let judgement = judged(SLUG, &text);
        let codes = judgement
            .problems
            .into_iter()
            .map(|problem| problem.code)
            .collect();
        (codes, judgement.claims)
    }

    #[test]
    fn a_fact_is_kept_with_its_name_and_value_on_a_document_of_any_type() {
        let (codes, claims) = beside_a_valid_claim(&fact(&[]));
        assert_eq!(codes, Vec::<String>::new());
        assert_eq!(claims.len(), 2);
        assert_eq!(claims[0].says, "fact:monthly claims");
        assert_eq!(claims[0].answer, "around 3,500");
        assert!(claims[0].is_fact() && !claims[0].is_link && claims[0].one_at_a_time());
        assert!(!claims[1].is_fact());
        let on_a_role = judged("organization/roles/refunds", &document("role", &fact(&[])));
        assert_eq!(on_a_role.problems, []);
        assert_eq!(on_a_role.claims[0].says, "fact:monthly claims");
    }

    #[test]
    fn each_fact_rule_sets_the_fact_aside_and_keeps_the_valid_claim_beside_it() {
        let name_of = |chars: usize| "n".repeat(chars);
        let value_of = |chars: usize| format!("\"{}\"", "v".repeat(chars));
        let cases: Vec<ClaimCase<'_>> = vec![
            (
                "a fact without a name",
                fact(&[("name", "")]),
                &["fact-without-name"],
            ),
            (
                "a name of one character",
                fact(&[("name", "n")]),
                &["fact-without-name"],
            ),
            (
                "a name on a claim that is not a fact",
                decided_by(&[("name", "approver")]),
                &["name-not-on-fact"],
            ),
            ("a fact with to", fact(&[("to", LEAD)]), &["claim-value"]),
            (
                "a fact with to and no value",
                fact(&[("to", LEAD), ("value", "")]),
                &["claim-value"],
            ),
            (
                "a name over 40 characters",
                fact(&[("name", leak(&name_of(41)))]),
                &["fact-too-long"],
            ),
            (
                "a value over 80 characters",
                fact(&[("value", leak(&value_of(81)))]),
                &["fact-too-long"],
            ),
        ];
        for (case, fields, expected) in cases {
            let (codes, claims) = beside_a_valid_claim(&fields);
            assert_eq!(codes, expected, "{case}");
            assert_eq!(claims.len(), 1, "{case}");
            assert_eq!(claims[0].says, "decided_by", "{case}");
        }
        let at_the_limits = fact(&[("name", leak(&name_of(40))), ("value", leak(&value_of(80)))]);
        assert_eq!(beside_a_valid_claim(&at_the_limits).1.len(), 2);
        let both = fact(&[("name", leak(&name_of(41))), ("value", leak(&value_of(81)))]);
        let too_long = judged(SLUG, &document("decision", &both)).problems;
        assert_eq!(too_long.len(), 1);
        assert!(too_long[0].detail.contains("name 41") && too_long[0].detail.contains("value 81"));
    }

    #[test]
    fn facts_whose_names_differ_by_case_spacing_or_unicode_form_are_one_fact_shown_by_the_first() {
        let claims = |names: &[&str]| -> Vec<(usize, String)> {
            let text = format!(
                "---\ntype: decision\ntitle: T\nsummary: S\nclaims:\n{}---\n\n{BODY}",
                names
                    .iter()
                    .map(|name| {
                        claim_lines(
                            &fact(&[("name", name)])
                                .iter()
                                .map(|(key, value)| (*key, value.as_str()))
                                .collect::<Vec<_>>(),
                        )
                    })
                    .collect::<String>()
            );
            judged(SLUG, &text)
                .claims
                .into_iter()
                .map(|claim| (claim.relation - RELATIONS.len(), claim.says))
                .collect()
        };
        assert_eq!(
            claims(&[
                "Monthly Claims",
                "\"  monthly   claims \"",
                "\u{D55C}\u{AE00} X"
            ]),
            [
                (0, "fact:Monthly Claims".to_string()),
                (0, "fact:Monthly Claims".to_string()),
                (1, "fact:\u{D55C}\u{AE00} X".to_string()),
            ]
        );
        assert_eq!(
            claims(&[
                "\"\\u1112\\u1161\\u11AB\\u1100\\u1173\\u11AF x\"",
                "\u{D55C}\u{AE00} X"
            ]),
            [
                (0, "fact:\u{D55C}\u{AE00} x".to_string()),
                (0, "fact:\u{D55C}\u{AE00} x".to_string()),
            ]
        );
        assert_eq!(
            claims(&["monthly claims", "monthly claims paid"])
                .into_iter()
                .map(|(place, _)| place)
                .collect::<Vec<_>>(),
            [0, 1]
        );
        let monthly = "fact:monthly claims".to_string();
        assert_eq!(
            claims(&[
                "monthly claims",
                "\"monthly claims\\u200b\"",
                "\"\\ufeffmonthly claims\"",
                "\"\\uff4d\\uff4f\\uff4e\\uff54\\uff48\\uff4c\\uff59 \\uff43\\uff4c\\uff41\\uff49\\uff4d\\uff53\"",
            ]),
            [
                (0, monthly.clone()),
                (0, monthly.clone()),
                (0, monthly.clone()),
                (0, monthly)
            ]
        );
    }

    #[test]
    fn a_name_or_value_counts_only_what_can_be_seen() {
        let (codes, claims) =
            beside_a_valid_claim(&fact(&[("name", "\"\\u200b\\ufeff\\u202e\\u0007\"")]));
        assert_eq!(codes, ["fact-without-name"]);
        assert_eq!(claims.len(), 1);
        let hidden = format!("\"{}ab\"", "\\u200b".repeat(60));
        let (codes, claims) = beside_a_valid_claim(&fact(&[("name", leak(&hidden))]));
        assert_eq!(codes, Vec::<String>::new());
        assert_eq!(claims[0].says, "fact:ab");
        let padded_value = format!("\"{}v\"", "\\ufeff".repeat(90));
        let (codes, claims) = beside_a_valid_claim(&fact(&[("value", leak(&padded_value))]));
        assert_eq!(codes, Vec::<String>::new());
        assert_eq!(claims[0].answer, "v");
    }

    #[test]
    fn a_claim_with_a_problem_leaves_the_rest_of_its_document_counting() {
        let good = decided_by(&[]);
        let bad = decided_by(&[("quote", "\"never said\"")]);
        let pairs = |fields: &[(&'static str, String)]| {
            claim_lines(
                &fields
                    .iter()
                    .map(|(key, value)| (*key, value.as_str()))
                    .collect::<Vec<_>>(),
            )
        };
        let text = format!(
            "---\ntype: decision\ntitle: T\nsummary: S\nclaims:\n{}{}---\n\n{BODY}",
            pairs(&bad),
            pairs(&good)
        );
        let judgement = judged(SLUG, &text);
        assert_eq!(judgement.problems.len(), 1);
        assert_eq!(judgement.claims.len(), 1);
        assert_eq!(judgement.claims[0].index, 1);
    }

    const GOAL: &str = "organization/goals/faster";

    /// A claim in one of the measure words on a goal, with `changes` applied as [`decided_by`]
    /// applies them: a definition for `measure`, the value 14 otherwise.
    fn measure(says: &str, changes: &[(&str, &str)]) -> Vec<(&'static str, String)> {
        let value = if says == "measure" {
            "\"days from receipt to decision\""
        } else {
            "\"14\""
        };
        let mut all = vec![
            ("says", says),
            ("to", ""),
            ("name", "days to decide"),
            ("value", value),
        ];
        all.extend_from_slice(changes);
        decided_by(&all)
    }

    /// The codes `fields` gives on a goal, the claims kept and the measure claims kept, when a
    /// valid `wanted_by` follows it.
    fn on_a_goal(
        fields: &[(&'static str, String)],
    ) -> (Vec<String>, Vec<Claim>, Vec<MeasureClaim>) {
        let lines = |fields: &[(&'static str, String)]| {
            claim_lines(
                &fields
                    .iter()
                    .map(|(key, value)| (*key, value.as_str()))
                    .collect::<Vec<_>>(),
            )
        };
        let text = format!(
            "---\ntype: goal\ntitle: T\nsummary: S\nclaims:\n{}{}---\n\n{BODY}",
            lines(fields),
            lines(&decided_by(&[("says", "wanted_by")]))
        );
        let judgement = judged(GOAL, &text);
        let codes = judgement
            .problems
            .into_iter()
            .map(|problem| problem.code)
            .collect();
        (codes, judgement.claims, judgement.measure_claims)
    }

    #[test]
    fn a_measure_word_on_a_goal_is_kept_apart_from_the_claims_every_other_answer_reads() {
        for says in ["measure", "reading", "at_most", "at_least"] {
            let (codes, claims, measures) = on_a_goal(&measure(says, &[]));
            assert_eq!(codes, Vec::<String>::new(), "{says}");
            assert_eq!(claims.len(), 1, "{says}");
            assert_eq!(claims[0].says, "wanted_by", "{says}");
            assert_eq!(measures.len(), 1, "{says}");
            assert_eq!(measures[0].claim.says, says);
            assert_eq!(measures[0].name, "days to decide");
            assert_eq!(measures[0].claim.index, 0);
        }
        let (_, _, measures) = on_a_goal(&measure("measure", &[("unit", "days")]));
        assert_eq!(measures[0].claim.answer, "days from receipt to decision");
        assert_eq!(
            (measures[0].number, measures[0].unit.as_deref()),
            (None, Some("days"))
        );
    }

    #[test]
    fn a_reading_is_a_plain_number_and_anything_else_is_refused_naming_the_value() {
        for (written, number) in [
            ("14", 14.0),
            ("11.2", 11.2),
            ("-3", -3.0),
            ("10.0040000000001", 10.004_000_000_000_1),
        ] {
            for says in ["reading", "at_most"] {
                let quoted = format!("\"{written}\"");
                let (codes, _, measures) = on_a_goal(&measure(says, &[("value", leak(&quoted))]));
                assert_eq!(codes, Vec::<String>::new(), "{says} {written}");
                assert_eq!(measures[0].number, Some(number), "{says} {written}");
            }
        }
        for written in [
            "about 14",
            "14 days",
            "3,500",
            "1e3",
            ".5",
            "14.",
            "10.00400000000001",
        ] {
            for says in ["reading", "at_least"] {
                let quoted = format!("\"{written}\"");
                let fields = measure(says, &[("value", leak(&quoted))]);
                let (codes, claims, measures) = on_a_goal(&fields);
                assert_eq!(codes, ["measure-value-not-a-number"], "{says} {written}");
                assert!(measures.is_empty(), "{says} {written}");
                assert_eq!(claims.len(), 1, "{says} {written}");
                let text = format!(
                    "---\ntype: goal\ntitle: T\nsummary: S\nclaims:\n{}---\n\n{BODY}",
                    claim_lines(
                        &fields
                            .iter()
                            .map(|(key, value)| (*key, value.as_str()))
                            .collect::<Vec<_>>()
                    )
                );
                let problems = judged(GOAL, &text).problems;
                assert!(problems[0].detail.contains(written), "{written}");
            }
        }
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    #[test]
    fn each_measure_rule_sets_the_claim_aside_with_its_own_code_beside_a_neighbour_that_passes() {
        let name_of = |chars: usize| "n".repeat(chars);
        let value_of = |chars: usize| format!("\"{}\"", "v".repeat(chars));
        let cases: Vec<(ClaimCase<'_>, Vec<(&'static str, String)>)> = vec![
            (
                (
                    "a unit on a reading",
                    measure("reading", &[("unit", "days")]),
                    &["unit-not-on-measure"],
                ),
                measure("measure", &[("unit", "days")]),
            ),
            (
                (
                    "a sample on a target",
                    measure("at_most", &[("sample", "40")]),
                    &["sample-not-on-reading"],
                ),
                measure("reading", &[("sample", "40")]),
            ),
            (
                (
                    "a judged day on a reading",
                    measure("reading", &[("judged", "2027-01-31")]),
                    &["judged-not-on-target"],
                ),
                measure("at_most", &[("judged", "2027-01-31")]),
            ),
            (
                (
                    "a unit on a fact",
                    fact(&[("unit", "days")]),
                    &["unit-not-on-measure"],
                ),
                fact(&[]),
            ),
            (
                (
                    "a reading with to",
                    measure("reading", &[("to", LEAD)]),
                    &["measure-value"],
                ),
                measure("reading", &[]),
            ),
            (
                (
                    "a measure without a name",
                    measure("measure", &[("name", "")]),
                    &["measure-without-name"],
                ),
                measure("measure", &[("name", "nn")]),
            ),
            (
                (
                    "a name over 40 characters",
                    measure("reading", &[("name", leak(&name_of(41)))]),
                    &["measure-too-long"],
                ),
                measure("reading", &[("name", leak(&name_of(40)))]),
            ),
            (
                (
                    "a definition over 200 characters",
                    measure("measure", &[("value", leak(&value_of(201)))]),
                    &["measure-too-long"],
                ),
                measure("measure", &[("value", leak(&value_of(200)))]),
            ),
            (
                (
                    "a unit over 12 characters",
                    measure("measure", &[("unit", leak(&name_of(13)))]),
                    &["measure-too-long"],
                ),
                measure("measure", &[("unit", leak(&name_of(12)))]),
            ),
            (
                (
                    "a sample of no cases",
                    measure("reading", &[("sample", "0")]),
                    &["bad-sample"],
                ),
                measure("reading", &[("sample", "1")]),
            ),
            (
                (
                    "a sample that is not whole",
                    measure("reading", &[("sample", "\"about 40\"")]),
                    &["bad-sample"],
                ),
                measure("reading", &[("sample", "\"40\"")]),
            ),
            (
                (
                    "a judged day that is not a date",
                    measure("at_least", &[("judged", "January")]),
                    &["bad-date:judged"],
                ),
                measure("at_least", &[("judged", "2027-01-31")]),
            ),
        ];
        for ((case, refused, expected), neighbour) in cases {
            let (codes, claims, _) = on_a_goal(&refused);
            assert_eq!(codes, expected, "{case}");
            assert_eq!(claims.len(), 1, "{case}");
            let (codes, claims, measures) = on_a_goal(&neighbour);
            assert_eq!(codes, Vec::<String>::new(), "{case}: the neighbour");
            assert_eq!(claims.len() + measures.len(), 2, "{case}: the neighbour");
        }
    }

    #[test]
    fn a_measure_word_on_any_document_but_a_goal_is_refused_and_a_relation_of_that_name_is_not_one()
    {
        for says in ["measure", "reading", "at_most", "at_least"] {
            let fields = measure(says, &[]);
            let judgement = judged(SLUG, &document("decision", &fields));
            let found: Vec<&str> = judgement
                .problems
                .iter()
                .map(|problem| problem.code.as_str())
                .collect();
            assert_eq!(found, ["measure-not-on-goal"], "{says}");
            assert!(judgement.claims.is_empty() && judgement.measure_claims.is_empty());
        }
        let (codes, _, _) = on_a_goal(&decided_by(&[("says", "measures")]));
        assert_eq!(codes, ["unknown-relation"]);
    }

    const STEP: &str = "organization/work/check";
    const NEXT: &str = "organization/work/pay";
    const PROCESS: &str = "organization/work/claims";

    /// The codes `fields` gives as the one claim of a document of `kind` at `slug`, in a folder
    /// that also holds a process with two steps and a goal.
    fn order_codes(kind: &str, slug: &str, fields: &[(&'static str, String)]) -> Vec<String> {
        let folder: FolderTypes = [
            (LEAD, Some(DocumentType::Role)),
            (STEP, Some(DocumentType::Work)),
            (NEXT, Some(DocumentType::Work)),
            (PROCESS, Some(DocumentType::Work)),
            (GOAL, Some(DocumentType::Goal)),
        ]
        .into_iter()
        .map(|(slug, kind)| (slug.to_string(), kind))
        .collect();
        let sources: HashMap<String, SourceText> = [(
            NOTES.to_string(),
            SourceText::Squashed(squash("the lead signs above 500")),
        )]
        .into_iter()
        .collect();
        let document = OrganizationDocument::read(document(kind, fields)).unwrap();
        judge_document(slug, &document, &folder, &sources)
            .problems
            .into_iter()
            .map(|problem| problem.code)
            .collect()
    }

    /// A written claim `says` with `to`, and `changes` applied as [`decided_by`] applies them.
    fn order(says: &str, to: &str, changes: &[(&str, &str)]) -> Vec<(&'static str, String)> {
        let mut all = vec![("says", says), ("to", to), ("basis", "written"), ("by", "")];
        all.extend_from_slice(changes);
        decided_by(&all)
    }

    /// A document's type, its slug and its one claim's fields.
    type Placed<'a> = (&'a str, &'a str, Vec<(&'static str, String)>);
    /// A case's name, the claim refused, its neighbour that passes, and the codes refused.
    type OrderCase<'a> = (&'a str, Placed<'a>, Placed<'a>, &'a [&'a str]);

    #[test]
    fn each_order_rule_has_its_own_code_beside_a_neighbour_that_passes() {
        let condition_of = |chars: usize| format!("\"{}\"", "c".repeat(chars));
        let cases: Vec<OrderCase<'_>> = vec![
            (
                "then on a goal",
                ("goal", GOAL, order("then", NEXT, &[])),
                ("work", STEP, order("then", NEXT, &[])),
                &["unknown-relation"],
            ),
            (
                "part_of on a role",
                ("role", LEAD, order("part_of", PROCESS, &[])),
                ("work", STEP, order("part_of", PROCESS, &[])),
                &["unknown-relation"],
            ),
            (
                "changes on a work",
                ("work", STEP, order("changes", NEXT, &[])),
                ("goal", GOAL, order("changes", STEP, &[])),
                &["unknown-relation"],
            ),
            (
                "then to a role",
                ("work", STEP, order("then", LEAD, &[])),
                ("work", STEP, order("then", NEXT, &[])),
                &["target-type"],
            ),
            (
                "an if on done_by",
                (
                    "work",
                    STEP,
                    order("done_by", LEAD, &[("if", "\"above 500\"")]),
                ),
                (
                    "work",
                    STEP,
                    order("then", NEXT, &[("if", "\"above 500\"")]),
                ),
                &["if-not-on-then"],
            ),
            (
                "an if on a fact",
                ("work", STEP, fact(&[("if", "\"above 500\"")])),
                ("work", STEP, fact(&[])),
                &["if-not-on-then"],
            ),
            (
                "an if over 80 characters",
                (
                    "work",
                    STEP,
                    order("then", NEXT, &[("if", leak(&condition_of(81)))]),
                ),
                (
                    "work",
                    STEP,
                    order("then", NEXT, &[("if", leak(&condition_of(80)))]),
                ),
                &["bad-if"],
            ),
            (
                "an empty if",
                ("work", STEP, order("then", NEXT, &[("if", "\"\"")])),
                ("work", STEP, order("then", NEXT, &[("if", "\"x\"")])),
                &["bad-if"],
            ),
            (
                "a then to its own document",
                ("work", STEP, order("then", STEP, &[])),
                ("work", STEP, order("then", NEXT, &[])),
                &["then-to-itself"],
            ),
            (
                "a part_of to its own document",
                ("work", PROCESS, order("part_of", PROCESS, &[])),
                ("work", STEP, order("part_of", PROCESS, &[])),
                &["part-of-itself"],
            ),
        ];
        for (case, (kind, slug, refused), (neighbour_kind, neighbour_slug, neighbour), expected) in
            cases
        {
            assert_eq!(order_codes(kind, slug, &refused), expected, "{case}");
            assert_eq!(
                order_codes(neighbour_kind, neighbour_slug, &neighbour),
                Vec::<String>::new(),
                "{case}: the neighbour"
            );
        }
    }

    #[test]
    fn a_kept_then_carries_its_condition_as_its_visible_text() {
        let text = document(
            "work",
            &order(
                "then",
                NEXT,
                &[("if", "\"  when the\u{200B} parcel   is lost \"")],
            ),
        );
        let folder: FolderTypes = [(NEXT.to_string(), Some(DocumentType::Work))]
            .into_iter()
            .collect();
        let sources: HashMap<String, SourceText> = [(
            NOTES.to_string(),
            SourceText::Squashed(squash("the lead signs above 500")),
        )]
        .into_iter()
        .collect();
        let judgement = judge_document(
            STEP,
            &OrganizationDocument::read(text).unwrap(),
            &folder,
            &sources,
        );
        assert_eq!(judgement.problems, []);
        assert_eq!(
            judgement.claims[0].condition.as_deref(),
            Some("when the parcel is lost")
        );
    }
}
