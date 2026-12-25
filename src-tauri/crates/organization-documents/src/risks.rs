//! What might break (`docs/specs/2026-12-05-organization-today.md`, "What might break"): five
//! kinds of risk, each found from where a late, differing, unknown, opposed, single-held or thin
//! answer sits on what the work rests on. Past due, accounts that differ and not known yet are the
//! overview's signals; every step is [`certainty_of`]'s. No kind reads anything about a person:
//! only seats and units are named, never who holds a seat.

use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use serde::Serialize;

use crate::answer_certainty::{AnswerCertainty, Ground, Step, certainty_of};
use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, Reading};
use crate::organization_chart::days_between;
use crate::shape::{DUE, Day, DocumentType, IN, STATE};

/// An open promise due within this many days of today (today itself counting as zero) is
/// blocked. The plan's first figure.
pub const DUE_SOON_DAYS: i64 = 2;
/// A seat that is the standing decider of at least this many decisions is a risk.
pub const ONE_SEAT_DECISIONS: usize = 3;
/// A thin answer on a document at least this many other documents link to is load-bearing.
pub const LOAD_BEARING_LINKS: usize = 4;

/// The relations what links to a document acts through, so a thin answer on one of them can say
/// what would go wrong: who owns or grants access to a system, who does a work and what it uses
/// or needs, who decides a decision and its threshold or outcome, a promise's parties, due day and
/// state, and who wants or opposes a goal. Where a seat or unit sits in the chart (`in`,
/// `reports_to`, `part_of`), who holds a seat, when something ended, a work's steps and time, what
/// a decision or promise is about, and a free fact are left out: nothing that links to the
/// document rests on them. A seat linked from everything it does, heard once to belong to a team,
/// is not a risk.
pub const LOAD_BEARING_RELATIONS: [&str; 14] = [
    "owned_by",
    ACCESS_GRANTED_BY,
    "done_by",
    USES,
    NEEDS,
    DECIDED_BY,
    "threshold",
    "outcome",
    "promised_by",
    "promised_to",
    DUE,
    STATE,
    WANTED_BY,
    OPPOSED_BY,
];

/// Whether a thin answer saying `says` can bear load: see [`LOAD_BEARING_RELATIONS`].
fn bears_load(says: &str) -> bool {
    LOAD_BEARING_RELATIONS.contains(&says)
}

const NEEDS: &str = "needs";
const USES: &str = "uses";
const DECIDED_BY: &str = "decided_by";
const ACCESS_GRANTED_BY: &str = "access_granted_by";
const ABOUT: &str = "about";
const WANTED_BY: &str = "wanted_by";
const OPPOSED_BY: &str = "opposed_by";
const PULLS_AGAINST: &str = "pulls_against";

/// The five kinds, in the order they are listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RiskKind {
    /// An open promise past its due day, or due within [`DUE_SOON_DAYS`].
    Blocked,
    /// A decision some work needs, or a system some work uses, where accounts differ, or whose
    /// decider or access grant is not known.
    DifferingOnPath,
    /// A goal with a standing `opposed_by`, or two goals that pull against each other.
    Opposed,
    /// A seat that decides [`ONE_SEAT_DECISIONS`] or more decisions, or is the only grant of
    /// access to a system work uses.
    OneSeat,
    /// A thin answer on a document [`LOAD_BEARING_LINKS`] or more others link to, on a relation
    /// what links there acts through ([`LOAD_BEARING_RELATIONS`]).
    ThinLoadBearing,
}

/// An answer a risk rests on, with its step; or a place nobody answers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RiskReason {
    pub slug: String,
    pub says: String,
    /// The target's title for a link, the literal otherwise; `None` when nothing stands there.
    pub answer: Option<String>,
    /// The target's slug for a link.
    pub to: Option<String>,
    /// `None` when nothing stands there.
    pub step: Option<Step>,
}

impl From<&AnswerCertainty> for RiskReason {
    fn from(answer: &AnswerCertainty) -> Self {
        Self {
            slug: answer.slug.clone(),
            says: answer.says.clone(),
            answer: Some(answer.answer.clone()),
            to: answer.to.clone(),
            step: Some(answer.step),
        }
    }
}

/// One thing that might break.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Risk {
    pub kind: RiskKind,
    /// The documents it is about; the first is what it is about, the rest what joins it there.
    pub about: Vec<DocumentReference>,
    pub reasons: Vec<RiskReason>,
    /// The next move: the seats or units to ask, in slug order; empty when none is computed.
    pub ask: Vec<DocumentReference>,
    /// The person's own seat was one to ask and is left out of `ask`: the next move is theirs.
    /// Only Today knows the seat, so it is always `false` from [`organization_risks`].
    pub mine: bool,
    /// How many other documents link to the first of `about`.
    pub linked_from: usize,
    /// A blocked promise past its due day: by how many days.
    pub days_late: Option<i64>,
    /// A blocked promise not yet due: in how many days, zero for today.
    pub days_until: Option<i64>,
}

/// What might break in `folder` on `today` (`YYYY-MM-DD`), in [`risks_of`]'s order. Linear in
/// the folder's claims, each link's target found by a binary search over the documents.
pub fn organization_risks(folder: &FolderRead, today: &Day) -> Vec<Risk> {
    let reading = Reading::new(folder, today);
    let certainty = certainty_of(&reading, today);
    risks_of(&reading, &certainty, today)
}

/// The folder as the risks read it, computed once.
struct RiskReading<'r, 'a> {
    reading: &'r Reading<'a>,
    certainty: &'r [AnswerCertainty],
    /// By (slug, says), the places of `certainty`'s answers there, in its order.
    places: HashMap<(&'r str, &'r str), Vec<usize>>,
    /// By document slug, the other documents with a standing link to it.
    linked_from: HashMap<&'a str, usize>,
    ground: Ground<'a>,
}

impl<'r, 'a> RiskReading<'r, 'a> {
    fn new(reading: &'r Reading<'a>, certainty: &'r [AnswerCertainty]) -> Self {
        let mut places: HashMap<(&str, &str), Vec<usize>> = HashMap::new();
        for (at, answer) in certainty.iter().enumerate() {
            places
                .entry((answer.slug.as_str(), answer.says.as_str()))
                .or_default()
                .push(at);
        }
        let mut sources: HashMap<&str, HashSet<&str>> = HashMap::new();
        for (at, read) in reading.folder.documents.iter().enumerate() {
            for claim in reading.standing_claims(at).filter(|claim| claim.is_link) {
                if claim.answer != read.slug && reading.position(&claim.answer).is_some() {
                    sources
                        .entry(claim.answer.as_str())
                        .or_default()
                        .insert(read.slug.as_str());
                }
            }
        }
        Self {
            reading,
            certainty,
            places,
            linked_from: sources
                .into_iter()
                .map(|(slug, from)| (slug, from.len()))
                .collect(),
            ground: Ground::new(reading),
        }
    }

    /// The answers of `certainty` at (`slug`, `says`), in its order.
    fn answers(&self, slug: &str, says: &str) -> Vec<&'r AnswerCertainty> {
        self.places
            .get(&(slug, says))
            .into_iter()
            .flatten()
            .filter_map(|at| self.certainty.get(*at))
            .collect()
    }

    fn reasons(&self, slug: &str, says: &str) -> Vec<RiskReason> {
        self.answers(slug, says)
            .into_iter()
            .map(RiskReason::from)
            .collect()
    }

    fn kind(&self, slug: &str) -> Option<DocumentType> {
        let at = self.reading.position(slug)?;
        self.reading.folder.documents.get(at)?.judgement.kind
    }

    fn is_seat_or_unit(&self, slug: &str) -> bool {
        matches!(
            self.kind(slug),
            Some(DocumentType::Role | DocumentType::Unit)
        )
    }

    fn references<'s>(&self, slugs: impl IntoIterator<Item = &'s str>) -> Vec<DocumentReference> {
        slugs
            .into_iter()
            .map(|slug| self.reading.reference(slug))
            .collect()
    }

    fn risk(
        &self,
        kind: RiskKind,
        about: Vec<&str>,
        reasons: Vec<RiskReason>,
        ask: BTreeSet<&str>,
    ) -> Risk {
        Risk {
            kind,
            linked_from: about
                .first()
                .and_then(|slug| self.linked_from.get(slug))
                .copied()
                .unwrap_or_default(),
            about: self.references(about),
            reasons,
            ask: self.references(ask),
            mine: false,
            days_late: None,
            days_until: None,
        }
    }

    /// The seats and units the open questions of document `slug` name to ask.
    fn question_seats(&self, slug: &str) -> BTreeSet<&'a str> {
        let Some(read) = self
            .reading
            .position(slug)
            .and_then(|at| self.reading.folder.documents.get(at))
        else {
            return BTreeSet::new();
        };
        read.document
            .open_questions
            .iter()
            .filter_map(|question| question.ask.as_deref())
            .filter(|seat| self.is_seat_or_unit(seat))
            .collect()
    }

    /// Open promises past due, or due within [`DUE_SOON_DAYS`]; latest first, then those due
    /// soonest. The state words hold no step between `promised` and `done`, so every open promise
    /// is one whose state has not moved.
    fn blocked(&self, today: &Day) -> Vec<Risk> {
        let mut risks: Vec<(i64, Risk)> = Vec::new();
        for commitment in self.reading.open_commitments(today) {
            let Some(due) = commitment.due else { continue };
            let late = days_between(due, today);
            if !commitment.past_due && !(0..=DUE_SOON_DAYS).contains(&-late) {
                continue;
            }
            let at = self.reading.position(commitment.slug);
            let mut about = vec![commitment.slug];
            about.extend(at.map_or_else(Vec::new, |at| self.reading.standing_answers(at, ABOUT)));
            let mut reasons = self.reasons(commitment.slug, DUE);
            reasons.extend(self.reasons(commitment.slug, STATE));
            let ask = commitment.promised_by.iter().copied().collect();
            let mut risk = self.risk(RiskKind::Blocked, about, reasons, ask);
            if commitment.past_due {
                risk.days_late = Some(late);
            } else {
                risk.days_until = Some(-late);
            }
            risks.push((late, risk));
        }
        risks.sort_by(|(left_late, left), (right_late, right)| {
            right_late
                .cmp(left_late)
                .then_with(|| right.linked_from.cmp(&left.linked_from))
        });
        risks.into_iter().map(|(_, risk)| risk).collect()
    }

    /// Each decision some work needs and each system some work uses, in the folder's order, where
    /// accounts differ or the decider or access grant is not known. The seats to ask are the
    /// speakers behind the differing answers and the seats those answers name; for a place nobody
    /// answers, the seats its document's open questions name.
    fn differing_on_path(&self) -> Vec<Risk> {
        let reading = self.reading;
        let mut on_path: BTreeMap<usize, Vec<&'a str>> = BTreeMap::new();
        for (at, read) in reading.folder.documents.iter().enumerate() {
            if read.judgement.kind != Some(DocumentType::Work) {
                continue;
            }
            for says in [NEEDS, USES] {
                for target in reading.standing_answers(at, says) {
                    if let Some(target_at) = reading.position(target) {
                        let works = on_path.entry(target_at).or_default();
                        if !works.contains(&read.slug.as_str()) {
                            works.push(read.slug.as_str());
                        }
                    }
                }
            }
        }
        let mut differ_at: HashMap<&str, Vec<&str>> = HashMap::new();
        for row in &reading.signals.accounts_differ {
            differ_at
                .entry(row.slug.as_str())
                .or_default()
                .push(row.says.as_str());
        }
        let not_known: HashSet<(&str, &str)> = reading
            .signals
            .not_known
            .iter()
            .map(|row| (row.slug.as_str(), row.missing.as_str()))
            .collect();
        let mut risks = Vec::new();
        for (at, works) in on_path {
            let Some(read) = reading.folder.documents.get(at) else {
                continue;
            };
            let slug = read.slug.as_str();
            let mut reasons = Vec::new();
            let mut ask: BTreeSet<&str> = BTreeSet::new();
            for says in differ_at.get(slug).into_iter().flatten() {
                for answer in self.answers(slug, says) {
                    reasons.push(RiskReason::from(answer));
                    let speakers = answer.voices.iter().filter_map(|voice| voice.by.as_deref());
                    ask.extend(
                        speakers
                            .chain(answer.to.as_deref())
                            .filter(|seat| self.is_seat_or_unit(seat)),
                    );
                }
            }
            let missing = match read.judgement.kind {
                Some(DocumentType::Decision) => not_known
                    .contains(&(slug, DECIDED_BY))
                    .then_some(DECIDED_BY),
                Some(DocumentType::System) => reading
                    .standing(at, ACCESS_GRANTED_BY)
                    .is_empty()
                    .then_some(ACCESS_GRANTED_BY),
                _ => None,
            };
            if let Some(says) = missing {
                reasons.push(RiskReason {
                    slug: slug.to_string(),
                    says: says.to_string(),
                    answer: None,
                    to: None,
                    step: None,
                });
                ask.extend(self.question_seats(slug));
            }
            if reasons.is_empty() {
                continue;
            }
            let mut about = vec![slug];
            about.extend(works);
            risks.push(self.risk(RiskKind::DifferingOnPath, about, reasons, ask));
        }
        risks
    }

    /// Each goal in the folder's order: its standing opposition, then each goal it pulls against
    /// that has not already been paired with it. The seats to ask are those that oppose and those
    /// that want.
    fn opposed(&self) -> Vec<Risk> {
        let reading = self.reading;
        let wanters = |slug: &str| -> Vec<&'a str> {
            reading
                .position(slug)
                .map_or_default(|at| reading.standing_answers(at, WANTED_BY))
        };
        let mut paired: HashSet<(&str, &str)> = HashSet::new();
        let mut risks = Vec::new();
        for (at, read) in reading.folder.documents.iter().enumerate() {
            if read.judgement.kind != Some(DocumentType::Goal) {
                continue;
            }
            let goal = read.slug.as_str();
            let opposers = reading.standing_answers(at, OPPOSED_BY);
            if !opposers.is_empty() {
                let ask = opposers.iter().copied().chain(wanters(goal)).collect();
                risks.push(self.risk(
                    RiskKind::Opposed,
                    vec![goal],
                    self.reasons(goal, OPPOSED_BY),
                    ask,
                ));
            }
            for other in reading.standing_answers(at, PULLS_AGAINST) {
                let pair = if goal <= other {
                    (goal, other)
                } else {
                    (other, goal)
                };
                if other == goal || !paired.insert(pair) {
                    continue;
                }
                let reasons = self
                    .answers(goal, PULLS_AGAINST)
                    .into_iter()
                    .filter(|answer| answer.to.as_deref() == Some(other))
                    .chain(
                        self.answers(other, PULLS_AGAINST)
                            .into_iter()
                            .filter(|answer| answer.to.as_deref() == Some(goal)),
                    )
                    .map(RiskReason::from)
                    .collect();
                let ask = wanters(goal).into_iter().chain(wanters(other)).collect();
                risks.push(self.risk(RiskKind::Opposed, vec![goal, other], reasons, ask));
            }
        }
        risks
    }

    /// Each seat, in the folder's order, that alone decides [`ONE_SEAT_DECISIONS`] or more decisions
    /// or is the only grant of access to a system some work uses. Only roles are seats; a unit
    /// deciding many things is not one person's desk. All it alone holds is named, since that is what
    /// stops with it. No next move is computed.
    fn one_seat(&self) -> Vec<Risk> {
        let reading = self.reading;
        let mut decides: BTreeMap<usize, Vec<&'a str>> = BTreeMap::new();
        let mut only_grant: BTreeMap<usize, Vec<&'a str>> = BTreeMap::new();
        let mut used: HashSet<&str> = HashSet::new();
        for (at, read) in reading.folder.documents.iter().enumerate() {
            if read.judgement.kind == Some(DocumentType::Work) {
                used.extend(reading.standing_answers(at, USES));
            }
        }
        for (at, read) in reading.folder.documents.iter().enumerate() {
            let seats = |says: &str| -> Vec<usize> {
                reading
                    .standing_answers(at, says)
                    .into_iter()
                    .filter(|seat| self.kind(seat) == Some(DocumentType::Role))
                    .filter_map(|seat| reading.position(seat))
                    .collect()
            };
            match read.judgement.kind {
                Some(DocumentType::Decision) => {
                    let deciding = reading.standing_answers(at, DECIDED_BY);
                    if let ([_], [seat]) = (deciding.as_slice(), seats(DECIDED_BY).as_slice()) {
                        decides.entry(*seat).or_default().push(read.slug.as_str());
                    }
                }
                Some(DocumentType::System) if used.contains(read.slug.as_str()) => {
                    let grants = reading.standing_answers(at, ACCESS_GRANTED_BY);
                    if let ([_], [seat]) = (grants.as_slice(), seats(ACCESS_GRANTED_BY).as_slice())
                    {
                        only_grant
                            .entry(*seat)
                            .or_default()
                            .push(read.slug.as_str());
                    }
                }
                _ => {}
            }
        }
        let seats: BTreeSet<usize> = decides.keys().chain(only_grant.keys()).copied().collect();
        let mut risks = Vec::new();
        for seat_at in seats {
            let Some(seat) = reading.folder.documents.get(seat_at) else {
                continue;
            };
            let seat = seat.slug.as_str();
            let decisions = decides.get(&seat_at).cloned().unwrap_or_default();
            let systems = only_grant.get(&seat_at).cloned().unwrap_or_default();
            if decisions.len() < ONE_SEAT_DECISIONS && systems.is_empty() {
                continue;
            }
            let naming_seat = |slug: &str, says: &str| -> Vec<RiskReason> {
                self.answers(slug, says)
                    .into_iter()
                    .filter(|answer| answer.to.as_deref() == Some(seat))
                    .map(RiskReason::from)
                    .collect()
            };
            let mut reasons = Vec::new();
            for decision in &decisions {
                reasons.extend(naming_seat(decision, DECIDED_BY));
            }
            for system in &systems {
                reasons.extend(naming_seat(system, ACCESS_GRANTED_BY));
            }
            let mut about = vec![seat];
            about.extend(decisions);
            about.extend(systems);
            risks.push(self.risk(RiskKind::OneSeat, about, reasons, BTreeSet::new()));
        }
        risks
    }

    /// The seats whose word on the document `at` would be their own ground, so could confirm a
    /// thin answer there: a role itself; a unit's roles; anything else's doers, owners, deciders
    /// and promisers.
    fn confirmers(&self, at: usize) -> BTreeSet<&'a str> {
        let reading = self.reading;
        let Some(read) = reading.folder.documents.get(at) else {
            return BTreeSet::new();
        };
        match read.judgement.kind {
            Some(DocumentType::Role) => [read.slug.as_str()].into(),
            Some(DocumentType::Unit) => reading
                .folder
                .documents
                .iter()
                .enumerate()
                .filter(|(role_at, role)| {
                    role.judgement.kind == Some(DocumentType::Role)
                        && reading.standing_answers(*role_at, IN).first()
                            == Some(&read.slug.as_str())
                })
                .map(|(_, role)| role.slug.as_str())
                .collect(),
            _ => self
                .ground
                .holders(at)
                .iter()
                .copied()
                .filter(|holder| self.is_seat_or_unit(holder))
                .collect(),
        }
    }

    /// Each document in the folder's order that [`LOAD_BEARING_LINKS`] or more others link to and
    /// that has a thin answer on a relation that bears load ([`bears_load`]).
    fn thin_load_bearing(&self) -> Vec<Risk> {
        let mut thin: HashMap<&str, Vec<RiskReason>> = HashMap::new();
        for answer in self
            .certainty
            .iter()
            .filter(|answer| answer.step == Step::Thin && bears_load(&answer.says))
        {
            thin.entry(answer.slug.as_str())
                .or_default()
                .push(RiskReason::from(answer));
        }
        let mut risks = Vec::new();
        for (at, read) in self.reading.folder.documents.iter().enumerate() {
            let slug = read.slug.as_str();
            if self.linked_from.get(slug).copied().unwrap_or_default() < LOAD_BEARING_LINKS {
                continue;
            }
            let Some(reasons) = thin.remove(slug) else {
                continue;
            };
            risks.push(self.risk(
                RiskKind::ThinLoadBearing,
                vec![slug],
                reasons,
                self.confirmers(at),
            ));
        }
        risks
    }
}

/// The risks of the folder `reading` reads, given every answer's certainty: blocked by days late
/// (most late first, then those due soonest), then differing on the path, opposed, one seat, and
/// thin and load-bearing; within a kind by how many documents link to what it is about, most
/// first, and then in the order each kind finds them (its doc comment). Linear in the claims,
/// each named document found by a binary search over the documents.
pub(crate) fn risks_of(
    reading: &Reading<'_>,
    certainty: &[AnswerCertainty],
    today: &Day,
) -> Vec<Risk> {
    let found = RiskReading::new(reading, certainty);
    let mut risks = found.blocked(today);
    for mut kind in [
        found.differing_on_path(),
        found.opposed(),
        found.one_seat(),
        found.thin_load_bearing(),
    ] {
        kind.sort_by_key(|risk| Reverse(risk.linked_from));
        risks.extend(kind);
    }
    risks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_thin_answer_bears_load_only_on_a_relation_what_links_there_acts_through() {
        for says in [
            DECIDED_BY,
            ACCESS_GRANTED_BY,
            USES,
            NEEDS,
            DUE,
            STATE,
            "owned_by",
        ] {
            assert!(bears_load(says), "{says}");
        }
        // Where a seat sits, who holds it, what something is about and a free fact: nothing that
        // links to the document rests on them, so no sentence could say what would go wrong.
        for says in [
            IN,
            "reports_to",
            "part_of",
            "held_by",
            "ended",
            ABOUT,
            "steps",
            "takes",
            "fact:team size",
        ] {
            assert!(!bears_load(says), "{says}");
        }
    }
}
