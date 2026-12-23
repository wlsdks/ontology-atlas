//! What a person rules: which answer is how it is, so every other standing claim of the relation is
//! ruled out, or that one answer is not so. A ruled-out claim gains `ruled_out: <date>` as a line of
//! its own, and Undo removes those lines again from the claims that ruling named, and only where
//! they still carry its date.
//! Every other byte of the file stays: key order, quoting, comments, line endings, the body.

use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::frontmatter_lines::{RegionLines, only_claims_differ};
use crate::organization_document::{OrganizationDocument, RawClaim};
use crate::overview::folder_signals;
use crate::shape::{Day, RULED_OUT, type_of_document_slug};

/// Why a ruling was not made.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RulingRefusal {
    /// The slug does not name a document of an organization folder, which is all a ruling edits.
    NotAnOrganizationDocument(String),
    NoDocument(String),
    Unreadable(String),
    /// The answer is not one of the relation's standing answers.
    NotStanding {
        says: String,
        answer: String,
    },
    /// A claim is written as one inline map (`- {says: ...}`), which a line cannot be added to.
    InlineClaim(usize),
    /// The edit did not read back as only the intended change.
    EditNotExact,
}

impl std::fmt::Display for RulingRefusal {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotAnOrganizationDocument(slug) => {
                write!(formatter, "{slug} is not an organization document")
            }
            Self::NoDocument(slug) => write!(formatter, "no organization document {slug}"),
            Self::Unreadable(reason) => write!(formatter, "the document cannot be read: {reason}"),
            Self::NotStanding { says, answer } => {
                write!(formatter, "{answer:?} is not a standing answer to {says}")
            }
            Self::InlineClaim(index) => write!(
                formatter,
                "claim {} is written on one line, so a ruling cannot be added to it",
                index + 1
            ),
            Self::EditNotExact => write!(formatter, "the edit would change more than the ruling"),
        }
    }
}

/// A document's new text and the claims it changed, as places in the `claims` list, ascending;
/// none leaves the text as it was.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ruled {
    pub text: String,
    pub claims: Vec<usize>,
}

/// Rules out, on `today`, every standing claim of `says` on `slug` that gives an answer other than
/// `answer` (a link's target slug, or the literal). A second call with the same answer changes
/// nothing.
pub fn rule_out(
    folder: &FolderRead,
    slug: &str,
    says: &str,
    answer: &str,
    today: &Day,
) -> Result<Ruled, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let at = document_at(folder, slug)?;
    let standing = standing_claims(folder, at, says, today);
    let answer = crate::source_text::squash(answer);
    if !standing.iter().any(|claim| claim.answer == answer) {
        return Err(RulingRefusal::NotStanding {
            says: says.to_string(),
            answer,
        });
    }
    let others: Vec<usize> = standing
        .iter()
        .filter(|claim| claim.answer != answer)
        .map(|claim| claim.index)
        .collect();
    rule_claims_out(raw_at(folder, at), &others, today)
}

/// Rules out, on `today`, `answer` (a link's target slug, or the literal) to `says` on `slug`: every
/// standing claim that gives it, and any older claim giving the same answer that would stand again
/// once those are gone, so the answer is no longer how it is. Claims of other answers are left. Takes
/// the folder because it marks each claim there to read what then stands.
pub fn rule_answer_out(
    mut folder: FolderRead,
    slug: &str,
    says: &str,
    answer: &str,
    today: &Day,
) -> Result<Ruled, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let at = document_at(&folder, slug)?;
    let answer = crate::source_text::squash(answer);
    let mut chosen: Vec<usize> = Vec::new();
    loop {
        let giving: Vec<usize> = standing_claims(&folder, at, says, today)
            .into_iter()
            .filter(|claim| claim.answer == answer)
            .map(|claim| claim.index)
            .collect();
        if giving.is_empty() {
            break;
        }
        if let Some(read) = folder.documents.get_mut(at) {
            for claim in &mut read.judgement.claims {
                if giving.contains(&claim.index) {
                    claim.ruled_out = Some(today.to_string());
                }
            }
        }
        chosen.extend(giving);
    }
    if chosen.is_empty() {
        return Err(RulingRefusal::NotStanding {
            says: says.to_string(),
            answer,
        });
    }
    rule_claims_out(raw_at(&folder, at), &chosen, today)
}

/// Where the document `slug` is in the folder's list.
fn document_at(folder: &FolderRead, slug: &str) -> Result<usize, RulingRefusal> {
    folder
        .documents
        .iter()
        .position(|read| read.slug == slug)
        .ok_or_else(|| RulingRefusal::NoDocument(slug.to_string()))
}

/// The text of the document at `at`.
fn raw_at(folder: &FolderRead, at: usize) -> &str {
    folder
        .documents
        .get(at)
        .map_or("", |read| read.document.raw.as_str())
}

/// The claims of `says` that stand on `today` in the document at `at`.
fn standing_claims<'a>(
    folder: &'a FolderRead,
    at: usize,
    says: &str,
    today: &Day,
) -> Vec<&'a Claim> {
    let signals = folder_signals(folder, today);
    let status = signals.status.get(at).map_or_default(Vec::as_slice);
    folder
        .documents
        .get(at)
        .map_or_default(|read| read.judgement.claims.as_slice())
        .iter()
        .zip(status)
        .filter(|(claim, why)| claim.says == says && why.is_none())
        .map(|(claim, _)| claim)
        .collect()
}

/// Adds `ruled_out: <date>` as the last line of each claim at `claim_indexes` (places in the
/// `claims` list). Linear in the frontmatter's lines.
pub fn rule_claims_out(
    text: &str,
    claim_indexes: &[usize],
    date: &Day,
) -> Result<Ruled, RulingRefusal> {
    let document = read(text)?;
    let lines = RegionLines::of(&document);
    let mut insertions: Vec<(usize, String)> = Vec::new();
    let mut ruled = Vec::new();
    for index in claim_indexes {
        let Some(claim) = document.claims().get(*index) else {
            continue;
        };
        if claim.has(RULED_OUT) {
            continue;
        }
        let last = lines.last_content(claim_lines(&lines, claim, *index)?);
        let line = format!(
            "{}{RULED_OUT}: {date}{}",
            " ".repeat(claim.column),
            document.line_ending
        );
        let at = lines.end_of(last).ok_or(RulingRefusal::EditNotExact)?;
        insertions.push((at, line));
        ruled.push(*index);
    }
    ruled.sort_unstable();
    ruled.dedup();
    insertions.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    let mut edited = text.to_string();
    for (at, line) in insertions {
        if !edited.is_char_boundary(at) {
            return Err(RulingRefusal::EditNotExact);
        }
        edited.insert_str(at, &line);
    }
    check_only_rulings_changed(
        &document,
        &edited,
        |index| claim_indexes.contains(&index),
        Some(date.as_str()),
    )?;
    Ok(Ruled {
        text: edited,
        claims: ruled,
    })
}

/// The Undo of one ruling: removes the `ruled_out` line of each claim at `claim_indexes` whose
/// line still says `on`, the date that ruling wrote. A claim ruled out on another day keeps its
/// line.
pub fn restore_ruled_out(
    slug: &str,
    text: &str,
    claim_indexes: &[usize],
    on: &str,
) -> Result<Ruled, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let document = read(text)?;
    let lines = RegionLines::of(&document);
    let mut removals: Vec<std::ops::Range<usize>> = Vec::new();
    let mut restored = Vec::new();
    for (index, claim) in document.claims().iter().enumerate() {
        if !claim_indexes.contains(&index) || claim.text(RULED_OUT) != Some(on) {
            continue;
        }
        let span = claim_lines(&lines, claim, index)?;
        let key = format!("{RULED_OUT}:");
        let found = span.skip(1).find(|line| {
            lines.indent(*line) == Some(claim.column)
                && lines
                    .text(*line)
                    .is_some_and(|content| content.trim_start().starts_with(&key))
        });
        let Some(line) = found else {
            return Err(RulingRefusal::InlineClaim(index));
        };
        removals.push(lines.range(line).ok_or(RulingRefusal::EditNotExact)?);
        restored.push(index);
    }
    let mut edited = text.to_string();
    for range in removals.into_iter().rev() {
        edited.replace_range(range, "");
    }
    check_only_rulings_changed(&document, &edited, |index| restored.contains(&index), None)?;
    Ok(Ruled {
        text: edited,
        claims: restored,
    })
}

/// Refuses a slug that does not name an organization document: a ruling edits nothing else.
pub fn refuse_outside_organization(slug: &str) -> Result<(), RulingRefusal> {
    match type_of_document_slug(slug) {
        Some(_) => Ok(()),
        None => Err(RulingRefusal::NotAnOrganizationDocument(slug.to_string())),
    }
}

fn read(text: &str) -> Result<OrganizationDocument, RulingRefusal> {
    OrganizationDocument::read(text).map_err(|reason| RulingRefusal::Unreadable(reason.to_string()))
}

/// The edit reads back with the same claims, the chosen ones carrying `ruled` (or nothing), and
/// every other key and byte outside the frontmatter as they were ([`only_claims_differ`]).
fn check_only_rulings_changed(
    before: &OrganizationDocument,
    edited: &str,
    chosen: impl Fn(usize) -> bool,
    ruled: Option<&str>,
) -> Result<(), RulingRefusal> {
    let after = read(edited).map_err(|_| RulingRefusal::EditNotExact)?;
    let without_ruling = |claim: &RawClaim| {
        claim.fields.as_ref().map(|fields| {
            fields
                .iter()
                .filter(|(key, _)| key != RULED_OUT)
                .cloned()
                .collect::<Vec<_>>()
        })
    };
    let same_claims = before.claims().len() == after.claims().len()
        && before
            .claims()
            .iter()
            .zip(after.claims())
            .enumerate()
            .all(|(index, (old, new))| {
                let expected = match ruled {
                    Some(date) if chosen(index) && !old.has(RULED_OUT) => Some(date),
                    None if chosen(index) => None,
                    _ => old.text(RULED_OUT),
                };
                without_ruling(old) == without_ruling(new) && new.text(RULED_OUT) == expected
            });
    if same_claims && only_claims_differ(before, &after) {
        Ok(())
    } else {
        Err(RulingRefusal::EditNotExact)
    }
}

/// The lines a block claim occupies ([`RegionLines::item_lines`]). A claim written as one
/// inline map (`- {says: ...}`) is refused: a ruling puts a key line inside it.
fn claim_lines(
    lines: &RegionLines<'_>,
    claim: &RawClaim,
    index: usize,
) -> Result<std::ops::Range<usize>, RulingRefusal> {
    let first = lines.text(claim.line).ok_or(RulingRefusal::EditNotExact)?;
    if first.chars().nth(claim.column) == Some('{') {
        return Err(RulingRefusal::InlineClaim(index));
    }
    Ok(lines.item_lines(claim.line, claim.column))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shape::day;

    const SLUG: &str = "organization/decisions/refund-threshold";

    /// A hand-edited file: comments, quoting styles, CRLF line ends and a comment after a claim.
    const HAND_EDITED: &str = "---\r\ntype: decision # the kind of thing\r\ntitle: 'Refund threshold'\r\nsummary: \"Who approves, and above what.\"\r\nclaims:\r\n  # the manual\r\n  - says: threshold\r\n    value: '300'\r\n    basis: written\r\n    when: 2025-06-01\r\n    source: sources/manual.md\r\n    quote: \"above 300 needs approval\" # copied\r\n    # end of the manual's claim\r\n\r\n  - says: threshold\r\n    value: \"700\"\r\n    basis: seen\r\n    when: 2026-11-20\r\n    source: sources/manual.md\r\n    quote: 'now 700'\r\n  - says: decided_by\r\n    to: organization/roles/lead\r\n    basis: seen\r\n    when: 2026-11-20\r\n    source: sources/manual.md\r\n    quote: now 700\r\n---\r\n\r\n## Summary\r\nText.\r\n\r\n## Open questions\r\n\r\n## My reading\r\nMine.\r\n";

    #[test]
    fn ruling_a_claim_out_adds_one_line_and_restoring_gives_back_the_same_bytes() {
        let ruled = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-25")).unwrap();
        assert_eq!(ruled.claims, [0]);
        let expected = HAND_EDITED.replace(
            "    quote: \"above 300 needs approval\" # copied\r\n",
            "    quote: \"above 300 needs approval\" # copied\r\n    ruled_out: 2026-11-25\r\n",
        );
        assert_eq!(ruled.text, expected);
        let restored = restore_ruled_out(SLUG, &ruled.text, &ruled.claims, "2026-11-25").unwrap();
        assert_eq!(restored.claims, [0]);
        assert_eq!(restored.text, HAND_EDITED);
    }

    #[test]
    fn ruling_the_last_claim_inserts_before_the_closing_fence() {
        let ruled = rule_claims_out(HAND_EDITED, &[2], &day("2026-11-25")).unwrap();
        assert!(
            ruled
                .text
                .contains("    quote: now 700\r\n    ruled_out: 2026-11-25\r\n---\r\n")
        );
        assert_eq!(
            restore_ruled_out(SLUG, &ruled.text, &[2], "2026-11-25")
                .unwrap()
                .text,
            HAND_EDITED
        );
    }

    #[test]
    fn a_claim_already_ruled_out_or_a_relation_with_no_ruling_changes_nothing() {
        let ruled = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-25")).unwrap();
        let again = rule_claims_out(&ruled.text, &[0], &day("2026-11-26")).unwrap();
        assert_eq!(
            (again.claims.as_slice(), again.text.as_str()),
            (&[][..], ruled.text.as_str())
        );
        let none = restore_ruled_out(SLUG, HAND_EDITED, &[0, 1], "2026-11-25").unwrap();
        assert_eq!(
            (none.claims.as_slice(), none.text.as_str()),
            (&[][..], HAND_EDITED)
        );
    }

    #[test]
    fn undo_restores_only_the_claims_its_ruling_named_and_only_on_its_date() {
        let day_one = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-21")).unwrap();
        let day_five = rule_claims_out(&day_one.text, &[0, 1], &day("2026-11-25")).unwrap();
        assert_eq!(day_five.claims, [1]);
        let undone =
            restore_ruled_out(SLUG, &day_five.text, &day_five.claims, "2026-11-25").unwrap();
        assert_eq!(undone.claims, [1]);
        assert_eq!(undone.text, day_one.text);
        let wrong_day = restore_ruled_out(SLUG, &day_five.text, &[0, 1], "2026-11-24").unwrap();
        assert_eq!(wrong_day.text, day_five.text);
    }

    /// The read-back compares every key but `claims` with its value, as a hand-written claim's
    /// does: an edit that keeps the number of keys but changes one is not only a ruling.
    #[test]
    fn a_ruling_edit_that_changes_another_key_is_not_exact() {
        let before = read(HAND_EDITED).unwrap();
        let ruled = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-25"))
            .unwrap()
            .text;
        assert_eq!(
            check_only_rulings_changed(&before, &ruled, |index| index == 0, Some("2026-11-25")),
            Ok(())
        );
        let retitled = ruled.replace("title: 'Refund threshold'", "title: 'Refund limit'");
        assert_eq!(
            check_only_rulings_changed(&before, &retitled, |index| index == 0, Some("2026-11-25")),
            Err(RulingRefusal::EditNotExact)
        );
    }

    #[test]
    fn an_inline_claim_is_refused_rather_than_rewritten() {
        let inline = "---\ntype: decision\ntitle: T\nsummary: S\nclaims:\n  - {says: threshold, value: 1, basis: seen, when: 2026-11-20, source: sources/a.md, quote: x}\n---\n";
        assert_eq!(
            rule_claims_out(inline, &[0], &day("2026-11-25")),
            Err(RulingRefusal::InlineClaim(0))
        );
    }

    #[test]
    fn a_slug_outside_an_organization_folder_is_neither_ruled_nor_restored() {
        let ruled = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-25"))
            .unwrap()
            .text;
        for slug in [
            "capabilities/x",
            "organization/_log",
            "organization/people/dana",
        ] {
            let refusal = RulingRefusal::NotAnOrganizationDocument(slug.to_string());
            assert_eq!(
                restore_ruled_out(slug, &ruled, &[0], "2026-11-25"),
                Err(refusal.clone())
            );
            let folder = FolderRead::default();
            assert_eq!(
                rule_out(&folder, slug, "threshold", "700", &day("2026-11-25")),
                Err(refusal)
            );
        }
    }

    #[test]
    fn ruling_a_fact_by_its_shown_name_rules_out_only_its_other_values() {
        let fact = |name: &str, value: &str| {
            format!(
                "  - says: fact\n    name: {name}\n    value: \"{value}\"\n    basis: seen\n    when: 2026-11-20\n    source: sources/manual.md\n    quote: \"{value} a month\"\n"
            )
        };
        let text = format!(
            "---\ntype: work\ntitle: Claims\nsummary: S.\nclaims:\n{}{}{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
            fact("Monthly claims", "3,000"),
            fact("monthly  claims", "3,500"),
            fact("monthly claims paid", "2,900"),
        );
        let slug = "organization/work/claims";
        let read = vec![(
            slug.to_string(),
            OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
        )];
        let folder = crate::folder_read::judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, crate::source_text::SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            std::collections::BTreeSet::new(),
        );
        let ruled = rule_out(
            &folder,
            slug,
            "fact:Monthly claims",
            "3,500",
            &day("2026-11-25"),
        )
        .unwrap();
        assert_eq!(ruled.claims, [0]);
        assert!(matches!(
            rule_out(&folder, slug, "fact", "3,500", &day("2026-11-25")),
            Err(RulingRefusal::NotStanding { .. })
        ));
    }

    #[test]
    fn a_ruling_on_a_relation_and_one_on_a_fact_named_after_it_touch_only_their_own_claims() {
        let claim = |says: &str, answer: &str, when: &str| {
            let (key, extra) = match says.strip_prefix("fact:") {
                Some(name) => ("value", format!("    name: {name}\n")),
                None => ("to", String::new()),
            };
            let says = if extra.is_empty() { says } else { "fact" };
            format!(
                "  - says: {says}\n{extra}    {key}: \"{answer}\"\n    basis: seen\n    when: {when}\n    source: sources/manual.md\n    quote: \"seen on {when}\"\n"
            )
        };
        let role = "---\ntype: role\ntitle: R\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
        let decision = format!(
            "---\ntype: decision\ntitle: D\nsummary: S.\nclaims:\n{}{}{}{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
            claim("decided_by", "organization/roles/a", "2026-11-01"),
            claim("decided_by", "organization/roles/b", "2026-11-02"),
            claim("fact:decided_by", "organization/roles/a", "2026-11-01"),
            claim("fact:decided_by", "someone else", "2026-11-02"),
        );
        let slug = "organization/decisions/d";
        let read = [
            ("organization/roles/a", role.to_string()),
            ("organization/roles/b", role.to_string()),
            (slug, decision),
        ]
        .into_iter()
        .map(|(slug, text)| {
            (
                slug.to_string(),
                OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
            )
        })
        .collect();
        let folder = crate::folder_read::judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, crate::source_text::SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            std::collections::BTreeSet::new(),
        );
        let on_relation = rule_out(
            &folder,
            slug,
            "decided_by",
            "organization/roles/a",
            &day("2026-11-25"),
        );
        assert_eq!(on_relation.unwrap().claims, [1]);
        let on_fact = rule_out(
            &folder,
            slug,
            "fact:decided_by",
            "organization/roles/a",
            &day("2026-11-25"),
        );
        assert_eq!(on_fact.unwrap().claims, [3]);
    }

    /// A folder of one document `slug` whose claims are `claims`, its sources not readable here.
    fn folder_of(slug: &str, kind: &str, claims: &str) -> FolderRead {
        let text = format!(
            "---\ntype: {kind}\ntitle: T\nsummary: S.\nclaims:\n{claims}---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
        );
        crate::folder_read::judge_folder(
            vec![(
                slug.to_string(),
                OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
            )],
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, crate::source_text::SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            std::collections::BTreeSet::new(),
        )
    }

    fn threshold(value: &str, when: &str, since: &str) -> String {
        format!(
            "  - says: threshold\n    value: \"{value}\"\n    basis: seen\n    when: {when}\n{since}    source: sources/manual.md\n    quote: \"{value} on {when}\"\n"
        )
    }

    const THRESHOLD: &str = "organization/decisions/threshold";

    #[test]
    fn an_answer_ruled_out_takes_every_standing_claim_that_gives_it_and_no_other() {
        let claims = [
            threshold("300", "2026-11-01", ""),
            threshold("700", "2026-11-02", ""),
            threshold("300", "2026-11-03", ""),
        ]
        .concat();
        let folder = folder_of(THRESHOLD, "decision", &claims);
        let on = day("2026-11-25");
        let ruled = rule_answer_out(folder.clone(), THRESHOLD, "threshold", "300", &on).unwrap();
        assert_eq!(ruled.claims, [0, 2]);
        let alone = folder_of(THRESHOLD, "decision", &threshold("300", "2026-11-01", ""));
        assert_eq!(
            rule_answer_out(alone, THRESHOLD, "threshold", "300", &on)
                .unwrap()
                .claims,
            [0]
        );
        for (says, answer) in [
            ("threshold", "900"),
            ("threshold", ""),
            ("decided_by", "300"),
        ] {
            assert!(
                matches!(
                    rule_answer_out(folder.clone(), THRESHOLD, says, answer, &on),
                    Err(RulingRefusal::NotStanding { .. })
                ),
                "{says} {answer:?}"
            );
        }
    }

    /// The older claim was replaced by the newer one, so it would stand again with the same answer.
    #[test]
    fn an_older_claim_of_the_same_answer_does_not_stand_again_once_the_newer_is_ruled_out() {
        let on = day("2026-11-25");
        let newer = threshold("300", "2026-11-20", "    since: 2026-11-10\n");
        for (older, claims) in [("300", vec![0, 1]), ("200", vec![1])] {
            let text = threshold(older, "2025-06-01", "") + &newer;
            let folder = folder_of(THRESHOLD, "decision", &text);
            let ruled = rule_answer_out(folder, THRESHOLD, "threshold", "300", &on);
            assert_eq!(ruled.unwrap().claims, claims, "older {older}");
        }
    }
}
