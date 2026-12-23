//! What a person rules: which answer is how it is, so every other standing claim of the relation is
//! ruled out, or that one answer is not so. A ruled-out claim gains `ruled_out: <date>` as a line of
//! its own, and Undo removes those lines again from the claims that ruling named, wherever they now
//! stand in the list, or changes nothing when one of them is no longer as the ruling left it.
//! Every other byte of the file stays: key order, quoting, comments, line endings, the body.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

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
    /// The claims that give the answer, or what would stand without them, are no longer what the
    /// person was shown or asked: the document's slug.
    ChangedSinceAsked(String),
    /// A claim the ruling marked is no longer there, once, as it was marked: the document's slug.
    ChangedSinceRuled(String),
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
            Self::ChangedSinceAsked(slug) => {
                write!(
                    formatter,
                    "{slug} is not as it was when the ruling was asked"
                )
            }
            Self::ChangedSinceRuled(slug) => {
                write!(
                    formatter,
                    "{slug} no longer holds the ruling as it was written"
                )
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
    /// What identifies each of `claims`, in the same order ([`RawClaim::identity`]).
    pub ids: Vec<String>,
}

/// What saying an answer is not so would do: what the question tells the person, and what the
/// ruling then has to find unchanged.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleOutAsk {
    /// What identifies each claim that would be marked, in the document's order.
    pub claims: Vec<String>,
    /// The other answers that do not stand now and would: the target's title for a link, the
    /// literal otherwise.
    pub stands_again: Vec<String>,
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

/// What [`rule_answer_out`] would do with `answer` (a link's target slug, or the literal) to `says`
/// on `slug`. `shown` identifies the claims giving the answer that the person sees, those already
/// ruled out apart; any other set is refused, so nobody is asked about a claim they were not shown.
pub fn ask_rule_out(
    mut folder: FolderRead,
    slug: &str,
    says: &str,
    answer: &str,
    shown: &[String],
    today: &Day,
) -> Result<RuleOutAsk, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let at = document_at(&folder, slug)?;
    let answer = crate::source_text::squash(answer);
    let mut held: Vec<&str> = claims_at(&folder, at)
        .iter()
        .filter(|claim| claim.says == says && claim.answer == answer && claim.ruled_out.is_none())
        .map(|claim| claim.id.as_str())
        .collect();
    let mut shown: Vec<&str> = shown.iter().map(String::as_str).collect();
    held.sort_unstable();
    shown.sort_unstable();
    let as_shown = held == shown;
    let (_, ask) = plan_rule_out(&mut folder, at, says, answer, today)?;
    if as_shown {
        Ok(ask)
    } else {
        Err(RulingRefusal::ChangedSinceAsked(slug.to_string()))
    }
}

/// Rules out, on `today`, `answer` (a link's target slug, or the literal) to `says` on `slug`: every
/// standing claim that gives it, and any older claim giving the same answer that would stand again
/// once those are gone, so the answer is no longer how it is. Claims of other answers are left. It
/// does exactly what `asked` ([`ask_rule_out`]) told the person, or nothing.
pub fn rule_answer_out(
    mut folder: FolderRead,
    slug: &str,
    says: &str,
    answer: &str,
    asked: &RuleOutAsk,
    today: &Day,
) -> Result<Ruled, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let at = document_at(&folder, slug)?;
    let answer = crate::source_text::squash(answer);
    let (chosen, ask) = plan_rule_out(&mut folder, at, says, answer, today)?;
    if ask != *asked {
        return Err(RulingRefusal::ChangedSinceAsked(slug.to_string()));
    }
    rule_claims_out(raw_at(&folder, at), &chosen, today)
}

/// The claims that ruling `answer` out marks, as places in the list and as [`RuleOutAsk`]. Marks
/// each one in `folder`, never in its text, to read what then stands.
fn plan_rule_out(
    folder: &mut FolderRead,
    at: usize,
    says: &str,
    answer: String,
    today: &Day,
) -> Result<(Vec<usize>, RuleOutAsk), RulingRefusal> {
    let mut standing = standing_claims(folder, at, says, today);
    let stood: BTreeSet<String> = standing.iter().map(|claim| claim.answer.clone()).collect();
    let mut chosen: Vec<usize> = Vec::new();
    let stands_again = loop {
        let giving: Vec<usize> = standing
            .iter()
            .filter(|claim| claim.answer == answer)
            .map(|claim| claim.index)
            .collect();
        if giving.is_empty() {
            let mut again: Vec<String> = Vec::new();
            for claim in &standing {
                if stood.contains(&claim.answer) {
                    continue;
                }
                let named = if claim.is_link {
                    folder.title_of(&claim.answer).to_string()
                } else {
                    claim.answer.clone()
                };
                if !again.contains(&named) {
                    again.push(named);
                }
            }
            break again;
        }
        if let Some(read) = folder.documents.get_mut(at) {
            for claim in &mut read.judgement.claims {
                if giving.contains(&claim.index) {
                    claim.ruled_out = Some(today.to_string());
                }
            }
        }
        chosen.extend(giving);
        standing = standing_claims(folder, at, says, today);
    };
    if chosen.is_empty() {
        return Err(RulingRefusal::NotStanding {
            says: says.to_string(),
            answer,
        });
    }
    chosen.sort_unstable();
    let claims = claims_at(folder, at)
        .iter()
        .filter(|claim| chosen.binary_search(&claim.index).is_ok())
        .map(|claim| claim.id.clone())
        .collect();
    Ok((
        chosen,
        RuleOutAsk {
            claims,
            stands_again,
        },
    ))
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

/// The claims of the document at `at`.
fn claims_at(folder: &FolderRead, at: usize) -> &[Claim] {
    folder
        .documents
        .get(at)
        .map_or_default(|read| read.judgement.claims.as_slice())
}

/// The claims of `says` that stand on `today` in the document at `at`.
fn standing_claims(folder: &FolderRead, at: usize, says: &str, today: &Day) -> Vec<Claim> {
    let signals = folder_signals(folder, today);
    let status = signals.status.get(at).map_or_default(Vec::as_slice);
    claims_at(folder, at)
        .iter()
        .zip(status)
        .filter(|(claim, why)| claim.says == says && why.is_none())
        .map(|(claim, _)| claim.clone())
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
        ids: identities(&document, &ruled),
        claims: ruled,
    })
}

/// What identifies each of the claims at `places`, in that order.
fn identities(document: &OrganizationDocument, places: &[usize]) -> Vec<String> {
    places
        .iter()
        .filter_map(|place| document.claims().get(*place))
        .map(RawClaim::identity)
        .collect()
}

/// The Undo of one ruling: removes the `ruled_out` line of each claim `ids` identify, wherever it
/// now stands in the list, that says `on`, the date the ruling wrote. All of them or none: a claim
/// that is gone, edited, restored or ruled out on another day, or that two claims now answer to,
/// refuses the whole Undo.
pub fn restore_ruled_out(
    slug: &str,
    text: &str,
    ids: &[String],
    on: &str,
) -> Result<Ruled, RulingRefusal> {
    refuse_outside_organization(slug)?;
    let document = read(text)?;
    let restored: Vec<usize> = document
        .claims()
        .iter()
        .enumerate()
        .filter(|(_, claim)| claim.text(RULED_OUT) == Some(on) && ids.contains(&claim.identity()))
        .map(|(index, _)| index)
        .collect();
    // Claims written the same share an identity: a ruling that marked both finds both.
    let found = identities(&document, &restored);
    let (mut left, mut now) = (ids.to_vec(), found.clone());
    left.sort_unstable();
    now.sort_unstable();
    if left != now {
        return Err(RulingRefusal::ChangedSinceRuled(slug.to_string()));
    }
    let lines = RegionLines::of(&document);
    let key = format!("{RULED_OUT}:");
    let mut removals: Vec<std::ops::Range<usize>> = Vec::new();
    for index in &restored {
        let Some(claim) = document.claims().get(*index) else {
            continue;
        };
        let line = claim_lines(&lines, claim, *index)?
            .skip(1)
            .find(|line| {
                lines.indent(*line) == Some(claim.column)
                    && lines
                        .text(*line)
                        .is_some_and(|content| content.trim_start().starts_with(&key))
            })
            .ok_or(RulingRefusal::InlineClaim(*index))?;
        removals.push(lines.range(line).ok_or(RulingRefusal::EditNotExact)?);
    }
    let mut edited = text.to_string();
    for range in removals.into_iter().rev() {
        edited.replace_range(range, "");
    }
    check_only_rulings_changed(&document, &edited, |index| restored.contains(&index), None)?;
    Ok(Ruled {
        text: edited,
        claims: restored,
        ids: found,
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
        let restored = restore_ruled_out(SLUG, &ruled.text, &ruled.ids, "2026-11-25").unwrap();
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
            restore_ruled_out(SLUG, &ruled.text, &ruled.ids, "2026-11-25")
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
        assert_eq!(
            restore_ruled_out(SLUG, HAND_EDITED, &ruled.ids, "2026-11-25"),
            Err(RulingRefusal::ChangedSinceRuled(SLUG.to_string()))
        );
    }

    #[test]
    fn undo_restores_only_the_claims_its_ruling_named_and_only_on_its_date() {
        let day_one = rule_claims_out(HAND_EDITED, &[0], &day("2026-11-21")).unwrap();
        let day_five = rule_claims_out(&day_one.text, &[0, 1], &day("2026-11-25")).unwrap();
        assert_eq!(day_five.claims, [1]);
        let undone = restore_ruled_out(SLUG, &day_five.text, &day_five.ids, "2026-11-25").unwrap();
        assert_eq!(undone.claims, [1]);
        assert_eq!(undone.text, day_one.text);
        // One of the two was ruled out on another day: neither comes back.
        let both = [day_one.ids, day_five.ids].concat();
        for on in ["2026-11-24", "2026-11-25"] {
            assert_eq!(
                restore_ruled_out(SLUG, &day_five.text, &both, on),
                Err(RulingRefusal::ChangedSinceRuled(SLUG.to_string()))
            );
        }
    }

    /// 300 is ruled out, then 700 the same day; Undo of the second must never bring 300 back.
    #[test]
    fn undo_finds_its_claim_after_another_was_written_above_it() {
        let on = day("2026-11-25");
        let three_hundred = rule_claims_out(HAND_EDITED, &[0], &on).unwrap();
        let seven_hundred = rule_claims_out(&three_hundred.text, &[1], &on).unwrap();
        let above = "claims:\r\n  - says: threshold\r\n    value: 900\r\n    basis: seen\r\n    when: 2026-11-24\r\n    source: sources/manual.md\r\n    quote: 'now 900'\r\n";
        let grown = |text: &str| {
            text.replace("claims:\r\n", above)
                .replace("title: 'Refund threshold'", "title: 'Refund limit'")
        };
        let undone = restore_ruled_out(
            SLUG,
            &grown(&seven_hundred.text),
            &seven_hundred.ids,
            "2026-11-25",
        )
        .unwrap();
        assert_eq!(undone.claims, [2]);
        assert_eq!(undone.text, grown(&three_hundred.text));
    }

    #[test]
    fn undo_restores_nothing_when_one_of_its_claims_is_not_as_it_was_marked() {
        let ruled = rule_claims_out(HAND_EDITED, &[0, 1], &day("2026-11-25")).unwrap();
        let second = "  - says: threshold\r\n    value: \"700\"\r\n    basis: seen\r\n    when: 2026-11-20\r\n    source: sources/manual.md\r\n    quote: 'now 700'\r\n    ruled_out: 2026-11-25\r\n";
        for changed in [
            ruled.text.replace("now 700'", "now about 700'"),
            ruled.text.replace(second, ""),
            ruled.text.replace(second, &second.repeat(2)),
            ruled
                .text
                .replace("now 700'\r\n    ruled_out: 2026-11-25", "now 700'"),
        ] {
            assert_ne!(changed, ruled.text);
            assert_eq!(
                restore_ruled_out(SLUG, &changed, &ruled.ids, "2026-11-25"),
                Err(RulingRefusal::ChangedSinceRuled(SLUG.to_string()))
            );
        }
    }

    #[test]
    fn two_claims_written_the_same_are_both_marked_and_both_restored() {
        let on = day("2026-11-25");
        let claims = threshold("300", "2026-11-01", "").repeat(2);
        let folder = folder_of(THRESHOLD, "decision", &claims);
        let text = folder.documents[0].document.raw.clone();
        let ruled = rule_as_asked(&folder, "300", &on).unwrap();
        assert_eq!(ruled.claims, [0, 1]);
        let undone = restore_ruled_out(THRESHOLD, &ruled.text, &ruled.ids, "2026-11-25").unwrap();
        assert_eq!(undone.text, text);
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
                restore_ruled_out(slug, &ruled, &[], "2026-11-25"),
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

    /// The claims that give `answer` and are not ruled out, as the overview shows them.
    fn shown(folder: &FolderRead, answer: &str, on: &Day) -> Vec<String> {
        crate::overview::overview(folder, on).documents[0]
            .relations
            .iter()
            .filter(|relation| relation.says == "threshold")
            .flat_map(|relation| &relation.answers)
            .find(|given| given.answer == answer)
            .map_or_default(|given| given.claim_ids.clone())
    }

    fn ask(folder: &FolderRead, answer: &str, on: &Day) -> Result<RuleOutAsk, RulingRefusal> {
        let shown = shown(folder, answer, on);
        ask_rule_out(folder.clone(), THRESHOLD, "threshold", answer, &shown, on)
    }

    /// Asks as the panel does and then rules out what it was told.
    fn rule_as_asked(folder: &FolderRead, answer: &str, on: &Day) -> Result<Ruled, RulingRefusal> {
        let asked = ask(folder, answer, on)?;
        rule_answer_out(folder.clone(), THRESHOLD, "threshold", answer, &asked, on)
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
        let ruled = rule_as_asked(&folder, "300", &on).unwrap();
        assert_eq!(ruled.claims, [0, 2]);
        let alone = folder_of(THRESHOLD, "decision", &threshold("300", "2026-11-01", ""));
        assert_eq!(rule_as_asked(&alone, "300", &on).unwrap().claims, [0]);
        for (says, answer) in [
            ("threshold", "900"),
            ("threshold", ""),
            ("decided_by", "300"),
        ] {
            assert!(
                matches!(
                    ask_rule_out(folder.clone(), THRESHOLD, says, answer, &[], &on),
                    Err(RulingRefusal::NotStanding { .. })
                ),
                "{says} {answer:?}"
            );
            let asked = RuleOutAsk::default();
            assert!(
                matches!(
                    rule_answer_out(folder.clone(), THRESHOLD, says, answer, &asked, &on),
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
        for (older, claims, again) in [("300", vec![0, 1], vec![]), ("200", vec![1], vec!["200"])] {
            let text = threshold(older, "2025-06-01", "") + &newer;
            let folder = folder_of(THRESHOLD, "decision", &text);
            let asked = ask(&folder, "300", &on).unwrap();
            assert_eq!(asked.claims.len(), claims.len(), "older {older}");
            assert_eq!(asked.stands_again, again, "older {older}");
            let ruled = rule_as_asked(&folder, "300", &on).unwrap();
            assert_eq!(ruled.claims, claims, "older {older}");
            assert_eq!(ruled.ids, asked.claims, "older {older}");
        }
    }

    #[test]
    fn an_answer_is_ruled_out_only_as_it_was_shown_and_asked() {
        let on = day("2026-11-25");
        let first = threshold("300", "2026-11-01", "");
        let seen = folder_of(THRESHOLD, "decision", &first);
        let changed = RulingRefusal::ChangedSinceAsked(THRESHOLD.to_string());
        let asked = ask(&seen, "300", &on).unwrap();
        // The same answer from a source the person never saw.
        let grown = threshold("300", "2026-11-20", "") + &first;
        let now = folder_of(THRESHOLD, "decision", &grown);
        let was_shown = shown(&seen, "300", &on);
        assert_eq!(
            ask_rule_out(now.clone(), THRESHOLD, "threshold", "300", &was_shown, &on),
            Err(changed.clone())
        );
        assert_eq!(
            rule_answer_out(now, THRESHOLD, "threshold", "300", &asked, &on),
            Err(changed.clone())
        );
        // The question named no answer that would stand again, and now one would.
        let since = threshold("300", "2026-11-20", "    since: 2026-11-10\n");
        let alone = folder_of(THRESHOLD, "decision", &since);
        let asked = ask(&alone, "300", &on).unwrap();
        let older = threshold("200", "2025-06-01", "") + &since;
        let now = folder_of(THRESHOLD, "decision", &older);
        assert_eq!(
            rule_answer_out(now, THRESHOLD, "threshold", "300", &asked, &on),
            Err(changed)
        );
        // Another answer written beside it changes nothing the question said.
        let beside = first + &threshold("700", "2026-11-02", "");
        let now = folder_of(THRESHOLD, "decision", &beside);
        let asked = ask(&seen, "300", &on).unwrap();
        let ruled = rule_answer_out(now, THRESHOLD, "threshold", "300", &asked, &on);
        assert_eq!(ruled.unwrap().claims, [0]);
    }
}
