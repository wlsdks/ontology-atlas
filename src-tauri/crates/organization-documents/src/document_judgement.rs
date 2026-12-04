//! One document against the shape, given the folder's other documents and the sources its claims
//! cite. Every problem has a stable code; a claim with a problem is reported and left out of the
//! signals, and the rest of its document still counts.

use std::collections::HashMap;

use serde::Serialize;

use crate::organization_document::{ClaimsField, OrganizationDocument, RawClaim};
use crate::shape::{
    commitment_state_rank, fact_name, fact_name_key, fact_says, is_date, relation, visible_text,
    AnswerKind, Basis, DocumentType, CLAIM_KEYS, DOCUMENT_KEYS, DUE, ENDED, ENDED_WITHOUT_DATE,
    FACT, FACT_NAME_MAX_CHARS, FACT_NAME_MIN_CHARS, FACT_VALUE_MAX_CHARS, ORGANIZATION_DIR,
    QUOTE_MAX_CHARS, QUOTE_MIN_CHARS, RELATIONS, RULED_OUT, SECTIONS, STATE,
};
use crate::source_text::{squash, SourceText};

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

/// A claim that passed every check.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Claim {
    /// Its place in the document's `claims` list, from 0.
    pub index: usize,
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

/// What the judge found in one document.
#[derive(Debug, Clone, Default)]
pub struct DocumentJudgement {
    /// `None` when the type is not one of the seven.
    pub kind: Option<DocumentType>,
    pub problems: Vec<Problem>,
    pub claims: Vec<Claim>,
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
            claims: Vec::new(),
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
        if !document.get(key).is_some_and(|value| value.is_filled()) {
            problems.push(Problem::new(slug, format!("missing-field:{key}"), ""));
        }
    }
    match document.claims {
        ClaimsField::Absent => problems.push(Problem::new(slug, "missing-field:claims", "")),
        ClaimsField::NotAList => {
            problems.push(Problem::new(slug, "claim-shape", "claims is not a list"))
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
    for (index, raw) in document.claims().iter().enumerate() {
        let location = format!("{slug} claim {}", index + 1);
        let before = problems.len();
        let claim = judge_claim(&location, index, kind, raw, folder, sources, &mut problems);
        if let Some(claim) = claim.filter(|_| problems.len() == before) {
            claims.push(claim);
        }
    }
    name_facts(&mut claims);
    DocumentJudgement {
        kind: Some(kind),
        problems,
        claims,
    }
}

/// Gives each kept fact its place after the table's relations, one per name in the order first
/// written, and the name written first as its `says`.
fn name_facts(claims: &mut [Claim]) {
    let mut names: Vec<(String, String)> = Vec::new();
    for claim in claims.iter_mut().filter(|claim| claim.is_fact()) {
        let key = fact_name_key(fact_name(&claim.says).unwrap_or_default());
        let at = match names.iter().position(|(held, _)| *held == key) {
            Some(at) => at,
            None => {
                names.push((key, claim.says.clone()));
                names.len() - 1
            }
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

fn judge_claim(
    location: &str,
    index: usize,
    kind: DocumentType,
    raw: &RawClaim,
    folder: &FolderTypes,
    sources: &HashMap<String, SourceText>,
    problems: &mut Vec<Problem>,
) -> Option<Claim> {
    let mut report =
        |code: String, detail: String| problems.push(Problem::new(location, code, detail));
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
    let table_row = relation(kind, says);
    if !is_fact && table_row.is_none() {
        report(
            "unknown-relation".into(),
            format!("a {} cannot say {says:?}", kind.name()),
        );
        return None;
    }
    if !is_fact && raw.has("name") {
        report("name-not-on-fact".into(), format!("{says} takes no name"));
    }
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
        report("claim-value".into(), format!("{says} takes `{answer_key}`"));
        return None;
    };
    let (relation_index, says) = match table_row {
        Some((index, row)) => (index, row.says.to_string()),
        None => (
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
    }
    let owned = |key: &str| raw.text(key).map(str::to_string);
    Some(Claim {
        index,
        relation: relation_index,
        says,
        answer: if is_fact {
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
    })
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
}
