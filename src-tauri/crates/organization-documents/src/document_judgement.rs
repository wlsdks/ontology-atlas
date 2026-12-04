//! One document against the shape, given the folder's other documents and the sources its claims
//! cite. Every problem has a stable code; a claim with a problem is reported and left out of the
//! signals, and the rest of its document still counts.

use std::collections::HashMap;

use serde::Serialize;

use crate::organization_document::{ClaimsField, OrganizationDocument, RawClaim};
use crate::shape::{
    commitment_state_rank, is_date, relation, AnswerKind, Basis, DocumentType, CLAIM_KEYS,
    DOCUMENT_KEYS, DUE, ENDED, ENDED_WITHOUT_DATE, ORGANIZATION_DIR, QUOTE_MAX_CHARS,
    QUOTE_MIN_CHARS, RULED_OUT, SECTIONS, STATE,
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
    /// Its relation's row in [`crate::shape::RELATIONS`].
    pub relation: usize,
    pub says: &'static str,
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
    DocumentJudgement {
        kind: Some(kind),
        problems,
        claims,
    }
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
    let Some((relation_index, row)) = relation(kind, says) else {
        report(
            "unknown-relation".into(),
            format!("a {} cannot say {says:?}", kind.name()),
        );
        return None;
    };
    let answer_key = row.answer_key();
    let other_key = if answer_key == "to" { "value" } else { "to" };
    let answer_text = raw
        .get(answer_key)
        .filter(|value| value.is_filled())
        .and_then(|value| value.text());
    let Some(answer_text) = answer_text.filter(|_| !raw.has(other_key)) else {
        report("claim-value".into(), format!("{says} takes `{answer_key}`"));
        return None;
    };
    if let AnswerKind::Link(targets) = row.answer {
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
    if row.says == STATE && commitment_state_rank(answer_text).is_none() {
        report("bad-state".into(), answer_text.into());
    }
    let undated_end = row.says == ENDED && answer_text == ENDED_WITHOUT_DATE;
    if (row.says == DUE || row.says == ENDED) && !is_date(answer_text) && !undated_end {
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
        says: row.says,
        answer: squash(answer_text),
        is_link: matches!(row.answer, AnswerKind::Link(_)),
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
