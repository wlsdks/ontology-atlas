//! How sure each standing answer of a folder is (`docs/specs/2026-12-05-organization-today.md`,
//! "How sure"): one of four steps and the voices behind it, never a number. Which claims stand
//! and where accounts differ are the overview's own signals, read through [`Reading`]; nothing
//! here decides either a second way.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;

use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::folder_reading::Reading;
use crate::organization_chart::days_between;
use crate::shape::{Basis, Day, DocumentType, IN, STANCES};

/// How many days old the newest claim behind an answer may be and still be fresh: a claim
/// written exactly this many days before `today` is fresh, one a day older is not. One figure
/// for every relation (the plan's `assumption`).
pub const FRESH_WINDOW_DAYS: i64 = 60;

/// The relations whose standing answers name who does, owns, decides or promised a document:
/// a speaker holding one of them, or in the unit that does, speaks on their own ground there.
pub(crate) const GROUND_RELATIONS: [&str; 4] = ["done_by", "owned_by", "decided_by", "promised_by"];

/// The order voices are listed in: the engineer's own eyes, then paper, then people.
const VOICE_ORDER: [Basis; 3] = [Basis::Seen, Basis::Written, Basis::Said];

/// How sure an answer is, from the plan's table: the first that holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    /// Fresh, and seen or told by at least two voices.
    Firm,
    /// Fresh with one voice that is written or speaks on its own ground; or firm but no longer
    /// fresh.
    Stated,
    /// Anything else: one voice speaking of another's ground, or stated but no longer fresh.
    Thin,
    /// The relation takes one answer at a time and two stand.
    Differ,
}

/// One independent account behind an answer: the engineer's seeing is one voice, a said claim
/// is its speaker's, a written claim is its source file's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Voice {
    pub basis: Basis,
    /// The speaker's role slug, for `said`.
    pub by: Option<String>,
    /// The source file, for `written`.
    pub source: Option<String>,
    /// The newest day among this voice's standing claims behind the answer.
    pub newest: String,
    /// A said voice speaking of its own seat, its own unit, something either does, owns,
    /// decides or promised, or its own stance on a goal. Always `false` for seen and written.
    pub own_ground: bool,
}

/// One of the standing answers of a place where accounts differ, with its voices.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DifferingAnswer {
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub voices: Vec<Voice>,
}

/// One standing answer, its step and the reasons for it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerCertainty {
    pub slug: String,
    /// The relation's word, or for a fact `fact:` and its name, as the overview spells it.
    pub says: String,
    /// The target's title for a link, the literal otherwise.
    pub answer: String,
    /// The target's slug for a link.
    pub to: Option<String>,
    pub step: Step,
    /// The voices behind it: seen, then written by file, then said by speaker.
    pub voices: Vec<Voice>,
    /// The newest day among its standing claims.
    pub newest: String,
    /// Days from `newest` to today; below zero for a claim dated after today.
    pub days_old: i64,
    /// `days_old` is at most [`FRESH_WINDOW_DAYS`].
    pub fresh: bool,
    /// For `differ`, every standing answer of the place, this one among them, in the order of
    /// `answers`; empty otherwise.
    pub differing: Vec<DifferingAnswer>,
}

/// How sure every standing answer of a folder is on `today`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationCertainty {
    pub today: String,
    pub window_days: i64,
    /// In the folder's order of documents, then the shape's order of relations with facts
    /// after them in the order first written, then each answer by its first standing claim.
    pub answers: Vec<AnswerCertainty>,
}

/// How sure every standing answer of `folder` is on `today` (`YYYY-MM-DD`). Linear in the
/// folder's claims: the signals once, then each standing claim grouped once.
pub fn organization_certainty(folder: &FolderRead, today: &Day) -> OrganizationCertainty {
    let reading = Reading::new(folder, today);
    OrganizationCertainty {
        today: today.to_string(),
        window_days: FRESH_WINDOW_DAYS,
        answers: certainty_of(&reading, today),
    }
}

/// Who stands where: each role's unit and each document's doers, owners, deciders and
/// promisers, as standing answers.
pub(crate) struct Ground<'a> {
    unit_of: HashMap<&'a str, &'a str>,
    /// By document position, the standing answers of [`GROUND_RELATIONS`].
    holders: Vec<Vec<&'a str>>,
}

impl<'a> Ground<'a> {
    pub(crate) fn new(reading: &Reading<'a>) -> Self {
        let documents = &reading.folder.documents;
        let unit_of = documents
            .iter()
            .enumerate()
            .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Role))
            .filter_map(|(at, read)| {
                let unit = reading.standing_answers(at, IN).into_iter().next()?;
                Some((read.slug.as_str(), unit))
            })
            .collect();
        let holders = (0..documents.len())
            .map(|at| {
                GROUND_RELATIONS
                    .iter()
                    .flat_map(|says| reading.standing_answers(at, says))
                    .collect()
            })
            .collect();
        Self { unit_of, holders }
    }

    /// The standing doers, owners, deciders and promisers of document `at`.
    pub(crate) fn holders(&self, at: usize) -> &[&'a str] {
        self.holders.get(at).map(Vec::as_slice).unwrap_or_default()
    }

    /// Whether `speaker`, saying `claim` on the document `slug` at `at`, speaks on their own
    /// ground: the document is their seat or their unit, their seat or unit does, owns, decides
    /// or promised it, or the claim is a stance on a goal naming their seat or unit (the
    /// secondhand signal's own reading of a stance).
    fn own(&self, speaker: &str, slug: &str, at: usize, claim: &Claim) -> bool {
        let unit = self.unit_of.get(speaker).copied();
        let mine = |named: &str| named == speaker || Some(named) == unit;
        mine(slug)
            || self.holders(at).iter().any(|holder| mine(holder))
            || (STANCES.contains(&claim.says.as_str()) && mine(&claim.answer))
    }
}

/// The standing claims of one answer of one document, gathered.
struct Gathered<'a> {
    relation: usize,
    first: usize,
    claims: Vec<&'a Claim>,
}

/// The voices of `claims`, all standing behind one answer of the document `slug` at `at`, in
/// [`VOICE_ORDER`] and then by file or speaker.
fn voices_of(claims: &[&Claim], slug: &str, at: usize, ground: &Ground<'_>) -> Vec<Voice> {
    let mut voices: BTreeMap<(usize, String), Voice> = BTreeMap::new();
    for claim in claims {
        let order = VOICE_ORDER
            .iter()
            .position(|basis| *basis == claim.basis)
            .unwrap_or(VOICE_ORDER.len());
        let (key, by, source) = match claim.basis {
            Basis::Seen => (String::new(), None, None),
            Basis::Written => (claim.source.clone(), None, Some(claim.source.clone())),
            Basis::Said => {
                let by = claim.by.clone().unwrap_or_default();
                (by.clone(), Some(by), None)
            }
        };
        let own_ground = claim.basis == Basis::Said
            && claim
                .by
                .as_deref()
                .is_some_and(|speaker| ground.own(speaker, slug, at, claim));
        let voice = voices.entry((order, key)).or_insert_with(|| Voice {
            basis: claim.basis,
            by,
            source,
            newest: claim.when.clone(),
            own_ground: false,
        });
        voice.own_ground |= own_ground;
        if claim.when > voice.newest {
            voice.newest = claim.when.clone();
        }
    }
    voices.into_values().collect()
}

/// The step of an answer whose accounts do not differ, by the plan's table.
fn step_of(voices: &[Voice], fresh: bool) -> Step {
    let seen = voices.iter().any(|voice| voice.basis == Basis::Seen);
    let strong = seen || voices.len() >= 2;
    let one_sure_voice = match voices {
        [voice] => voice.basis == Basis::Written || voice.own_ground,
        _ => false,
    };
    match (fresh, strong, one_sure_voice) {
        (true, true, _) => Step::Firm,
        (true, false, true) | (false, true, _) => Step::Stated,
        _ => Step::Thin,
    }
}

/// Every standing answer of the folder `reading` reads, with its step, in
/// [`OrganizationCertainty::answers`]' order. Linear in the claims; a document's answers are
/// gathered through a map keyed by relation and answer.
pub(crate) fn certainty_of(reading: &Reading<'_>, today: &Day) -> Vec<AnswerCertainty> {
    let folder = reading.folder;
    let ground = Ground::new(reading);
    let differ: HashSet<(&str, &str)> = reading
        .signals
        .accounts_differ
        .iter()
        .map(|row| (row.slug.as_str(), row.says.as_str()))
        .collect();
    let mut answers = Vec::new();
    for (at, read) in folder.documents.iter().enumerate() {
        let Some(status) = reading.signals.status.get(at) else {
            continue;
        };
        let mut gathered: Vec<Gathered<'_>> = Vec::new();
        let mut place: HashMap<(usize, &str), usize> = HashMap::new();
        for (position, claim) in read.judgement.claims.iter().enumerate() {
            if status.get(position) != Some(&None) {
                continue;
            }
            let next = gathered.len();
            let index = *place
                .entry((claim.relation, claim.answer.as_str()))
                .or_insert(next);
            if index == next {
                gathered.push(Gathered {
                    relation: claim.relation,
                    first: position,
                    claims: Vec::new(),
                });
            }
            if let Some(group) = gathered.get_mut(index) {
                group.claims.push(claim);
            }
        }
        gathered.sort_by_key(|group| (group.relation, group.first));
        let slug = read.slug.as_str();
        let answer_of = |claim: &Claim| -> (String, Option<String>) {
            if claim.is_link {
                (
                    folder.title_of(&claim.answer).to_string(),
                    Some(claim.answer.clone()),
                )
            } else {
                (claim.answer.clone(), None)
            }
        };
        let voiced: Vec<(&Gathered<'_>, Vec<Voice>)> = gathered
            .iter()
            .map(|group| (group, voices_of(&group.claims, slug, at, &ground)))
            .collect();
        for (group, voices) in &voiced {
            let Some(first) = group.claims.first() else {
                continue;
            };
            let (answer, to) = answer_of(first);
            let newest = voices
                .iter()
                .map(|voice| voice.newest.as_str())
                .max()
                .unwrap_or_default()
                .to_string();
            let days_old = days_between(&newest, today);
            let fresh = days_old <= FRESH_WINDOW_DAYS;
            let differs = differ.contains(&(slug, first.says.as_str()));
            let differing = if differs {
                voiced
                    .iter()
                    .filter(|(other, _)| other.relation == group.relation)
                    .filter_map(|(other, voices)| {
                        let (answer, to) = answer_of(other.claims.first()?);
                        Some(DifferingAnswer {
                            answer,
                            to,
                            voices: voices.clone(),
                        })
                    })
                    .collect()
            } else {
                Vec::new()
            };
            answers.push(AnswerCertainty {
                slug: slug.to_string(),
                says: first.says.clone(),
                answer,
                to,
                step: if differs {
                    Step::Differ
                } else {
                    step_of(voices, fresh)
                },
                voices: voices.clone(),
                newest,
                days_old,
                fresh,
                differing,
            });
        }
    }
    answers
}

#[cfg(test)]
mod tests {
    use super::*;

    fn voice(basis: Basis, own_ground: bool) -> Voice {
        Voice {
            basis,
            by: None,
            source: None,
            newest: "2026-12-01".into(),
            own_ground,
        }
    }

    #[test]
    fn the_step_is_the_first_row_of_the_table_that_holds() {
        use Basis::{Said, Seen, Written};
        let cases = [
            (vec![voice(Seen, false)], true, Step::Firm),
            (
                vec![voice(Said, false), voice(Said, false)],
                true,
                Step::Firm,
            ),
            (vec![voice(Written, false)], true, Step::Stated),
            (vec![voice(Said, true)], true, Step::Stated),
            (vec![voice(Said, false)], true, Step::Thin),
            (vec![voice(Seen, false)], false, Step::Stated),
            (
                vec![voice(Written, false), voice(Said, false)],
                false,
                Step::Stated,
            ),
            (vec![voice(Written, false)], false, Step::Thin),
            (vec![voice(Said, true)], false, Step::Thin),
            (vec![voice(Said, false)], false, Step::Thin),
        ];
        for (voices, fresh, step) in cases {
            assert_eq!(step_of(&voices, fresh), step, "{voices:?} fresh {fresh}");
        }
    }
}
