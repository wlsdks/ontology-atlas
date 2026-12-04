//! Before a meeting: for the seats a person says will be in the room, the claims of the folder
//! that matter to each (`docs/specs/2026-12-04-organization-before-a-meeting.md`). Every line is
//! read from the overview's own standing answers and lists; nothing here decides a standing
//! answer, a disagreement, a secondhand stance or a past due date a second way.

use std::collections::{HashMap, HashSet};

use serde::Serialize;

use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::organization_document::OpenQuestion;
use crate::overview::{folder_signals, OverviewClaim};
use crate::shape::{Basis, DocumentType, DUE, ENDED, HELD_BY, IN, STATE};
use crate::signals::{commitment_closed, latest_due, past_due, Signals};

const PROMISED_BY: &str = "promised_by";
const PROMISED_TO: &str = "promised_to";
/// The relations whose answer decides, owns or does what their document is about.
const DECIDES: [&str; 3] = ["decided_by", "owned_by", "done_by"];
/// How many of a seat's utterances its last word shows.
const LAST_WORD_SHOWN: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeetingBrief {
    /// Every seat, the most lines first, then by title and slug.
    pub seats: Vec<Seat>,
    /// The slugs of the room that are seats, in the order given, each once.
    pub room: Vec<String>,
    /// Where seats of the room said different standing answers to each other.
    pub between_them: Vec<Place>,
    /// One per seat of the room, in the room's order.
    pub people: Vec<Person>,
}

/// A role document with no standing `ended`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Seat {
    pub slug: String,
    pub title: String,
    /// The standing `held_by` when exactly one stands.
    pub holder: Option<String>,
    /// The standing `in` when exactly one stands.
    pub unit: Option<DocumentReference>,
    /// The lines the brief would hold for this seat alone, `ask` to `saidAbout`.
    pub lines: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentReference {
    pub slug: String,
    pub title: String,
}

/// A place where accounts differ: a document and one of its relations.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Place {
    pub slug: String,
    pub title: String,
    pub says: String,
    pub sides: Vec<Side>,
}

/// One standing answer of a place and the standing claims behind it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Side {
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    pub to: Option<String>,
    pub claims: Vec<OverviewClaim>,
    /// The seats of the room that said it, in the room's order.
    pub said_by: Vec<DocumentReference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub seat: DocumentReference,
    pub ask: Vec<Ask>,
    pub could_settle: Vec<Settle>,
    pub promised: Vec<Promise>,
    pub owed: Vec<Promise>,
    pub said_about: Vec<SaidAbout>,
    pub last_word: Vec<Word>,
    pub last_word_more: usize,
}

/// An open question whose `ask` names the seat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub slug: String,
    pub title: String,
    pub text: String,
}

/// Why a seat could settle a place.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SettleReason {
    /// The seat said one of the standing answers.
    Said,
    /// One of the standing answers names the seat.
    Named,
    /// The seat decides, owns or does what the document is about.
    Decides,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settle {
    pub slug: String,
    pub title: String,
    pub says: String,
    pub sides: Vec<Side>,
    pub why: SettleReason,
    pub through_unit: Option<DocumentReference>,
}

/// An open commitment the seat made or is owed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Promise {
    pub slug: String,
    pub title: String,
    pub due: Option<String>,
    pub state: Option<String>,
    pub past_due: bool,
    pub through_unit: Option<DocumentReference>,
}

/// A secondhand stance about the seat or its unit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaidAbout {
    pub slug: String,
    pub title: String,
    pub says: String,
    pub said_by: Vec<DocumentReference>,
    pub through_unit: Option<DocumentReference>,
}

/// One standing claim the seat itself said.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    pub slug: String,
    pub title: String,
    pub says: String,
    pub answer: String,
    pub to: Option<String>,
    pub claim: OverviewClaim,
    /// How many other standing claims by the seat rest on the same utterance.
    pub also_backs: usize,
}

/// How a link names a seat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Naming<'a> {
    Directly,
    /// The link is to the unit the seat is `in`.
    ThroughUnit(&'a str),
}

impl<'a> Naming<'a> {
    fn unit(self) -> Option<&'a str> {
        match self {
            Naming::Directly => None,
            Naming::ThroughUnit(unit) => Some(unit),
        }
    }
}

struct SeatFacts<'a> {
    slug: &'a str,
    title: &'a str,
    holder: Option<&'a str>,
    unit: Option<&'a str>,
}

impl<'a> SeatFacts<'a> {
    /// Whether one of `targets` names this seat; directly wins over through its unit.
    fn named_by(&self, targets: &[&str]) -> Option<Naming<'a>> {
        if targets.contains(&self.slug) {
            return Some(Naming::Directly);
        }
        let unit = self.unit?;
        targets.contains(&unit).then_some(Naming::ThroughUnit(unit))
    }
}

/// One standing answer and the standing claims behind it.
struct StandingAnswer<'a> {
    answer: &'a str,
    is_link: bool,
    claims: Vec<&'a Claim>,
}

impl StandingAnswer<'_> {
    fn said_by(&self, seat: &str) -> bool {
        self.claims
            .iter()
            .any(|claim| claim.basis == Basis::Said && claim.by.as_deref() == Some(seat))
    }
}

/// A place of the overview's accounts-differ list, with what each seat is matched against.
struct DisputedPlace<'a> {
    slug: &'a str,
    says: &'static str,
    answers: Vec<StandingAnswer<'a>>,
    /// The standing answers' targets.
    targets: Vec<&'a str>,
    /// The standing targets of `decided_by`, `owned_by` and `done_by` on the same document.
    deciders: Vec<&'a str>,
}

impl<'a> DisputedPlace<'a> {
    /// Why `seat` could settle this place, and the unit it is named through. First match wins.
    fn settle_reason(&self, seat: &SeatFacts<'a>) -> Option<(SettleReason, Option<&'a str>)> {
        if self.answers.iter().any(|answer| answer.said_by(seat.slug)) {
            return Some((SettleReason::Said, None));
        }
        if let Some(naming) = seat.named_by(&self.targets) {
            return Some((SettleReason::Named, naming.unit()));
        }
        seat.named_by(&self.deciders)
            .map(|naming| (SettleReason::Decides, naming.unit()))
    }

    /// Whether two different standing answers each have a `said` claim by a different seat of
    /// `room`.
    fn between(&self, room: &[&SeatFacts<'_>]) -> bool {
        let speakers: Vec<Vec<&str>> = self
            .answers
            .iter()
            .map(|answer| {
                room.iter()
                    .map(|seat| seat.slug)
                    .filter(|seat| answer.said_by(seat))
                    .collect()
            })
            .collect();
        speakers.iter().enumerate().any(|(at, left)| {
            speakers.iter().skip(at + 1).any(|right| {
                left.iter()
                    .any(|first| right.iter().any(|second| first != second))
            })
        })
    }
}

/// A commitment that is neither done nor dropped.
struct OpenCommitment<'a> {
    slug: &'a str,
    promised_by: Vec<&'a str>,
    promised_to: Vec<&'a str>,
    due: Option<&'a str>,
    state: Option<&'a str>,
    past_due: bool,
}

/// What a seat's sections hold, as places in the folder's lists.
#[derive(Default)]
struct Sections<'a> {
    ask: Vec<(&'a str, &'a OpenQuestion)>,
    could_settle: Vec<(usize, SettleReason, Option<&'a str>)>,
    promised: Vec<(usize, Option<&'a str>)>,
    owed: Vec<(usize, Option<&'a str>)>,
    said_about: Vec<(usize, Option<&'a str>)>,
}

impl Sections<'_> {
    fn lines(&self) -> usize {
        self.ask.len()
            + self.could_settle.len()
            + self.promised.len()
            + self.owed.len()
            + self.said_about.len()
    }
}

/// The folder as the brief reads it: its standing claims and the overview's lists.
struct Reading<'a> {
    folder: &'a FolderRead,
    signals: Signals,
    asks: HashMap<&'a str, Vec<(&'a str, &'a OpenQuestion)>>,
}

impl<'a> Reading<'a> {
    fn new(folder: &'a FolderRead, today: &str) -> Self {
        let mut asks: HashMap<&str, Vec<(&str, &OpenQuestion)>> = HashMap::new();
        for read in folder
            .documents
            .iter()
            .filter(|read| read.judgement.kind.is_some())
        {
            for question in &read.document.open_questions {
                if let Some(ask) = question.ask.as_deref() {
                    asks.entry(ask)
                        .or_default()
                        .push((read.slug.as_str(), question));
                }
            }
        }
        Self {
            folder,
            signals: folder_signals(folder, today),
            asks,
        }
    }

    fn title_of(&self, slug: &'a str) -> &'a str {
        self.folder.title_of(slug)
    }

    fn reference(&self, slug: &str) -> DocumentReference {
        DocumentReference {
            slug: slug.to_string(),
            title: self.folder.title_of(slug).to_string(),
        }
    }

    /// The standing claims of document `at`, in its order.
    fn standing_claims(&self, at: usize) -> impl Iterator<Item = &'a Claim> + '_ {
        let claims: &'a [Claim] = self
            .folder
            .documents
            .get(at)
            .map(|read| read.judgement.claims.as_slice())
            .unwrap_or_default();
        let status = self.signals.status.get(at);
        claims
            .iter()
            .enumerate()
            .filter(move |(position, _)| {
                status.and_then(|status| status.get(*position)) == Some(&None)
            })
            .map(|(_, claim)| claim)
    }

    fn standing(&self, at: usize, says: &str) -> Vec<&'a Claim> {
        self.standing_claims(at)
            .filter(|claim| claim.says == says)
            .collect()
    }

    fn position(&self, slug: &str) -> Option<usize> {
        self.folder
            .documents
            .binary_search_by(|read| read.slug.as_str().cmp(slug))
            .ok()
    }

    /// The seats in slug order.
    fn seats(&self) -> Vec<SeatFacts<'a>> {
        self.folder
            .documents
            .iter()
            .enumerate()
            .filter(|(at, read)| {
                read.judgement.kind == Some(DocumentType::Role)
                    && self.standing(*at, ENDED).is_empty()
            })
            .map(|(at, read)| SeatFacts {
                slug: read.slug.as_str(),
                title: self.title_of(read.slug.as_str()),
                holder: only_answer(&self.standing(at, HELD_BY)),
                unit: only_answer(&self.standing(at, IN)),
            })
            .collect()
    }

    fn disputed_places(&self) -> Vec<DisputedPlace<'a>> {
        self.signals
            .accounts_differ
            .iter()
            .filter_map(|row| {
                let at = self.position(&row.slug)?;
                let claims = self.standing(at, &row.says);
                let says = claims.first()?.says;
                let mut answers: Vec<StandingAnswer<'a>> = Vec::new();
                for claim in claims {
                    match answers
                        .iter_mut()
                        .find(|answer| answer.answer == claim.answer)
                    {
                        Some(answer) => answer.claims.push(claim),
                        None => answers.push(StandingAnswer {
                            answer: &claim.answer,
                            is_link: claim.is_link,
                            claims: vec![claim],
                        }),
                    }
                }
                let targets = answers
                    .iter()
                    .filter(|answer| answer.is_link)
                    .map(|answer| answer.answer)
                    .collect();
                let deciders = DECIDES
                    .iter()
                    .flat_map(|decides| self.standing(at, decides))
                    .filter(|claim| claim.is_link)
                    .map(|claim| claim.answer.as_str())
                    .collect();
                Some(DisputedPlace {
                    slug: self.folder.documents.get(at)?.slug.as_str(),
                    says,
                    answers,
                    targets,
                    deciders,
                })
            })
            .collect()
    }

    /// The open commitments, past due first, then by date with no date last, then by slug.
    fn open_commitments(&self, today: &str) -> Vec<OpenCommitment<'a>> {
        let targets = |claims: Vec<&'a Claim>| -> Vec<&'a str> {
            claims
                .into_iter()
                .map(|claim| claim.answer.as_str())
                .collect()
        };
        let mut commitments: Vec<OpenCommitment<'a>> = self
            .folder
            .documents
            .iter()
            .enumerate()
            .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Commitment))
            .filter_map(|(at, read)| {
                let due = self.standing(at, DUE);
                let state = self.standing(at, STATE);
                if commitment_closed(&state) {
                    return None;
                }
                Some(OpenCommitment {
                    slug: read.slug.as_str(),
                    promised_by: targets(self.standing(at, PROMISED_BY)),
                    promised_to: targets(self.standing(at, PROMISED_TO)),
                    due: latest_due(&due),
                    state: state.first().map(|claim| claim.answer.as_str()),
                    past_due: past_due(&due, &state, today).is_some(),
                })
            })
            .collect();
        commitments.sort_by_key(|commitment| {
            (
                !commitment.past_due,
                commitment.due.is_none(),
                commitment.due,
                commitment.slug,
            )
        });
        commitments
    }

    fn sections(
        &self,
        seat: &SeatFacts<'a>,
        places: &[DisputedPlace<'a>],
        between: &HashSet<usize>,
        commitments: &[OpenCommitment<'a>],
    ) -> Sections<'a> {
        let ask = self.asks.get(seat.slug).cloned().unwrap_or_default();
        let could_settle = places
            .iter()
            .enumerate()
            .filter(|(at, _)| !between.contains(at))
            .filter_map(|(at, place)| {
                let (why, unit) = place.settle_reason(seat)?;
                Some((at, why, unit))
            })
            .collect();
        let said_about = self
            .signals
            .secondhand
            .iter()
            .enumerate()
            .filter_map(|(at, row)| {
                let naming = seat.named_by(&[row.about.as_str()])?;
                Some((at, naming.unit()))
            })
            .collect();
        Sections {
            ask,
            could_settle,
            promised: naming_commitments(seat, commitments, |commitment| &commitment.promised_by),
            owed: naming_commitments(seat, commitments, |commitment| &commitment.promised_to),
            said_about,
        }
    }

    fn sides(&self, place: &DisputedPlace<'a>, room: &[&SeatFacts<'a>]) -> Vec<Side> {
        place
            .answers
            .iter()
            .map(|answer| Side {
                answer: self.answer_text(answer.answer, answer.is_link),
                to: answer.is_link.then(|| answer.answer.to_string()),
                claims: answer
                    .claims
                    .iter()
                    .map(|claim| OverviewClaim::from(*claim))
                    .collect(),
                said_by: room
                    .iter()
                    .filter(|seat| answer.said_by(seat.slug))
                    .map(|seat| self.reference(seat.slug))
                    .collect(),
            })
            .collect()
    }

    fn answer_text(&self, answer: &'a str, is_link: bool) -> String {
        if is_link {
            self.title_of(answer).to_string()
        } else {
            answer.to_string()
        }
    }

    /// The standing claims `seat` said, newest first then by slug.
    fn words(&self, seat: &str) -> Vec<(&'a str, &'a Claim)> {
        let mut words: Vec<(&str, &Claim)> = self
            .folder
            .documents
            .iter()
            .enumerate()
            .flat_map(|(at, read)| {
                self.standing_claims(at)
                    .filter(|claim| claim.basis == Basis::Said && claim.by.as_deref() == Some(seat))
                    .map(move |claim| (read.slug.as_str(), claim))
                    .collect::<Vec<_>>()
            })
            .collect();
        words.sort_by(|(left_slug, left), (right_slug, right)| {
            right.when.cmp(&left.when).then(left_slug.cmp(right_slug))
        });
        words
    }

    /// What `seat` said, one row per utterance: claims with the same source, quote and day are
    /// one utterance, shown by its first claim in [`Self::words`]' order, with how many other
    /// claims rest on it.
    fn utterances(&self, seat: &str) -> Vec<(&'a str, &'a Claim, usize)> {
        let mut utterances: Vec<(&str, &Claim, usize)> = Vec::new();
        let mut seen: HashMap<(&str, &str, &str), usize> = HashMap::new();
        for (slug, claim) in self.words(seat) {
            let key = (
                claim.source.as_str(),
                claim.quote.as_str(),
                claim.when.as_str(),
            );
            match seen.get(&key).and_then(|at| utterances.get_mut(*at)) {
                Some((_, _, also_backs)) => *also_backs += 1,
                None => {
                    seen.insert(key, utterances.len());
                    utterances.push((slug, claim, 0));
                }
            }
        }
        utterances
    }

    fn word(&self, slug: &'a str, claim: &'a Claim, also_backs: usize) -> Word {
        Word {
            slug: slug.to_string(),
            title: self.title_of(slug).to_string(),
            says: claim.says.to_string(),
            answer: self.answer_text(&claim.answer, claim.is_link),
            to: claim.is_link.then(|| claim.answer.clone()),
            claim: OverviewClaim::from(claim),
            also_backs,
        }
    }

    fn promise(&self, commitment: &OpenCommitment<'a>, unit: Option<&str>) -> Promise {
        Promise {
            slug: commitment.slug.to_string(),
            title: self.title_of(commitment.slug).to_string(),
            due: commitment.due.map(str::to_string),
            state: commitment.state.map(str::to_string),
            past_due: commitment.past_due,
            through_unit: unit.map(|unit| self.reference(unit)),
        }
    }
}

/// The commitments whose `side` names `seat`, with the unit it is named through.
fn naming_commitments<'a, 'b>(
    seat: &SeatFacts<'a>,
    commitments: &'b [OpenCommitment<'a>],
    side: impl Fn(&'b OpenCommitment<'a>) -> &'b Vec<&'a str>,
) -> Vec<(usize, Option<&'a str>)> {
    commitments
        .iter()
        .enumerate()
        .filter_map(|(at, commitment)| {
            let naming = seat.named_by(side(commitment))?;
            Some((at, naming.unit()))
        })
        .collect()
}

/// The one answer of `claims` when exactly one distinct answer stands.
fn only_answer<'a>(claims: &[&'a Claim]) -> Option<&'a str> {
    let first = claims.first()?.answer.as_str();
    claims
        .iter()
        .all(|claim| claim.answer == first)
        .then_some(first)
}

/// The brief of the folder on `today` for the seats named in `room`. Linear in the folder's
/// claims for the reading, then in seats times the overview's lists for each seat's line count.
pub fn meeting_brief(folder: &FolderRead, room: &[String], today: &str) -> MeetingBrief {
    let reading = Reading::new(folder, today);
    let seats = reading.seats();
    let places = reading.disputed_places();
    let commitments = reading.open_commitments(today);
    let seat_at: HashMap<&str, usize> = seats
        .iter()
        .enumerate()
        .map(|(at, seat)| (seat.slug, at))
        .collect();
    let mut in_room: Vec<&SeatFacts<'_>> = Vec::new();
    for slug in room {
        let Some(seat) = seat_at.get(slug.as_str()).and_then(|at| seats.get(*at)) else {
            continue;
        };
        if !in_room.iter().any(|known| known.slug == seat.slug) {
            in_room.push(seat);
        }
    }
    let between: HashSet<usize> = places
        .iter()
        .enumerate()
        .filter(|(_, place)| place.between(&in_room))
        .map(|(at, _)| at)
        .collect();
    let alone = HashSet::new();
    let mut seat_list: Vec<Seat> = seats
        .iter()
        .map(|seat| Seat {
            slug: seat.slug.to_string(),
            title: seat.title.to_string(),
            holder: seat.holder.map(str::to_string),
            unit: seat.unit.map(|unit| reading.reference(unit)),
            lines: reading
                .sections(seat, &places, &alone, &commitments)
                .lines(),
        })
        .collect();
    seat_list.sort_by(|left, right| {
        right
            .lines
            .cmp(&left.lines)
            .then_with(|| left.title.cmp(&right.title))
            .then_with(|| left.slug.cmp(&right.slug))
    });
    let between_them = places
        .iter()
        .enumerate()
        .filter(|(at, _)| between.contains(at))
        .map(|(_, place)| Place {
            slug: place.slug.to_string(),
            title: reading.title_of(place.slug).to_string(),
            says: place.says.to_string(),
            sides: reading.sides(place, &in_room),
        })
        .collect();
    let people = in_room
        .iter()
        .map(|seat| {
            let sections = reading.sections(seat, &places, &between, &commitments);
            let utterances = reading.utterances(seat.slug);
            Person {
                seat: reading.reference(seat.slug),
                ask: sections
                    .ask
                    .iter()
                    .map(|(slug, question)| Ask {
                        slug: slug.to_string(),
                        title: reading.title_of(slug).to_string(),
                        text: question.text.clone(),
                    })
                    .collect(),
                could_settle: sections
                    .could_settle
                    .iter()
                    .filter_map(|(at, why, unit)| {
                        let place = places.get(*at)?;
                        Some(Settle {
                            slug: place.slug.to_string(),
                            title: reading.title_of(place.slug).to_string(),
                            says: place.says.to_string(),
                            sides: reading.sides(place, &in_room),
                            why: *why,
                            through_unit: unit.map(|unit| reading.reference(unit)),
                        })
                    })
                    .collect(),
                promised: sections
                    .promised
                    .iter()
                    .filter_map(|(at, unit)| Some(reading.promise(commitments.get(*at)?, *unit)))
                    .collect(),
                owed: sections
                    .owed
                    .iter()
                    .filter_map(|(at, unit)| Some(reading.promise(commitments.get(*at)?, *unit)))
                    .collect(),
                said_about: sections
                    .said_about
                    .iter()
                    .filter_map(|(at, unit)| {
                        let row = reading.signals.secondhand.get(*at)?;
                        Some(SaidAbout {
                            slug: row.slug.clone(),
                            title: folder.title_of(&row.slug).to_string(),
                            says: row.says.clone(),
                            said_by: row
                                .said_by
                                .iter()
                                .map(|speaker| reading.reference(speaker))
                                .collect(),
                            through_unit: unit.map(|unit| reading.reference(unit)),
                        })
                    })
                    .collect(),
                last_word: utterances
                    .iter()
                    .take(LAST_WORD_SHOWN)
                    .map(|(slug, claim, also_backs)| reading.word(slug, claim, *also_backs))
                    .collect(),
                last_word_more: utterances.len().saturating_sub(LAST_WORD_SHOWN),
            }
        })
        .collect();
    MeetingBrief {
        seats: seat_list,
        room: in_room.iter().map(|seat| seat.slug.to_string()).collect(),
        between_them,
        people,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";
    const LEAD: &str = "organization/roles/lead";
    const FINANCE: &str = "organization/roles/finance";
    const CLERK: &str = "organization/roles/clerk";
    const TEAM: &str = "organization/units/team";

    /// A claim's lines: said by `by` when given, written otherwise; an answer that is a slug is a
    /// link.
    fn claim(says: &str, answer: &str, by: Option<&str>, when: &str) -> String {
        let key = if answer.starts_with("organization/") {
            "to"
        } else {
            "value"
        };
        let basis = match by {
            Some(by) => format!("basis: said\n    by: {by}"),
            None => "basis: written".to_string(),
        };
        format!(
            "  - says: {says}\n    {key}: {answer}\n    {basis}\n    when: {when}\n    source: sources/notes.md\n    quote: \"{says} {answer}\"\n"
        )
    }

    fn written(says: &str, answer: &str) -> String {
        claim(says, answer, None, "2025-06-01")
    }

    fn said(says: &str, answer: &str, by: &str) -> String {
        claim(says, answer, Some(by), "2026-11-12")
    }

    /// `claim` as heard in `source` in the words `quote`.
    fn spoken(claim: String, source: &str, quote: &str) -> String {
        claim
            .lines()
            .map(|line| {
                if line.starts_with("    source:") {
                    format!("    source: {source}\n")
                } else if line.starts_with("    quote:") {
                    format!("    quote: \"{quote}\"\n")
                } else {
                    format!("{line}\n")
                }
            })
            .collect()
    }

    fn ruled_out(claim: String) -> String {
        format!("{claim}    ruled_out: 2026-11-21\n")
    }

    fn document(kind: &str, title: &str, claims: &[String], questions: &[&str]) -> String {
        let claims = if claims.is_empty() {
            " []\n".to_string()
        } else {
            format!("\n{}", claims.concat())
        };
        let questions: String = questions
            .iter()
            .map(|question| format!("- {question}\n"))
            .collect();
        format!(
            "---\ntype: {kind}\ntitle: {title}\nsummary: S.\nclaims:{claims}---\n\n## Summary\n\n## Open questions\n{questions}\n## My reading\n"
        )
    }

    /// The lead in the team, the finance seat, and the team itself, with `more` documents.
    fn folder_with(more: Vec<(&str, String)>) -> FolderRead {
        let mut documents = vec![
            (LEAD, document("role", "Lead", &[written("in", TEAM)], &[])),
            (FINANCE, document("role", "Finance", &[], &[])),
            (TEAM, document("unit", "Team", &[], &[])),
        ];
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

    /// As [`folder_with`], holding the test to documents whose every claim is read.
    fn clean_folder(more: Vec<(&str, String)>) -> FolderRead {
        let folder = folder_with(more);
        let problems: Vec<_> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .collect();
        assert!(problems.is_empty(), "{problems:?}");
        folder
    }

    fn brief(folder: &FolderRead, room: &[&str]) -> MeetingBrief {
        let room: Vec<String> = room.iter().map(|slug| slug.to_string()).collect();
        meeting_brief(folder, &room, TODAY)
    }

    fn person<'a>(brief: &'a MeetingBrief, seat: &str) -> &'a Person {
        brief
            .people
            .iter()
            .find(|person| person.seat.slug == seat)
            .unwrap()
    }

    fn reference(slug: &str, title: &str) -> DocumentReference {
        DocumentReference {
            slug: slug.into(),
            title: title.into(),
        }
    }

    fn settle_rows(person: &Person) -> Vec<(&str, &str, SettleReason, Option<&str>)> {
        person
            .could_settle
            .iter()
            .map(|settle| {
                (
                    settle.slug.as_str(),
                    settle.says.as_str(),
                    settle.why,
                    settle.through_unit.as_ref().map(|unit| unit.slug.as_str()),
                )
            })
            .collect()
    }

    const THRESHOLD: &str = "organization/decisions/threshold";

    /// Two seats who said different standing answers to one relation.
    fn two_seats_disagree() -> FolderRead {
        clean_folder(vec![(
            THRESHOLD,
            document(
                "decision",
                "Threshold",
                &[
                    said("threshold", "500", LEAD),
                    said("threshold", "700", FINANCE),
                ],
                &[],
            ),
        )])
    }

    #[test]
    fn two_seats_in_the_room_who_said_different_answers_are_between_them_and_under_neither() {
        let folder = two_seats_disagree();
        let both = brief(&folder, &[LEAD, FINANCE]);
        assert_eq!(both.between_them.len(), 1);
        let place = &both.between_them[0];
        assert_eq!(
            (
                place.slug.as_str(),
                place.title.as_str(),
                place.says.as_str()
            ),
            (THRESHOLD, "Threshold", "threshold")
        );
        let sides: Vec<(&str, &Vec<DocumentReference>)> = place
            .sides
            .iter()
            .map(|side| (side.answer.as_str(), &side.said_by))
            .collect();
        assert_eq!(
            sides,
            [
                ("500", &vec![reference(LEAD, "Lead")]),
                ("700", &vec![reference(FINANCE, "Finance")]),
            ]
        );
        assert_eq!(place.sides[0].claims[0].quote, "threshold 500");
        for seat in [LEAD, FINANCE] {
            assert_eq!(settle_rows(person(&both, seat)), []);
        }

        let alone = brief(&folder, &[LEAD]);
        assert_eq!(alone.between_them, []);
        assert_eq!(
            settle_rows(person(&alone, LEAD)),
            [(THRESHOLD, "threshold", SettleReason::Said, None)]
        );
    }

    #[test]
    fn a_disagreement_is_between_them_only_when_different_seats_of_the_room_said_each_side() {
        let one_speaker_said_both = clean_folder(vec![(
            THRESHOLD,
            document(
                "decision",
                "Threshold",
                &[
                    said("threshold", "500", LEAD),
                    claim("threshold", "700", Some(LEAD), "2026-11-12"),
                ],
                &[],
            ),
        )]);
        let room = brief(&one_speaker_said_both, &[LEAD, FINANCE]);
        assert_eq!(room.between_them, []);
        assert_eq!(
            settle_rows(person(&room, LEAD)),
            [(THRESHOLD, "threshold", SettleReason::Said, None)]
        );

        let other_side_outside_the_room = clean_folder(vec![
            (CLERK, document("role", "Clerk", &[], &[])),
            (
                THRESHOLD,
                document(
                    "decision",
                    "Threshold",
                    &[
                        said("threshold", "500", LEAD),
                        said("threshold", "700", FINANCE),
                    ],
                    &[],
                ),
            ),
        ]);
        let room = brief(&other_side_outside_the_room, &[LEAD, CLERK]);
        assert_eq!(room.between_them, []);
        assert_eq!(
            settle_rows(person(&room, LEAD)),
            [(THRESHOLD, "threshold", SettleReason::Said, None)]
        );
    }

    #[test]
    fn a_seat_is_a_role_that_has_not_ended_with_its_one_holder_and_unit() {
        let folder = clean_folder(vec![
            (
                CLERK,
                document("role", "Clerk", &[written("ended", "2026-01-01")], &[]),
            ),
            (
                "organization/roles/old",
                document(
                    "role",
                    "Old",
                    &[
                        ruled_out(written("ended", "2026-01-01")),
                        written("held_by", "Rui"),
                        written("in", TEAM),
                    ],
                    &[],
                ),
            ),
            (
                "organization/roles/shared",
                document(
                    "role",
                    "Shared",
                    &[
                        written("held_by", "Ana"),
                        written("held_by", "Bo"),
                        written("in", "organization/units/east"),
                        written("in", "organization/units/west"),
                    ],
                    &[],
                ),
            ),
            (
                "organization/units/east",
                document("unit", "East", &[], &[]),
            ),
            (
                "organization/units/west",
                document("unit", "West", &[], &[]),
            ),
        ]);
        let answer = brief(&folder, &[]);
        let seats: Vec<(&str, Option<&str>, Option<&str>)> = answer
            .seats
            .iter()
            .map(|seat| {
                (
                    seat.slug.as_str(),
                    seat.holder.as_deref(),
                    seat.unit.as_ref().map(|unit| unit.title.as_str()),
                )
            })
            .collect();
        assert_eq!(
            seats,
            [
                (FINANCE, None, None),
                (LEAD, None, Some("Team")),
                ("organization/roles/old", Some("Rui"), Some("Team")),
                ("organization/roles/shared", None, None),
            ]
        );
    }

    #[test]
    fn seats_with_more_lines_come_first_then_by_title() {
        let folder = clean_folder(vec![
            (
                "organization/roles/a-zed",
                document("role", "Zed", &[], &[]),
            ),
            (
                "organization/systems/ledger",
                document(
                    "system",
                    "Ledger",
                    &[],
                    &["Who owns it? (ask organization/roles/finance)"],
                ),
            ),
        ]);
        let answer = brief(&folder, &[]);
        let order: Vec<(&str, usize)> = answer
            .seats
            .iter()
            .map(|seat| (seat.slug.as_str(), seat.lines))
            .collect();
        assert_eq!(
            order,
            [(FINANCE, 1), (LEAD, 0), ("organization/roles/a-zed", 0)]
        );
    }

    #[test]
    fn the_room_keeps_the_seats_given_in_order_once_and_drops_the_rest() {
        let folder = clean_folder(vec![(
            CLERK,
            document("role", "Clerk", &[written("ended", "2026-01-01")], &[]),
        )]);
        let answer = brief(
            &folder,
            &[
                "organization/roles/nobody",
                CLERK,
                FINANCE,
                TEAM,
                LEAD,
                FINANCE,
            ],
        );
        assert_eq!(answer.room, [FINANCE, LEAD]);
        let people: Vec<&str> = answer
            .people
            .iter()
            .map(|person| person.seat.slug.as_str())
            .collect();
        assert_eq!(people, [FINANCE, LEAD]);
    }

    #[test]
    fn ask_lists_the_open_questions_that_name_the_seat_and_not_another() {
        let folder = clean_folder(vec![(
            "organization/systems/ledger",
            document(
                "system",
                "Ledger",
                &[],
                &[
                    "Who owns it? (ask organization/roles/lead)",
                    "Who pays for it? (ask organization/roles/finance)",
                ],
            ),
        )]);
        let answer = brief(&folder, &[LEAD]);
        assert_eq!(
            person(&answer, LEAD).ask,
            [Ask {
                slug: "organization/systems/ledger".into(),
                title: "Ledger".into(),
                text: "Who owns it?".into(),
            }]
        );
    }

    #[test]
    fn could_settle_says_why_and_the_first_reason_wins() {
        let decision =
            |slug: &'static str, claims: &[String]| (slug, document("decision", slug, claims, &[]));
        let folder = clean_folder(vec![
            decision(
                "organization/decisions/a-said",
                &[said("threshold", "500", LEAD), written("threshold", "700")],
            ),
            decision(
                "organization/decisions/b-named",
                &[written("decided_by", LEAD), written("decided_by", FINANCE)],
            ),
            decision(
                "organization/decisions/c-named-through-the-unit",
                &[written("decided_by", TEAM), written("decided_by", FINANCE)],
            ),
            decision(
                "organization/decisions/d-decides",
                &[
                    written("threshold", "1"),
                    written("threshold", "2"),
                    written("decided_by", LEAD),
                ],
            ),
            decision(
                "organization/decisions/e-someone-else-decides",
                &[
                    written("threshold", "1"),
                    written("threshold", "2"),
                    written("decided_by", FINANCE),
                ],
            ),
            decision(
                "organization/decisions/f-said-and-named",
                &[
                    said("decided_by", LEAD, LEAD),
                    written("decided_by", FINANCE),
                ],
            ),
        ]);
        let answer = brief(&folder, &[LEAD]);
        assert_eq!(
            settle_rows(person(&answer, LEAD)),
            [
                (
                    "organization/decisions/a-said",
                    "threshold",
                    SettleReason::Said,
                    None
                ),
                (
                    "organization/decisions/b-named",
                    "decided_by",
                    SettleReason::Named,
                    None
                ),
                (
                    "organization/decisions/c-named-through-the-unit",
                    "decided_by",
                    SettleReason::Named,
                    Some(TEAM)
                ),
                (
                    "organization/decisions/d-decides",
                    "threshold",
                    SettleReason::Decides,
                    None
                ),
                (
                    "organization/decisions/f-said-and-named",
                    "decided_by",
                    SettleReason::Said,
                    None
                ),
            ]
        );
    }

    #[test]
    fn promised_and_owed_list_open_commitments_past_due_first_then_by_date() {
        let commitment = |slug: &'static str, claims: &[String]| {
            (slug, document("commitment", slug, claims, &[]))
        };
        let folder = clean_folder(vec![
            commitment(
                "organization/commitments/done",
                &[written("promised_by", LEAD), written("state", "done")],
            ),
            commitment(
                "organization/commitments/dropped",
                &[
                    written("promised_by", LEAD),
                    claim("state", "promised", None, "2026-11-01"),
                    claim("state", "dropped", None, "2026-11-20"),
                ],
            ),
            commitment(
                "organization/commitments/late",
                &[
                    written("promised_by", LEAD),
                    written("due", "2026-11-01"),
                    written("state", "promised"),
                ],
            ),
            commitment(
                "organization/commitments/later",
                &[written("promised_by", TEAM), written("due", "2026-12-10")],
            ),
            commitment(
                "organization/commitments/sooner",
                &[written("promised_by", LEAD), written("due", "2026-12-01")],
            ),
            commitment(
                "organization/commitments/undated",
                &[written("promised_by", LEAD)],
            ),
            commitment(
                "organization/commitments/by-finance",
                &[
                    written("promised_by", FINANCE),
                    written("promised_to", LEAD),
                    written("state", "asked"),
                ],
            ),
        ]);
        let answer = brief(&folder, &[LEAD]);
        let lead = person(&answer, LEAD);
        let rows = |promises: &[Promise]| -> Vec<(String, Option<String>, bool, Option<String>)> {
            promises
                .iter()
                .map(|promise| {
                    (
                        promise.slug.replace("organization/commitments/", ""),
                        promise.due.clone(),
                        promise.past_due,
                        promise.through_unit.as_ref().map(|unit| unit.title.clone()),
                    )
                })
                .collect()
        };
        assert_eq!(
            rows(&lead.promised),
            [
                ("late".into(), Some("2026-11-01".into()), true, None),
                ("sooner".into(), Some("2026-12-01".into()), false, None),
                (
                    "later".into(),
                    Some("2026-12-10".into()),
                    false,
                    Some("Team".into())
                ),
                ("undated".into(), None, false, None),
            ]
        );
        assert_eq!(lead.promised[0].state.as_deref(), Some("promised"));
        assert_eq!(rows(&lead.owed), [("by-finance".into(), None, false, None)]);
        assert_eq!(lead.owed[0].state.as_deref(), Some("asked"));
    }

    #[test]
    fn said_about_lists_secondhand_stances_on_the_seat_or_its_unit_but_not_its_own() {
        let goal =
            |slug: &'static str, claims: &[String]| (slug, document("goal", slug, claims, &[]));
        let folder = clean_folder(vec![
            goal(
                "organization/goals/a-about-the-lead",
                &[said("wanted_by", LEAD, FINANCE)],
            ),
            goal(
                "organization/goals/b-about-the-team",
                &[said("opposed_by", TEAM, FINANCE)],
            ),
            goal(
                "organization/goals/c-the-lead-said-it",
                &[said("wanted_by", LEAD, LEAD)],
            ),
            goal(
                "organization/goals/d-about-finance",
                &[said("wanted_by", FINANCE, LEAD)],
            ),
        ]);
        let answer = brief(&folder, &[LEAD]);
        let rows: Vec<(&str, &str, Vec<&str>, Option<&str>)> = person(&answer, LEAD)
            .said_about
            .iter()
            .map(|row| {
                (
                    row.slug.as_str(),
                    row.says.as_str(),
                    row.said_by.iter().map(|by| by.title.as_str()).collect(),
                    row.through_unit.as_ref().map(|unit| unit.slug.as_str()),
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (
                    "organization/goals/a-about-the-lead",
                    "wanted_by",
                    vec!["Finance"],
                    None
                ),
                (
                    "organization/goals/b-about-the-team",
                    "opposed_by",
                    vec!["Finance"],
                    Some(TEAM)
                ),
            ]
        );
    }

    #[test]
    fn the_last_word_is_the_seats_own_standing_claims_newest_first_five_at_most() {
        let stance = |slug: &'static str, when: &str| {
            (
                slug,
                document(
                    "goal",
                    slug,
                    &[spoken(
                        claim("wanted_by", TEAM, Some(LEAD), when),
                        "sources/notes.md",
                        slug,
                    )],
                    &[],
                ),
            )
        };
        let folder = clean_folder(vec![
            stance("organization/goals/a", "2026-11-01"),
            stance("organization/goals/b", "2026-11-05"),
            stance("organization/goals/c", "2026-11-05"),
            stance("organization/goals/d", "2026-11-03"),
            stance("organization/goals/e", "2026-11-04"),
            stance("organization/goals/f", "2026-11-02"),
            stance("organization/goals/g", "2026-10-01"),
            (
                "organization/goals/ruled",
                document(
                    "goal",
                    "Ruled",
                    &[ruled_out(claim(
                        "wanted_by",
                        TEAM,
                        Some(LEAD),
                        "2026-11-24",
                    ))],
                    &[],
                ),
            ),
            (
                "organization/goals/finance-said",
                document(
                    "goal",
                    "Finance said",
                    &[claim("wanted_by", TEAM, Some(FINANCE), "2026-11-24")],
                    &[],
                ),
            ),
        ]);
        let answer = brief(&folder, &[LEAD]);
        let lead = person(&answer, LEAD);
        let words: Vec<&str> = lead
            .last_word
            .iter()
            .map(|word| word.slug.trim_start_matches("organization/goals/"))
            .collect();
        assert_eq!(words, ["b", "c", "e", "d", "f"]);
        assert_eq!(lead.last_word_more, 2);
        let first = &lead.last_word[0];
        assert_eq!(
            (
                first.says.as_str(),
                first.answer.as_str(),
                first.to.as_deref()
            ),
            ("wanted_by", "Team", Some(TEAM))
        );
        assert_eq!(first.claim.by.as_deref(), Some(LEAD));
    }

    #[test]
    fn the_last_word_folds_claims_that_rest_on_one_utterance_and_counts_utterances() {
        const WORDS: &str = "I will send the report by December 1.";
        let meeting = |says: &str, answer: &str, by: &str, when: &str| {
            spoken(
                claim(says, answer, Some(by), when),
                "sources/meeting.md",
                WORDS,
            )
        };
        let goal =
            |slug: &'static str, claims: Vec<String>| (slug, document("goal", slug, &claims, &[]));
        let folder = clean_folder(vec![
            (
                "organization/commitments/report",
                document(
                    "commitment",
                    "Report",
                    &[
                        meeting("promised_by", LEAD, LEAD, "2026-11-12"),
                        meeting("due", "2026-12-01", LEAD, "2026-11-12"),
                        meeting("state", "promised", LEAD, "2026-11-12"),
                    ],
                    &[],
                ),
            ),
            goal(
                "organization/goals/speed",
                vec![meeting("wanted_by", TEAM, LEAD, "2026-11-12")],
            ),
            goal(
                "organization/goals/a-another-file",
                vec![spoken(
                    claim("wanted_by", TEAM, Some(LEAD), "2026-11-12"),
                    "sources/call.md",
                    WORDS,
                )],
            ),
            goal(
                "organization/goals/b-another-day",
                vec![meeting("wanted_by", TEAM, LEAD, "2026-11-13")],
            ),
            goal(
                "organization/goals/c-another-seat",
                vec![meeting("wanted_by", TEAM, FINANCE, "2026-11-12")],
            ),
            goal(
                "organization/goals/d",
                vec![claim("wanted_by", TEAM, Some(LEAD), "2026-11-01")],
            ),
            goal(
                "organization/goals/e",
                vec![claim("wanted_by", TEAM, Some(LEAD), "2026-11-02")],
            ),
            goal(
                "organization/goals/f",
                vec![claim("wanted_by", TEAM, Some(LEAD), "2026-11-03")],
            ),
        ]);
        let answer = brief(&folder, &[LEAD, FINANCE]);
        let rows = |seat: &str| -> Vec<(String, String, usize)> {
            person(&answer, seat)
                .last_word
                .iter()
                .map(|word| {
                    (
                        word.slug.replace("organization/", ""),
                        word.says.clone(),
                        word.also_backs,
                    )
                })
                .collect()
        };
        let row = |slug: &str, says: &str, also_backs: usize| {
            (slug.to_string(), says.to_string(), also_backs)
        };
        assert_eq!(
            rows(LEAD),
            [
                row("goals/b-another-day", "wanted_by", 0),
                row("commitments/report", "promised_by", 3),
                row("goals/a-another-file", "wanted_by", 0),
                row("goals/f", "wanted_by", 0),
                row("goals/e", "wanted_by", 0),
            ]
        );
        assert_eq!(person(&answer, LEAD).last_word_more, 1);
        assert_eq!(rows(FINANCE), [row("goals/c-another-seat", "wanted_by", 0)]);
    }

    #[test]
    fn a_seats_lines_count_its_sections_as_if_it_were_alone_in_the_room() {
        let folder = clean_folder(vec![
            (
                THRESHOLD,
                document(
                    "decision",
                    "Threshold",
                    &[
                        said("threshold", "500", LEAD),
                        said("threshold", "700", FINANCE),
                    ],
                    &["Since when? (ask organization/roles/lead)"],
                ),
            ),
            (
                "organization/commitments/report",
                document(
                    "commitment",
                    "Report",
                    &[written("promised_by", LEAD), written("promised_to", LEAD)],
                    &[],
                ),
            ),
            (
                "organization/goals/speed",
                document("goal", "Speed", &[said("wanted_by", TEAM, FINANCE)], &[]),
            ),
        ]);
        let answer = brief(&folder, &[LEAD, FINANCE]);
        let lead = answer.seats.iter().find(|seat| seat.slug == LEAD).unwrap();
        assert_eq!(lead.lines, 5);
        assert_eq!(answer.between_them.len(), 1);
        assert_eq!(person(&answer, LEAD).could_settle, []);
    }

    #[test]
    fn a_claim_set_aside_or_ruled_out_appears_nowhere_in_the_brief() {
        let folder = folder_with(vec![
            (
                THRESHOLD,
                document(
                    "decision",
                    "Threshold",
                    &[
                        said("threshold", "500", LEAD),
                        written("threshold", "700"),
                        ruled_out(written("threshold", "900")),
                    ],
                    &[],
                ),
            ),
            (
                "organization/commitments/set-aside",
                document(
                    "commitment",
                    "Set aside",
                    &[format!("{}    until: soon\n", written("promised_by", LEAD))],
                    &[],
                ),
            ),
            (
                "organization/goals/set-aside",
                document(
                    "goal",
                    "Set aside",
                    &[format!(
                        "{}    until: soon\n",
                        said("wanted_by", TEAM, LEAD)
                    )],
                    &[],
                ),
            ),
        ]);
        let set_aside = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .filter(|problem| problem.code == "bad-date:until")
            .count();
        assert_eq!(set_aside, 2);
        let answer = brief(&folder, &[LEAD]);
        let json = serde_json::to_string(&answer).unwrap();
        for absent in ["900", "ruledOut\":\"", "set-aside"] {
            assert!(!json.contains(absent), "{absent} in {json}");
        }
        let lead = person(&answer, LEAD);
        let answers: Vec<&str> = lead.could_settle[0]
            .sides
            .iter()
            .map(|side| side.answer.as_str())
            .collect();
        assert_eq!(answers, ["500", "700"]);
        assert_eq!(lead.last_word.len(), 1);
    }
}
