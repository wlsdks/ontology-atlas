//! What a script says about the folder, from the judged claims and a `today` the caller passes:
//! which claims still stand, and the five lists (accounts differ, paper out of date, secondhand,
//! not known yet, past due). Each rule is stated once, in the function named for it.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::Serialize;

use crate::document_judgement::Claim;
use crate::shape::{
    Basis, DUE, Day, DocumentType, ENDED, ENDED_WITHOUT_DATE, HELD_BY, IN, STANCES, STATE,
    commitment_state_rank, is_closed_state, relation,
};

/// Why a claim no longer stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Retired {
    /// A person ruled it out.
    RuledOut,
    /// A later claim with `since`, or a later commitment state.
    Replaced,
    /// It names a unit or role that ended.
    Ended,
    /// It carries `until` on or before today.
    History,
    /// Its speaker said something newer.
    OlderWord,
}

/// What the signals read of one document.
pub struct SignalDocument<'a> {
    pub slug: &'a str,
    pub kind: Option<DocumentType>,
    pub claims: &'a [Claim],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AccountsDiffer {
    pub slug: String,
    pub says: String,
    /// The bases on the two sides of each pair of differing answers, `written-said` and so on.
    pub between: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PaperOutOfDate {
    pub slug: String,
    pub says: String,
    pub paper: String,
    pub now: Vec<String>,
    pub why: Retired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Secondhand {
    pub slug: String,
    pub says: String,
    pub about: String,
    pub said_by: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotKnown {
    pub slug: String,
    pub missing: String,
    /// The answers that stopped standing because what they named ended.
    pub last_answer_ended: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PastDue {
    pub slug: String,
    pub due: String,
    pub state: Option<String>,
}

/// The signals of a folder. `status[d][c]` is `None` when claim `c` of document `d` stands.
#[derive(Debug, Clone, Default)]
pub struct Signals {
    pub status: Vec<Vec<Option<Retired>>>,
    pub accounts_differ: Vec<AccountsDiffer>,
    pub paper_out_of_date: Vec<PaperOutOfDate>,
    pub secondhand: Vec<Secondhand>,
    pub not_known: Vec<NotKnown>,
    pub past_due: Vec<PastDue>,
}

/// Dates are `YYYY-MM-DD`, so text order is date order; an end with no date sorts before every day.
const BEFORE_EVERY_DAY: &str = "0000-00-00";

/// The day each unit or role ended, the earliest any claim not ruled out gives.
fn ended_on<'a>(documents: &[SignalDocument<'a>]) -> HashMap<&'a str, &'a str> {
    let mut ended: HashMap<&str, &str> = HashMap::new();
    for document in documents {
        for claim in document.claims.iter().filter(|claim| claim.says == ENDED) {
            if claim.ruled_out.is_some() {
                continue;
            }
            let day = if claim.answer == ENDED_WITHOUT_DATE {
                BEFORE_EVERY_DAY
            } else {
                claim.answer.as_str()
            };
            let held = ended.entry(document.slug).or_insert(day);
            if day < *held {
                *held = day;
            }
        }
    }
    ended
}

/// The roles with exactly one standing `held_by` answer: a speaker who is one known person. Read
/// without the newest-word rule, which itself asks this of each speaker.
fn roles_with_one_holder<'a>(
    documents: &[SignalDocument<'a>],
    ended: &HashMap<&str, &str>,
    today: &Day,
) -> HashSet<&'a str> {
    documents
        .iter()
        .filter(|document| document.kind == Some(DocumentType::Role))
        .filter(|document| {
            let Some((held_by, _)) = relation(DocumentType::Role, HELD_BY) else {
                return false;
            };
            let claims: Vec<&Claim> = document
                .claims
                .iter()
                .filter(|claim| claim.relation == held_by)
                .collect();
            let status = standing_of(&claims, true, ended, today.as_str(), &HashSet::new());
            let holders: BTreeSet<&str> = claims
                .iter()
                .zip(&status)
                .filter(|(_, why)| why.is_none())
                .map(|(claim, _)| claim.answer.as_str())
                .collect();
            holders.len() == 1
        })
        .map(|document| document.slug)
        .collect()
}

/// The roles one known person holds on `today`: the speakers whose newest word replaces their
/// older one.
pub(crate) fn speakers_with_one_holder<'a>(
    documents: &[SignalDocument<'a>],
    today: &Day,
) -> HashSet<&'a str> {
    roles_with_one_holder(documents, &ended_on(documents), today)
}

/// The claims of one relation of one document: which stand and why the others do not.
///
/// Ruled out, history (`until` on or before today) and naming something that ended come first.
/// For a relation with one answer at a time: a commitment's state is its newest claim, and on
/// one day the furthest along; a claim with `since` on or before today replaces every claim older
/// than it; and the newest word of a speaker in `one_holder` (a role one known person holds)
/// replaces that speaker's earlier word. Linear in the claims. `today` is a [`Day`]'s text, or the
/// measures' text that sorts just before a claim's day.
pub(crate) fn standing_of(
    claims: &[&Claim],
    one_at_a_time: bool,
    ended: &HashMap<&str, &str>,
    today: &str,
    one_holder: &HashSet<&str>,
) -> Vec<Option<Retired>> {
    let mut status: Vec<Option<Retired>> = claims
        .iter()
        .map(|claim| {
            if claim.ruled_out.is_some() {
                Some(Retired::RuledOut)
            } else if claim.until.as_deref().is_some_and(|until| until <= today) {
                Some(Retired::History)
            } else if claim.is_link
                && ended
                    .get(claim.answer.as_str())
                    .is_some_and(|day| *day <= today)
            {
                Some(Retired::Ended)
            } else {
                None
            }
        })
        .collect();
    if !one_at_a_time {
        return status;
    }
    let live = |status: &[Option<Retired>]| -> Vec<usize> {
        (0..claims.len())
            .filter(|at| status.get(*at) == Some(&None))
            .collect()
    };
    let claim_at = |at: usize| claims.get(at).copied();
    if claims.first().is_some_and(|claim| claim.says == STATE) {
        let rank = |at: usize| {
            claim_at(at).map(|claim| {
                (
                    claim.when.as_str(),
                    commitment_state_rank(&claim.answer).map_or(-1, i16::from),
                )
            })
        };
        let furthest = live(&status).into_iter().filter_map(rank).max();
        for at in live(&status) {
            if rank(at) != furthest {
                set(&mut status, at, Retired::Replaced);
            }
        }
    }
    let changed = live(&status)
        .into_iter()
        .filter_map(|at| claim_at(at)?.since.clone())
        .filter(|since| since.as_str() <= today)
        .max();
    if let Some(changed) = changed {
        for at in live(&status) {
            let Some(claim) = claim_at(at) else { continue };
            let since = claim.since.as_deref().unwrap_or_default();
            if claim.when.as_str() < changed.as_str() && since < changed.as_str() {
                set(&mut status, at, Retired::Replaced);
            }
        }
    }
    let mut last_word: HashMap<&str, &str> = HashMap::new();
    for at in live(&status) {
        let Some(claim) = claim_at(at) else { continue };
        if let (Basis::Said, Some(by)) = (claim.basis, claim.by.as_deref()) {
            if !one_holder.contains(by) {
                continue;
            }
            let held = last_word.entry(by).or_insert(claim.when.as_str());
            if claim.when.as_str() > *held {
                *held = claim.when.as_str();
            }
        }
    }
    for at in live(&status) {
        let Some(claim) = claim_at(at) else { continue };
        if let (Basis::Said, Some(by)) = (claim.basis, claim.by.as_deref())
            && last_word
                .get(by)
                .is_some_and(|newest| claim.when.as_str() < *newest)
        {
            set(&mut status, at, Retired::OlderWord);
        }
    }
    status
}

fn set(status: &mut [Option<Retired>], at: usize, why: Retired) {
    if let Some(slot) = status.get_mut(at) {
        *slot = Some(why);
    }
}

/// More than one distinct standing answer to a relation with one answer at a time, labelled by
/// the bases on each side of every pair of differing answers.
fn accounts_differ(standing: &[&Claim]) -> Option<Vec<String>> {
    let mut sides: BTreeMap<&str, BTreeSet<Basis>> = BTreeMap::new();
    for claim in standing {
        sides
            .entry(claim.answer.as_str())
            .or_default()
            .insert(claim.basis);
    }
    if sides.len() < 2 {
        return None;
    }
    let sides: Vec<&BTreeSet<Basis>> = sides.values().collect();
    let mut between = BTreeSet::new();
    for (index, left) in sides.iter().enumerate() {
        for right in sides.iter().skip(index + 1) {
            for a in *left {
                for b in *right {
                    let (first, second) = if a <= b { (a, b) } else { (b, a) };
                    between.insert(format!("{}-{}", first.name(), second.name()));
                }
            }
        }
    }
    Some(between.into_iter().collect())
}

/// A stance stated only by someone else: not by the role named, nor by a member of the unit named
/// (a role whose standing `in` is that unit), and with nothing written or seen behind it.
fn secondhand(standing: &[&Claim], unit_of: &HashMap<&str, &str>) -> Vec<(String, Vec<String>)> {
    let mut by_target: BTreeMap<&str, Vec<&Claim>> = BTreeMap::new();
    for claim in standing {
        by_target
            .entry(claim.answer.as_str())
            .or_default()
            .push(claim);
    }
    by_target
        .into_iter()
        .filter(|(target, backing)| {
            !backing
                .iter()
                .any(|claim| match (claim.basis, claim.by.as_deref()) {
                    (Basis::Said, Some(by)) => by == *target || unit_of.get(by) == Some(target),
                    _ => true,
                })
        })
        .map(|(target, backing)| {
            let said_by: BTreeSet<String> = backing
                .iter()
                .filter_map(|claim| claim.by.clone())
                .collect();
            (target.to_string(), said_by.into_iter().collect())
        })
        .collect()
}

/// A commitment's date: the latest of its standing `due` answers.
pub(crate) fn latest_due<'a>(due: &[&'a Claim]) -> Option<&'a str> {
    due.iter().map(|claim| claim.answer.as_str()).max()
}

/// Whether a commitment's standing `state` closes it (`done` or `dropped`).
pub(crate) fn commitment_closed(state: &[&Claim]) -> bool {
    state.iter().any(|claim| is_closed_state(&claim.answer))
}

/// A commitment whose latest standing `due` is before today and whose state is not closed.
pub(crate) fn past_due(
    due: &[&Claim],
    state: &[&Claim],
    today: &Day,
) -> Option<(String, Option<String>)> {
    let latest = latest_due(due)?;
    (latest < today.as_str() && !commitment_closed(state)).then(|| {
        (
            latest.to_string(),
            state.first().map(|claim| claim.answer.clone()),
        )
    })
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The signals of `documents`, given in slug order, on `today` (`YYYY-MM-DD`).
pub fn signals(documents: &[SignalDocument<'_>], today: &Day) -> Signals {
    let ended = ended_on(documents);
    let one_holder = roles_with_one_holder(documents, &ended, today);
    let mut result = Signals {
        status: documents
            .iter()
            .map(|document| vec![None; document.claims.len()])
            .collect(),
        ..Signals::default()
    };
    // (document, relation) -> the claims' positions in the document, in order.
    let mut subjects: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
    for (at, document) in documents.iter().enumerate() {
        for (position, claim) in document.claims.iter().enumerate() {
            subjects
                .entry((at, claim.relation))
                .or_default()
                .push(position);
        }
    }
    let mut standing: BTreeMap<(usize, usize), Vec<&Claim>> = BTreeMap::new();
    for ((at, relation), positions) in &subjects {
        let Some(document) = documents.get(*at) else {
            continue;
        };
        let claims: Vec<&Claim> = positions
            .iter()
            .filter_map(|position| document.claims.get(*position))
            .collect();
        let Some(first) = claims.first() else {
            continue;
        };
        let (says, one_at_a_time) = (first.says.as_str(), first.one_at_a_time());
        let status = standing_of(&claims, one_at_a_time, &ended, today.as_str(), &one_holder);
        if let Some(slots) = result.status.get_mut(*at) {
            for (position, why) in positions.iter().zip(&status) {
                if let Some(slot) = slots.get_mut(*position) {
                    *slot = *why;
                }
            }
        }
        let stands: Vec<&Claim> = claims
            .iter()
            .zip(&status)
            .filter(|(_, why)| why.is_none())
            .map(|(claim, _)| *claim)
            .collect();
        if one_at_a_time && let Some(between) = accounts_differ(&stands) {
            result.accounts_differ.push(AccountsDiffer {
                slug: document.slug.to_string(),
                says: says.to_string(),
                between,
            });
        }
        if !stands.is_empty() {
            let now: BTreeSet<String> = stands.iter().map(|claim| claim.answer.clone()).collect();
            for (claim, why) in claims.iter().zip(&status) {
                let paper_retired = matches!(
                    why,
                    Some(Retired::RuledOut | Retired::Replaced | Retired::Ended)
                );
                if claim.basis == Basis::Written && paper_retired && !now.contains(&claim.answer) {
                    result.paper_out_of_date.push(PaperOutOfDate {
                        slug: document.slug.to_string(),
                        says: says.to_string(),
                        paper: claim.answer.clone(),
                        now: now.iter().cloned().collect(),
                        why: why.unwrap_or(Retired::Replaced),
                    });
                }
            }
        }
        standing.insert((*at, *relation), stands);
    }
    let standing_named = |at: usize, says: &str| -> Vec<&Claim> {
        documents
            .get(at)
            .and_then(|document| document.kind)
            .and_then(|kind| relation(kind, says))
            .and_then(|(relation, _)| standing.get(&(at, relation)))
            .cloned()
            .unwrap_or_default()
    };
    let unit_of: HashMap<&str, &str> = documents
        .iter()
        .enumerate()
        .filter_map(|(at, document)| {
            let first = standing_named(at, IN).into_iter().next()?;
            Some((document.slug, first.answer.as_str()))
        })
        .collect();
    for (at, document) in documents.iter().enumerate() {
        for says in STANCES {
            for (about, said_by) in secondhand(&standing_named(at, says), &unit_of) {
                result.secondhand.push(Secondhand {
                    slug: document.slug.to_string(),
                    says: says.to_string(),
                    about,
                    said_by,
                });
            }
        }
        let Some(kind) = document.kind else { continue };
        if ended
            .get(document.slug)
            .is_none_or(|day| *day > today.as_str())
        {
            for says in kind.expected() {
                if standing_named(at, says).is_empty() {
                    let last_answer_ended = document
                        .claims
                        .iter()
                        .zip(result.status.get(at).into_iter().flatten())
                        .filter(|(claim, why)| claim.says == *says && **why == Some(Retired::Ended))
                        .map(|(claim, _)| claim.answer.clone())
                        .collect();
                    result.not_known.push(NotKnown {
                        slug: document.slug.to_string(),
                        missing: says.to_string(),
                        last_answer_ended,
                    });
                }
            }
        }
        if kind == DocumentType::Commitment
            && let Some((due, state)) =
                past_due(&standing_named(at, DUE), &standing_named(at, STATE), today)
        {
            result.past_due.push(PastDue {
                slug: document.slug.to_string(),
                due,
                state,
            });
        }
    }
    // The longest late first, as Today and the report list them; a day in common keeps the slugs' order.
    result.past_due.sort_by(|one, other| {
        one.due
            .cmp(&other.due)
            .then_with(|| one.slug.cmp(&other.slug))
    });
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shape::day;

    const TODAY: &str = "2026-11-25";

    struct Draft {
        kind: DocumentType,
        claim: Claim,
    }

    fn claim(
        kind: DocumentType,
        says: &str,
        answer: &str,
        basis: Basis,
        by: Option<&str>,
        when: &str,
    ) -> Draft {
        let (index, row) = relation(kind, says).unwrap();
        Draft {
            kind,
            claim: Claim {
                index: 0,
                id: String::new(),
                relation: index,
                says: row.says.to_string(),
                answer: answer.to_string(),
                is_link: matches!(row.answer, crate::shape::AnswerKind::Link(_)),
                basis,
                by: by.map(str::to_string),
                when: when.to_string(),
                since: None,
                until: None,
                ruled_out: None,
                source: "sources/notes.md".into(),
                quote: "q".into(),
                quote_checked: true,
                condition: None,
            },
        }
    }

    impl Draft {
        fn since(mut self, day: &str) -> Self {
            self.claim.since = Some(day.into());
            self
        }
        fn until(mut self, day: &str) -> Self {
            self.claim.until = Some(day.into());
            self
        }
        fn ruled_out(mut self, day: &str) -> Self {
            self.claim.ruled_out = Some(day.into());
            self
        }
    }

    /// Runs the signals over documents given as (slug, type, claims).
    fn run(documents: Vec<(&str, DocumentType, Vec<Draft>)>) -> Signals {
        let owned: Vec<(&str, DocumentType, Vec<Claim>)> = documents
            .into_iter()
            .map(|(slug, kind, drafts)| {
                let claims = drafts
                    .into_iter()
                    .enumerate()
                    .map(|(index, draft)| {
                        assert_eq!(draft.kind, kind);
                        Claim {
                            index,
                            ..draft.claim
                        }
                    })
                    .collect();
                (slug, kind, claims)
            })
            .collect();
        let documents: Vec<SignalDocument<'_>> = owned
            .iter()
            .map(|(slug, kind, claims)| SignalDocument {
                slug,
                kind: Some(*kind),
                claims,
            })
            .collect();
        signals(&documents, &day(TODAY))
    }

    use Basis::{Said, Seen, Written};
    use DocumentType::{Commitment, Decision, Goal, Role, Unit};

    const LEAD: &str = "organization/roles/lead";
    const FINANCE: &str = "organization/roles/finance";

    fn statuses(signals: &Signals) -> Vec<Option<Retired>> {
        signals.status.first().cloned().unwrap_or_default()
    }

    /// The lead's seat, held by `holders` as standing answers.
    fn lead_held_by(holders: &[&str]) -> (&'static str, DocumentType, Vec<Draft>) {
        (
            LEAD,
            Role,
            holders
                .iter()
                .map(|holder| claim(Role, "held_by", holder, Written, None, "2025-06-01"))
                .collect(),
        )
    }

    fn a_speaker_correcting_themself(lead: (&'static str, DocumentType, Vec<Draft>)) -> Signals {
        run(vec![
            (
                "organization/decisions/d",
                Decision,
                vec![
                    claim(Decision, "threshold", "500", Said, Some(LEAD), "2026-11-12"),
                    claim(Decision, "threshold", "700", Said, Some(LEAD), "2026-11-20"),
                ],
            ),
            lead,
        ])
    }

    #[test]
    fn a_later_claim_by_the_same_speaker_replaces_the_earlier_one_without_a_disagreement() {
        let found = a_speaker_correcting_themself(lead_held_by(&["Dana"]));
        assert_eq!(statuses(&found), [Some(Retired::OlderWord), None]);
        assert!(found.accounts_differ.is_empty());
    }

    #[test]
    fn a_speaker_whose_seat_has_no_known_holder_or_several_keeps_both_statements() {
        for holders in [&[][..], &["Dana", "Rui"][..]] {
            let found = a_speaker_correcting_themself(lead_held_by(holders));
            assert_eq!(statuses(&found), [None, None], "{holders:?}");
            assert_eq!(
                found.accounts_differ[0].between,
                ["said-said"],
                "{holders:?}"
            );
        }
    }

    #[test]
    fn a_since_after_today_replaces_nothing_yet() {
        let found = run(vec![(
            "organization/roles/lead",
            Role,
            vec![
                claim(Role, "reports_to", FINANCE, Written, None, "2025-06-01"),
                claim(
                    Role,
                    "reports_to",
                    "organization/roles/head",
                    Seen,
                    None,
                    "2026-11-20",
                )
                .since("2027-01-01"),
            ],
        )]);
        assert_eq!(statuses(&found), [None, None]);
        assert!(found.paper_out_of_date.is_empty());
    }

    #[test]
    fn paper_that_agrees_with_a_standing_answer_is_not_out_of_date() {
        let found = run(vec![(
            "organization/roles/lead",
            Role,
            vec![
                claim(Role, "held_by", "Dana", Written, None, "2025-06-01"),
                claim(Role, "held_by", "Dana", Said, Some(FINANCE), "2026-11-12")
                    .since("2026-11-01"),
            ],
        )]);
        assert_eq!(statuses(&found), [Some(Retired::Replaced), None]);
        assert!(found.paper_out_of_date.is_empty());
    }

    #[test]
    fn a_claim_with_since_replaces_every_earlier_answer_and_dates_the_paper() {
        let found = run(vec![(
            "organization/roles/lead",
            Role,
            vec![
                claim(Role, "held_by", "Dana", Written, None, "2025-06-01"),
                claim(Role, "held_by", "Rui", Said, Some(LEAD), "2026-11-12").since("2026-11-01"),
            ],
        )]);
        assert_eq!(statuses(&found), [Some(Retired::Replaced), None]);
        assert!(found.accounts_differ.is_empty());
        assert_eq!(found.paper_out_of_date[0].paper, "Dana");
        assert_eq!(found.paper_out_of_date[0].now, ["Rui"]);
        assert_eq!(found.paper_out_of_date[0].why, Retired::Replaced);
    }

    #[test]
    fn a_claim_with_until_is_history_and_not_paper_out_of_date() {
        let found = run(vec![(
            "organization/roles/lead",
            Role,
            vec![
                claim(Role, "reports_to", FINANCE, Written, None, "2025-06-01").until("2026-03-01"),
                claim(
                    Role,
                    "reports_to",
                    "organization/roles/head",
                    Said,
                    Some(LEAD),
                    "2026-11-12",
                ),
            ],
        )]);
        assert_eq!(statuses(&found), [Some(Retired::History), None]);
        assert!(found.paper_out_of_date.is_empty() && found.accounts_differ.is_empty());
    }

    #[test]
    fn an_answer_naming_something_that_ended_no_longer_stands() {
        let office = "organization/units/office";
        let found = run(vec![
            (
                "organization/roles/manager",
                Role,
                vec![claim(Role, "in", office, Written, None, "2025-06-01")],
            ),
            (
                "organization/systems/db",
                DocumentType::System,
                vec![
                    claim(
                        DocumentType::System,
                        "owned_by",
                        office,
                        Written,
                        None,
                        "2025-06-01",
                    ),
                    claim(
                        DocumentType::System,
                        "owned_by",
                        LEAD,
                        Said,
                        Some(LEAD),
                        "2026-11-12",
                    ),
                ],
            ),
            (
                office,
                Unit,
                vec![claim(
                    Unit,
                    "ended",
                    "unknown",
                    Said,
                    Some(LEAD),
                    "2026-11-12",
                )],
            ),
        ]);
        assert_eq!(found.status[0], [Some(Retired::Ended)]);
        let not_known: Vec<(&str, &str, &[String])> = found
            .not_known
            .iter()
            .map(|row| {
                (
                    row.slug.as_str(),
                    row.missing.as_str(),
                    row.last_answer_ended.as_slice(),
                )
            })
            .collect();
        assert_eq!(
            not_known,
            [(
                "organization/roles/manager",
                "in",
                &[office.to_string()][..]
            )]
        );
        assert_eq!(found.paper_out_of_date[0].why, Retired::Ended);
        assert_eq!(found.paper_out_of_date[0].now, [LEAD]);
    }

    #[test]
    fn an_end_dated_after_today_does_not_retire_yet() {
        let office = "organization/units/office";
        let found = run(vec![
            (
                "organization/roles/manager",
                Role,
                vec![claim(Role, "in", office, Written, None, "2025-06-01")],
            ),
            (
                office,
                Unit,
                vec![claim(
                    Unit,
                    "ended",
                    "2027-01-01",
                    Said,
                    Some(LEAD),
                    "2026-11-12",
                )],
            ),
        ]);
        assert_eq!(found.status[0], [None]);
    }

    #[test]
    fn a_commitment_state_is_its_newest_claim_and_on_one_day_the_furthest_along() {
        let newest = run(vec![(
            "organization/commitments/c",
            Commitment,
            vec![
                claim(
                    Commitment,
                    "state",
                    "promised",
                    Said,
                    Some(LEAD),
                    "2026-11-12",
                ),
                claim(Commitment, "state", "done", Seen, None, "2026-11-20"),
            ],
        )]);
        assert_eq!(statuses(&newest), [Some(Retired::Replaced), None]);
        let one_day = run(vec![(
            "organization/commitments/c",
            Commitment,
            vec![
                claim(
                    Commitment,
                    "state",
                    "promised",
                    Said,
                    Some(FINANCE),
                    "2026-11-12",
                ),
                claim(Commitment, "state", "asked", Said, Some(LEAD), "2026-11-12"),
            ],
        )]);
        assert_eq!(statuses(&one_day), [None, Some(Retired::Replaced)]);
    }

    #[test]
    fn a_ruled_out_claim_stays_out_and_its_paper_is_out_of_date() {
        let found = run(vec![(
            "organization/decisions/d",
            Decision,
            vec![
                claim(Decision, "threshold", "300", Written, None, "2025-06-01")
                    .ruled_out("2026-11-21"),
                claim(Decision, "threshold", "700", Said, Some(LEAD), "2026-11-20"),
            ],
        )]);
        assert_eq!(statuses(&found), [Some(Retired::RuledOut), None]);
        assert!(found.accounts_differ.is_empty());
        assert_eq!(found.paper_out_of_date[0].why, Retired::RuledOut);
    }

    #[test]
    fn two_written_documents_that_disagree_differ_written_against_written() {
        let found = run(vec![(
            "organization/decisions/d",
            Decision,
            vec![
                claim(Decision, "decided_by", LEAD, Written, None, "2025-06-01"),
                claim(Decision, "decided_by", FINANCE, Written, None, "2026-01-10"),
                claim(Decision, "decided_by", FINANCE, Seen, None, "2026-11-20"),
            ],
        )]);
        assert_eq!(
            found.accounts_differ[0].between,
            ["written-seen", "written-written"]
        );
    }

    #[test]
    fn a_stance_said_only_by_someone_else_is_secondhand_until_the_role_itself_says_it() {
        let goal = "organization/goals/faster";
        let secondhand = run(vec![(
            goal,
            Goal,
            vec![claim(
                Goal,
                "opposed_by",
                FINANCE,
                Said,
                Some(LEAD),
                "2026-11-12",
            )],
        )]);
        assert_eq!(secondhand.secondhand[0].about, FINANCE);
        assert_eq!(secondhand.secondhand[0].said_by, [LEAD]);
        let corroborated = run(vec![(
            goal,
            Goal,
            vec![
                claim(Goal, "opposed_by", FINANCE, Said, Some(LEAD), "2026-11-12"),
                claim(
                    Goal,
                    "opposed_by",
                    FINANCE,
                    Said,
                    Some(FINANCE),
                    "2026-11-13",
                ),
            ],
        )]);
        assert!(corroborated.secondhand.is_empty());
        let team = "organization/units/claims";
        let by_a_member = run(vec![
            (
                goal,
                Goal,
                vec![claim(
                    Goal,
                    "wanted_by",
                    team,
                    Said,
                    Some(LEAD),
                    "2026-11-12",
                )],
            ),
            (
                LEAD,
                Role,
                vec![claim(Role, "in", team, Written, None, "2025-06-01")],
            ),
        ]);
        assert!(by_a_member.secondhand.is_empty());
    }

    #[test]
    fn a_commitment_is_past_due_by_its_latest_due_unless_it_is_done() {
        let commitment = |state: &str, dues: &[&str]| {
            let mut claims: Vec<Draft> = dues
                .iter()
                .enumerate()
                .map(|(at, due)| {
                    claim(
                        Commitment,
                        "due",
                        due,
                        if at == 0 { Said } else { Seen },
                        (at == 0).then_some(LEAD),
                        "2026-11-12",
                    )
                })
                .collect();
            claims.push(claim(
                Commitment,
                "state",
                state,
                Said,
                Some(LEAD),
                "2026-11-12",
            ));
            run(vec![("organization/commitments/c", Commitment, claims)]).past_due
        };
        let late = commitment("promised", &["2026-11-20"]);
        assert_eq!(
            late,
            [PastDue {
                slug: "organization/commitments/c".into(),
                due: "2026-11-20".into(),
                state: Some("promised".into())
            }]
        );
        assert!(commitment("done", &["2026-11-20"]).is_empty());
        assert_eq!(
            commitment("promised", &["2026-11-15", "2026-11-18"])[0].due,
            "2026-11-18"
        );
        assert!(commitment("promised", &["2026-11-15", "2026-11-30"]).is_empty());
    }

    #[test]
    fn promises_past_due_are_listed_the_longest_late_first() {
        let promise = |slug: &'static str, due: &str| {
            let due = claim(Commitment, "due", due, Said, Some(LEAD), "2026-11-01");
            (slug, Commitment, vec![due])
        };
        let listed: Vec<String> = run(vec![
            promise("organization/commitments/a", "2026-11-15"),
            promise("organization/commitments/b", "2026-11-02"),
            promise("organization/commitments/c", "2026-11-20"),
            promise("organization/commitments/d", "2026-11-02"),
        ])
        .past_due
        .into_iter()
        .map(|late| late.slug)
        .collect();
        assert_eq!(
            listed,
            ["b", "d", "a", "c"].map(|name| format!("organization/commitments/{name}"))
        );
    }

    #[test]
    fn an_expected_relation_with_no_standing_claim_is_not_known_yet() {
        let found = run(vec![(
            "organization/decisions/d",
            Decision,
            vec![
                claim(Decision, "decided_by", LEAD, Written, None, "2025-06-01")
                    .ruled_out("2026-11-21"),
            ],
        )]);
        assert_eq!(found.not_known[0].missing, "decided_by");
        assert!(found.not_known[0].last_answer_ended.is_empty());
    }
}
