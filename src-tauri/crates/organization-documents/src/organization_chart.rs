//! The org chart: the organization folder as rooms (units), seats (roles), what each holds, the
//! goals and the tray of what nobody holds (`docs/specs/2026-12-04-organization-chart.md`). Every
//! standing answer, disagreement, secondhand stance and past due date is the overview's own; this
//! only groups them.

use std::collections::{BTreeSet, HashMap, HashSet};

use serde::Serialize;

use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, PROMISED_TO, Reading, only_answer};
use crate::shape::{Basis, Day, DocumentType, HELD_BY, IN, is_date};

const PART_OF: &str = "part_of";
const PULLS_AGAINST: &str = "pulls_against";
const WANTED_BY: &str = "wanted_by";
const OPPOSED_BY: &str = "opposed_by";
/// What separates a title's name from its short form: space, em dash, space.
const SHORT_TITLE_SEPARATOR: &str = " \u{2014} ";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationChart {
    /// Every unit document, in the folder's order.
    pub units: Vec<Unit>,
    /// Every role document, in the folder's order.
    pub seats: Vec<Seat>,
    /// Every goal document: those with tension first, each next to the goals it pulls against,
    /// then by title.
    pub goals: Vec<Goal>,
    /// Decisions with no standing decider, systems with no standing owner and work nobody is said
    /// to do, by type then title.
    pub held_by_no_one: Vec<Holding>,
}

/// A room.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Unit {
    pub slug: String,
    pub title: String,
    /// The room this room is drawn in: the first standing `part_of` in the overview's order,
    /// `None` for a top-level room and for the unit whose link would close a loop.
    pub part_of: Option<String>,
    /// More than one `part_of` stands.
    pub part_of_differs: bool,
    /// The standing `ended`: a date or `unknown`.
    pub ended: Option<String>,
    pub holds: Vec<Holding>,
    /// The seats whose unit is this one, not those of rooms inside it.
    pub seats: usize,
    /// The holdings whose accounts differ, on the unit and its seats, each document and relation
    /// once.
    pub differ: usize,
    /// The past-due promises the unit or its seats made.
    pub past_due: usize,
}

/// A seat: a role document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Seat {
    pub slug: String,
    pub title: String,
    /// The standing `in` when exactly one stands.
    pub unit: Option<String>,
    /// The standing `held_by` when exactly one stands.
    pub holder: Option<String>,
    /// The standing `ended`: a date or `unknown`.
    pub ended: Option<String>,
    pub holds: Vec<Holding>,
    /// The open questions whose `ask` names the seat.
    pub ask: usize,
    /// The holdings whose accounts differ.
    pub differ: usize,
    pub past_due: Option<PastDuePromises>,
    pub promises: Vec<Promise>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastDuePromises {
    pub count: usize,
    /// The most days any of them is late.
    pub days_late: i64,
}

/// An open commitment the seat made.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Promise {
    pub slug: String,
    pub title: String,
    /// The standing `promised_to` when exactly one stands.
    pub to: Option<DocumentReference>,
    pub due: Option<String>,
    pub past_due: bool,
    /// The days from `due` to today when past due, 0 otherwise.
    pub days_late: i64,
}

/// The kind of document a holding is, in the order holdings are listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum HoldingType {
    Decision,
    System,
    Work,
}

/// How a seat or a unit holds a document.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Hold {
    Decides,
    Owns,
    OpensAccess,
    Does,
}

/// A decision, system or work held by a seat or a unit, or by no one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Holding {
    pub slug: String,
    pub title: String,
    /// The title's part after ` — `, the title when it has none.
    pub short: String,
    #[serde(rename = "type")]
    pub kind: HoldingType,
    pub hold: Hold,
    /// The relation takes one answer and more than one stands.
    pub differs: bool,
    /// The other standing holders of the same relation.
    pub others: Vec<DocumentReference>,
    /// Holders a written claim of the relation names whose answer no longer stands.
    pub paper_only: Vec<DocumentReference>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub slug: String,
    pub title: String,
    pub wanted_by: Vec<Stance>,
    pub opposed_by: Vec<Stance>,
    pub pulls_against: Vec<DocumentReference>,
    /// The goal is in the overview's accounts-differ list.
    pub differs: bool,
    /// Someone opposes it, it and another goal pull against each other, or its accounts differ.
    pub tension: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stance {
    pub who: DocumentReference,
    /// Nobody of that unit or seat said it themselves: the overview lists it as secondhand.
    pub secondhand_only: bool,
}

/// A relation whose standing answer holds its document.
struct HoldingRelation {
    subject: DocumentType,
    kind: HoldingType,
    says: &'static str,
    hold: Hold,
}

/// The relations that make a holding. The first of each type is the shape's expected relation,
/// whose absence puts a document in the tray.
const HOLDINGS: [HoldingRelation; 4] = [
    HoldingRelation {
        subject: DocumentType::Decision,
        kind: HoldingType::Decision,
        says: "decided_by",
        hold: Hold::Decides,
    },
    HoldingRelation {
        subject: DocumentType::System,
        kind: HoldingType::System,
        says: "owned_by",
        hold: Hold::Owns,
    },
    HoldingRelation {
        subject: DocumentType::System,
        kind: HoldingType::System,
        says: "access_granted_by",
        hold: Hold::OpensAccess,
    },
    HoldingRelation {
        subject: DocumentType::Work,
        kind: HoldingType::Work,
        says: "done_by",
        hold: Hold::Does,
    },
];

fn holding_relation(subject: DocumentType, says: &str) -> Option<&'static HoldingRelation> {
    HOLDINGS
        .iter()
        .find(|relation| relation.subject == subject && relation.says == says)
}

/// Whether a document of `subject` with no standing `says` is in the tray.
pub(crate) fn missing_holder(subject: DocumentType, says: &str) -> bool {
    holding_relation(subject, says).is_some()
}

fn short_title(title: &str) -> &str {
    title
        .split_once(SHORT_TITLE_SEPARATOR)
        .map_or(title, |(_, short)| short)
}

/// Holdings by type, then title, then slug and how they are held.
fn sort_holdings(holdings: &mut [Holding]) {
    holdings.sort_by(|left, right| {
        (left.kind, &left.title, &left.slug, left.hold).cmp(&(
            right.kind,
            &right.title,
            &right.slug,
            right.hold,
        ))
    });
}

/// The day number of a `YYYY-MM-DD` date, counted from 1970-01-01.
fn day_number(date: &str) -> Option<i64> {
    if !is_date(date) {
        return None;
    }
    let number = |range: std::ops::Range<usize>| date.get(range)?.parse::<i64>().ok();
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    Some(era * 146_097 + day_of_era - 719_468)
}

/// The days from `from` (a claim's day) to `today`, 0 when `from` is not a date.
pub(crate) fn days_between(from: &str, today: &Day) -> i64 {
    match (day_number(from), day_number(today.as_str())) {
        (Some(from), Some(to)) => to - from,
        _ => 0,
    }
}

impl<'a> Reading<'a> {
    /// The holding of document `at` by `relation`, whose standing answers are `holders`, seen from
    /// `holder` (`None` in the tray).
    fn holding(
        &self,
        at: usize,
        relation: &HoldingRelation,
        holders: &[&str],
        holder: Option<&str>,
        differs: bool,
    ) -> Holding {
        let read = self.folder.documents.get(at);
        let slug = read.map_or_default(|read| read.slug.as_str());
        let title = self.title_of(slug);
        let mut paper_only: Vec<&str> = Vec::new();
        for claim in read.into_iter().flat_map(|read| &read.judgement.claims) {
            let counts = claim.says == relation.says
                && claim.basis == Basis::Written
                && claim.ruled_out.is_none()
                && !holders.contains(&claim.answer.as_str());
            if counts && !paper_only.contains(&claim.answer.as_str()) {
                paper_only.push(&claim.answer);
            }
        }
        Holding {
            slug: slug.to_string(),
            title: title.to_string(),
            short: short_title(title).to_string(),
            kind: relation.kind,
            hold: relation.hold,
            differs,
            others: holders
                .iter()
                .filter(|other| Some(**other) != holder)
                .map(|other| self.reference(other))
                .collect(),
            paper_only: paper_only
                .into_iter()
                .map(|target| self.reference(target))
                .collect(),
        }
    }

    /// Each stance the overview lists as secondhand: (goal, relation, who).
    pub(crate) fn secondhand_stances(&self) -> HashSet<(&str, &str, &str)> {
        self.signals
            .secondhand
            .iter()
            .map(|row| (row.slug.as_str(), row.says.as_str(), row.about.as_str()))
            .collect()
    }

    /// The standing answers of the stance `says` on the goal `slug`, document `at`, each marked
    /// when `secondhand` lists it.
    pub(crate) fn stances(
        &self,
        secondhand: &HashSet<(&str, &str, &str)>,
        at: usize,
        slug: &str,
        says: &str,
    ) -> Vec<Stance> {
        self.standing_answers(at, says)
            .into_iter()
            .map(|who| Stance {
                who: self.reference(who),
                secondhand_only: secondhand.contains(&(slug, says, who)),
            })
            .collect()
    }

    /// The goal documents and the standing `pulls_against` between them.
    pub(crate) fn goal_pulls(&self) -> GoalPulls<'a> {
        let goals: Vec<(usize, &'a str)> = self
            .folder
            .documents
            .iter()
            .enumerate()
            .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Goal))
            .map(|(at, read)| (at, read.slug.as_str()))
            .collect();
        let goal_at: HashMap<&str, usize> = goals
            .iter()
            .enumerate()
            .map(|(place, (_, slug))| (*slug, place))
            .collect();
        let targets: Vec<Vec<&'a str>> = goals
            .iter()
            .map(|(at, _)| self.standing_answers(*at, PULLS_AGAINST))
            .collect();
        let pulls = targets
            .iter()
            .enumerate()
            .flat_map(|(from, targets)| {
                targets
                    .iter()
                    .filter_map(|target| goal_at.get(target).copied())
                    .map(move |to| (from, to))
            })
            .collect();
        GoalPulls {
            goals,
            targets,
            pulls,
        }
    }
}

/// The goal documents and the pulls between them.
pub(crate) struct GoalPulls<'a> {
    /// In the folder's order, as (document, slug).
    pub(crate) goals: Vec<(usize, &'a str)>,
    /// The standing `pulls_against` of each goal, whatever the target is.
    pub(crate) targets: Vec<Vec<&'a str>>,
    /// Each standing `pulls_against` from one goal to another, as their places in `goals`.
    pub(crate) pulls: Vec<(usize, usize)>,
}

/// The tray: decisions with no standing decider, systems with no standing owner and work nobody
/// is said to do, the overview's not-known rows of those relations, by type then title.
pub(crate) fn held_by_no_one(reading: &Reading<'_>) -> Vec<Holding> {
    let mut tray: Vec<Holding> = reading
        .signals
        .not_known
        .iter()
        .filter_map(|row| {
            let at = reading.position(&row.slug)?;
            let kind = reading.folder.documents.get(at)?.judgement.kind?;
            let relation = holding_relation(kind, &row.missing)?;
            Some(reading.holding(at, relation, &[], None, false))
        })
        .collect();
    sort_holdings(&mut tray);
    tray
}

/// The units' `part_of`, with the link that would close a loop removed. Units are walked in the
/// folder's order; a link that reaches a unit already on the walk is the one that closes it.
fn break_loops(units: &mut [Unit]) {
    let at_of: HashMap<String, usize> = units
        .iter()
        .enumerate()
        .map(|(at, unit)| (unit.slug.clone(), at))
        .collect();
    let parent: Vec<Option<usize>> = units
        .iter()
        .map(|unit| {
            unit.part_of
                .as_ref()
                .and_then(|slug| at_of.get(slug).copied())
        })
        .collect();
    let mut walked = vec![false; units.len()];
    let mut closing: Vec<usize> = Vec::new();
    for start in 0..units.len() {
        let mut path: Vec<usize> = Vec::new();
        let mut current = start;
        while !walked.get(current).copied().unwrap_or(true) {
            path.push(current);
            if let Some(slot) = walked.get_mut(current) {
                *slot = true;
            }
            let Some(next) = parent.get(current).copied().flatten() else {
                break;
            };
            if path.contains(&next) {
                closing.push(current);
                break;
            }
            current = next;
        }
    }
    for at in closing {
        if let Some(unit) = units.get_mut(at) {
            unit.part_of = None;
        }
    }
}

/// The goals with tension first, each followed by the goals it and they pull against (depth
/// first), then by title and slug.
fn order_goals(goals: Vec<Goal>, pulls: &[(usize, usize)]) -> Vec<Goal> {
    let mut ranked: Vec<usize> = (0..goals.len()).collect();
    ranked.sort_by(|left, right| {
        let key = |at: &usize| {
            goals
                .get(*at)
                .map(|goal| (!goal.tension, &goal.title, &goal.slug))
        };
        key(left).cmp(&key(right))
    });
    let mut rank = vec![0; goals.len()];
    for (place, at) in ranked.iter().enumerate() {
        if let Some(slot) = rank.get_mut(*at) {
            *slot = place;
        }
    }
    let mut neighbours: Vec<Vec<usize>> = vec![Vec::new(); goals.len()];
    for (from, to) in pulls {
        for (one, other) in [(*from, *to), (*to, *from)] {
            if let Some(list) = neighbours.get_mut(one)
                && !list.contains(&other)
                && one != other
            {
                list.push(other);
            }
        }
    }
    for list in &mut neighbours {
        list.sort_by_key(|at| rank.get(*at).copied());
    }
    let mut placed = vec![false; goals.len()];
    let mut order: Vec<usize> = Vec::with_capacity(goals.len());
    for start in &ranked {
        let mut stack = vec![*start];
        while let Some(at) = stack.pop() {
            if placed.get(at).copied().unwrap_or(true) {
                continue;
            }
            if let Some(slot) = placed.get_mut(at) {
                *slot = true;
            }
            order.push(at);
            for next in neighbours.get(at).into_iter().flatten().rev() {
                if !placed.get(*next).copied().unwrap_or(true) {
                    stack.push(*next);
                }
            }
        }
    }
    let mut goals: Vec<Option<Goal>> = goals.into_iter().map(Some).collect();
    order
        .into_iter()
        .filter_map(|at| goals.get_mut(at).and_then(Option::take))
        .collect()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The org chart of the folder on `today` (`YYYY-MM-DD`). Linear in the folder's claims, plus the
/// claims of each holding's document once per holder.
pub fn organization_chart(folder: &FolderRead, today: &Day) -> OrganizationChart {
    let reading = Reading::new(folder, today);
    let differs: HashSet<(&str, &str)> = reading
        .signals
        .accounts_differ
        .iter()
        .map(|row| (row.slug.as_str(), row.says.as_str()))
        .collect();
    let kinds = || {
        folder
            .documents
            .iter()
            .enumerate()
            .filter_map(|(at, read)| Some((at, read.slug.as_str(), read.judgement.kind?)))
    };

    let mut holdings_of: HashMap<&str, Vec<Holding>> = HashMap::new();
    for (at, slug, kind) in kinds() {
        for relation in HOLDINGS.iter().filter(|relation| relation.subject == kind) {
            let holders = reading.standing_answers(at, relation.says);
            let differ = differs.contains(&(slug, relation.says));
            for holder in &holders {
                let holding = reading.holding(at, relation, &holders, Some(holder), differ);
                holdings_of.entry(holder).or_default().push(holding);
            }
        }
    }
    for holdings in holdings_of.values_mut() {
        sort_holdings(holdings);
    }
    let held_by_no_one = held_by_no_one(&reading);

    let commitments = reading.open_commitments(today);
    let seats: Vec<Seat> = kinds()
        .filter(|(_, _, kind)| *kind == DocumentType::Role)
        .map(|(at, slug, _)| {
            let holds = holdings_of.get(slug).cloned().unwrap_or_default();
            let promises: Vec<Promise> = commitments
                .iter()
                .filter(|commitment| commitment.promised_by.contains(&slug))
                .map(|commitment| {
                    let to = reading
                        .position(commitment.slug)
                        .and_then(|at| only_answer(&reading.standing(at, PROMISED_TO)));
                    Promise {
                        slug: commitment.slug.to_string(),
                        title: reading.title_of(commitment.slug).to_string(),
                        to: to.map(|to| reading.reference(to)),
                        due: commitment.due.map(str::to_string),
                        past_due: commitment.past_due,
                        days_late: match (commitment.past_due, commitment.due) {
                            (true, Some(due)) => days_between(due, today),
                            _ => 0,
                        },
                    }
                })
                .collect();
            let late: Vec<i64> = promises
                .iter()
                .filter(|promise| promise.past_due)
                .map(|promise| promise.days_late)
                .collect();
            Seat {
                slug: slug.to_string(),
                title: reading.title_of(slug).to_string(),
                unit: only_answer(&reading.standing(at, IN)).map(str::to_string),
                holder: only_answer(&reading.standing(at, HELD_BY)).map(str::to_string),
                ended: reading.ended(at).map(str::to_string),
                ask: reading.asks.get(slug).map_or(0, Vec::len),
                differ: holds.iter().filter(|holding| holding.differs).count(),
                past_due: late.iter().max().map(|most| PastDuePromises {
                    count: late.len(),
                    days_late: *most,
                }),
                holds,
                promises,
            }
        })
        .collect();

    let mut units: Vec<Unit> = kinds()
        .filter(|(_, _, kind)| *kind == DocumentType::Unit)
        .map(|(at, slug, _)| {
            let holds = holdings_of.get(slug).cloned().unwrap_or_default();
            let own_seats: Vec<&Seat> = seats
                .iter()
                .filter(|seat| seat.unit.as_deref() == Some(slug))
                .collect();
            let differ = holds
                .iter()
                .chain(own_seats.iter().flat_map(|seat| &seat.holds))
                .filter(|holding| holding.differs)
                .map(|holding| (holding.slug.as_str(), holding.hold))
                .collect::<BTreeSet<_>>()
                .len();
            let makers: Vec<&str> = std::iter::once(slug)
                .chain(own_seats.iter().map(|seat| seat.slug.as_str()))
                .collect();
            let past_due = commitments
                .iter()
                .filter(|commitment| commitment.past_due)
                .filter(|commitment| {
                    commitment
                        .promised_by
                        .iter()
                        .any(|maker| makers.contains(maker))
                })
                .count();
            Unit {
                slug: slug.to_string(),
                title: reading.title_of(slug).to_string(),
                part_of: reading
                    .standing_answers(at, PART_OF)
                    .first()
                    .map(ToString::to_string),
                part_of_differs: differs.contains(&(slug, PART_OF)),
                ended: reading.ended(at).map(str::to_string),
                holds,
                seats: own_seats.len(),
                differ,
                past_due,
            }
        })
        .collect();
    break_loops(&mut units);

    let secondhand = reading.secondhand_stances();
    let GoalPulls {
        goals: goal_documents,
        targets: pull_targets,
        pulls,
    } = reading.goal_pulls();
    let pulled: HashSet<usize> = pulls.iter().flat_map(|(from, to)| [*from, *to]).collect();
    let goals: Vec<Goal> = goal_documents
        .iter()
        .zip(&pull_targets)
        .enumerate()
        .map(|(place, ((at, slug), targets))| {
            let stances = |says: &str| reading.stances(&secondhand, *at, slug, says);
            let opposed_by = stances(OPPOSED_BY);
            let goal_differs = reading
                .signals
                .accounts_differ
                .iter()
                .any(|row| row.slug == *slug);
            Goal {
                slug: slug.to_string(),
                title: reading.title_of(slug).to_string(),
                wanted_by: stances(WANTED_BY),
                tension: !opposed_by.is_empty() || pulled.contains(&place) || goal_differs,
                opposed_by,
                pulls_against: targets
                    .iter()
                    .map(|target| reading.reference(target))
                    .collect(),
                differs: goal_differs,
            }
        })
        .collect();
    OrganizationChart {
        units,
        seats,
        goals: order_goals(goals, &pulls),
        held_by_no_one,
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::overview::overview;
    use crate::shape::{day, type_of_document_slug};
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-11-25";
    const LEAD: &str = "organization/roles/lead";
    const CLERK: &str = "organization/roles/clerk";
    const FINANCE: &str = "organization/roles/finance";
    const TEAM: &str = "organization/units/team";
    const OFFICE: &str = "organization/units/office";
    const THRESHOLD: &str = "organization/decisions/threshold";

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

    /// `claim` with one more key.
    fn with(claim: &str, key: &str, value: &str) -> String {
        format!("{claim}    {key}: {value}\n")
    }

    /// A document whose type is its folder's, with open questions.
    fn asking(slug: &str, title: &str, claims: &[String], questions: &[&str]) -> (String, String) {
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
                "---\ntype: {kind}\ntitle: {title}\nsummary: S.\nclaims:{claims}---\n\n## Summary\n\n## Open questions\n{questions}\n## My reading\n"
            ),
        )
    }

    fn document(slug: &str, title: &str, claims: &[String]) -> (String, String) {
        asking(slug, title, claims, &[])
    }

    /// The lead and the clerk in the team, the finance seat, the team and the office, with
    /// `more`; every claim must be read.
    fn folder(more: Vec<(String, String)>) -> FolderRead {
        let mut documents = vec![
            document(LEAD, "Lead", &[written("in", TEAM)]),
            document(CLERK, "Clerk", &[written("in", TEAM)]),
            document(FINANCE, "Finance", &[]),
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
        let folder = judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        let problems: Vec<_> = folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.problems)
            .collect();
        assert!(problems.is_empty(), "{problems:?}");
        folder
    }

    fn chart(more: Vec<(String, String)>) -> OrganizationChart {
        organization_chart(&folder(more), &day(TODAY))
    }

    fn unit<'a>(chart: &'a OrganizationChart, slug: &str) -> &'a Unit {
        chart.units.iter().find(|unit| unit.slug == slug).unwrap()
    }

    fn seat<'a>(chart: &'a OrganizationChart, slug: &str) -> &'a Seat {
        chart.seats.iter().find(|seat| seat.slug == slug).unwrap()
    }

    fn goal<'a>(chart: &'a OrganizationChart, slug: &str) -> &'a Goal {
        chart.goals.iter().find(|goal| goal.slug == slug).unwrap()
    }

    /// Each holding as (slug, hold, differs).
    fn holds(holdings: &[Holding]) -> Vec<(&str, Hold, bool)> {
        holdings
            .iter()
            .map(|holding| (holding.slug.as_str(), holding.hold, holding.differs))
            .collect()
    }

    fn slugs(references: &[DocumentReference]) -> Vec<&str> {
        references
            .iter()
            .map(|reference| reference.slug.as_str())
            .collect()
    }

    #[test]
    fn a_unit_is_inside_its_standing_part_of_and_a_ruled_out_one_leaves_it_at_the_top() {
        let found = chart(vec![
            document(TEAM, "Team", &[written("part_of", OFFICE)]),
            document(
                "organization/units/desk",
                "Desk",
                &[with(&written("part_of", OFFICE), "ruled_out", "2026-11-21")],
            ),
        ]);
        let team = unit(&found, TEAM);
        assert_eq!(
            (team.part_of.as_deref(), team.part_of_differs),
            (Some(OFFICE), false)
        );
        assert_eq!(unit(&found, "organization/units/desk").part_of, None);
        assert_eq!(unit(&found, OFFICE).part_of, None);
    }

    #[test]
    fn a_unit_part_of_two_units_is_in_the_first_in_the_overviews_order_and_differs() {
        let more = vec![
            document("organization/units/east", "East", &[]),
            document(
                TEAM,
                "Team",
                &[
                    with(&written("part_of", OFFICE), "until", "2026-01-01"),
                    written("part_of", "organization/units/east"),
                    said("part_of", OFFICE, LEAD),
                ],
            ),
        ];
        let read = folder(more);
        let found = organization_chart(&read, &day(TODAY));
        let team = unit(&found, TEAM);
        assert_eq!(
            (team.part_of.as_deref(), team.part_of_differs),
            (Some(OFFICE), true)
        );
        let first_in_the_overview = overview(&read, &day(TODAY))
            .documents
            .into_iter()
            .find(|document| document.slug == TEAM)
            .and_then(|document| document.relations.into_iter().next())
            .and_then(|relation| relation.answers.into_iter().next())
            .and_then(|answer| answer.to);
        assert_eq!(first_in_the_overview.as_deref(), Some(OFFICE));
    }

    #[test]
    fn the_unit_whose_link_closes_a_loop_is_at_the_top_and_a_chain_without_one_keeps_every_link() {
        let east = "organization/units/east";
        let west = "organization/units/west";
        let found = chart(vec![
            document(east, "East", &[written("part_of", west)]),
            document(west, "West", &[written("part_of", OFFICE)]),
            document(OFFICE, "Office", &[written("part_of", east)]),
            document(TEAM, "Team", &[written("part_of", TEAM)]),
            document(
                "organization/units/desk",
                "Desk",
                &[written("part_of", TEAM)],
            ),
        ]);
        let part_of: Vec<(&str, Option<&str>)> = found
            .units
            .iter()
            .map(|unit| (unit.slug.as_str(), unit.part_of.as_deref()))
            .collect();
        assert_eq!(
            part_of,
            [
                ("organization/units/desk", Some(TEAM)),
                (east, Some(west)),
                (OFFICE, None),
                (TEAM, None),
                (west, Some(OFFICE)),
            ]
        );
    }

    #[test]
    fn ended_is_a_standing_answer_whose_day_has_come_on_a_unit_or_a_seat() {
        let found = chart(vec![
            document(OFFICE, "Office", &[written("ended", "2026-03-01")]),
            document(FINANCE, "Finance", &[written("ended", "unknown")]),
            document(
                CLERK,
                "Clerk",
                &[
                    written("in", TEAM),
                    with(&written("ended", "2026-01-01"), "ruled_out", "2026-11-21"),
                ],
            ),
        ]);
        assert_eq!(unit(&found, OFFICE).ended.as_deref(), Some("2026-03-01"));
        let to_end = chart(vec![document(
            OFFICE,
            "Office",
            &[written("ended", "2999-01-01")],
        )]);
        assert_eq!(unit(&to_end, OFFICE).ended, None);
        assert_eq!(unit(&found, TEAM).ended, None);
        assert_eq!(seat(&found, FINANCE).ended.as_deref(), Some("unknown"));
        assert_eq!(seat(&found, CLERK).ended, None);
    }

    #[test]
    fn a_seats_unit_and_holder_are_the_one_standing_answer_and_nothing_when_two_stand() {
        let found = chart(vec![
            document(
                LEAD,
                "Lead",
                &[
                    written("in", TEAM),
                    said("in", TEAM, LEAD),
                    written("held_by", "Dana"),
                ],
            ),
            document(
                CLERK,
                "Clerk",
                &[
                    written("in", TEAM),
                    written("in", OFFICE),
                    written("held_by", "Ana"),
                    written("held_by", "Bo"),
                ],
            ),
        ]);
        let rows: Vec<(&str, Option<&str>, Option<&str>)> = found
            .seats
            .iter()
            .map(|seat| {
                (
                    seat.slug.as_str(),
                    seat.unit.as_deref(),
                    seat.holder.as_deref(),
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                (CLERK, None, None),
                (FINANCE, None, None),
                (LEAD, Some(TEAM), Some("Dana")),
            ]
        );
    }

    #[test]
    fn each_standing_holding_relation_puts_its_document_on_the_seat_or_unit_it_names() {
        let found = chart(vec![
            document(THRESHOLD, "Threshold", &[written("decided_by", LEAD)]),
            document(
                "organization/systems/ledger",
                "Ledger",
                &[
                    written("owned_by", TEAM),
                    written("access_granted_by", LEAD),
                ],
            ),
            document(
                "organization/work/refunds",
                "Refunds",
                &[written("done_by", LEAD), written("done_by", TEAM)],
            ),
            document(
                "organization/decisions/vendor",
                "Vendor",
                &[
                    written("decided_by", FINANCE),
                    with(&written("decided_by", LEAD), "ruled_out", "2026-11-21"),
                ],
            ),
        ]);
        assert_eq!(
            holds(&seat(&found, LEAD).holds),
            [
                (THRESHOLD, Hold::Decides, false),
                ("organization/systems/ledger", Hold::OpensAccess, false),
                ("organization/work/refunds", Hold::Does, false),
            ]
        );
        assert_eq!(
            holds(&unit(&found, TEAM).holds),
            [
                ("organization/systems/ledger", Hold::Owns, false),
                ("organization/work/refunds", Hold::Does, false),
            ]
        );
        assert_eq!(
            holds(&seat(&found, FINANCE).holds),
            [("organization/decisions/vendor", Hold::Decides, false)]
        );
        let refunds = &seat(&found, LEAD).holds[2];
        assert_eq!(slugs(&refunds.others), [TEAM]);
    }

    #[test]
    fn a_relation_with_one_answer_and_two_standing_differs_on_both_holders_and_names_the_other() {
        let found = chart(vec![
            document(
                THRESHOLD,
                "Threshold",
                &[
                    written("decided_by", LEAD),
                    said("decided_by", FINANCE, LEAD),
                ],
            ),
            document(
                "organization/systems/ledger",
                "Ledger",
                &[
                    written("owned_by", FINANCE),
                    written("access_granted_by", LEAD),
                    written("access_granted_by", FINANCE),
                ],
            ),
        ]);
        let lead = seat(&found, LEAD);
        let finance = seat(&found, FINANCE);
        assert_eq!(
            holds(&lead.holds),
            [
                (THRESHOLD, Hold::Decides, true),
                ("organization/systems/ledger", Hold::OpensAccess, false),
            ]
        );
        assert_eq!(
            holds(&finance.holds),
            [
                (THRESHOLD, Hold::Decides, true),
                ("organization/systems/ledger", Hold::Owns, false),
                ("organization/systems/ledger", Hold::OpensAccess, false),
            ]
        );
        assert_eq!(slugs(&lead.holds[0].others), [FINANCE]);
        assert_eq!(slugs(&finance.holds[0].others), [LEAD]);
        assert_eq!(slugs(&finance.holds[1].others), Vec::<&str>::new());
        assert_eq!(slugs(&lead.holds[1].others), [FINANCE]);
        assert_eq!((lead.differ, finance.differ), (1, 1));
    }

    #[test]
    fn paper_only_names_written_holders_that_no_longer_stand_but_not_ruled_out_or_said_ones() {
        let found = chart(vec![
            document(OFFICE, "Office", &[written("ended", "2026-03-01")]),
            document(
                THRESHOLD,
                "Threshold",
                &[
                    written("decided_by", OFFICE),
                    with(&written("decided_by", FINANCE), "ruled_out", "2026-11-21"),
                    with(&said("decided_by", LEAD, LEAD), "since", "2026-11-01"),
                ],
            ),
            document(
                "organization/decisions/vendor",
                "Vendor",
                &[
                    with(&said("decided_by", FINANCE, LEAD), "until", "2026-11-01"),
                    with(&written("decided_by", LEAD), "until", "2026-11-01"),
                ],
            ),
        ]);
        let threshold = &seat(&found, LEAD).holds[0];
        assert_eq!(threshold.slug, THRESHOLD);
        assert_eq!(slugs(&threshold.paper_only), [OFFICE]);
        let vendor = found
            .held_by_no_one
            .iter()
            .find(|holding| holding.slug == "organization/decisions/vendor")
            .unwrap();
        assert_eq!(slugs(&vendor.paper_only), [LEAD]);
    }

    #[test]
    fn short_is_the_part_after_a_spaced_em_dash_and_the_whole_title_otherwise() {
        let found = chart(vec![
            document(
                THRESHOLD,
                "Refunds \u{2014} threshold",
                &[written("decided_by", LEAD)],
            ),
            document(
                "organization/decisions/vendor",
                "Vendor-choice - 2026",
                &[written("decided_by", LEAD)],
            ),
        ]);
        let shorts: Vec<(&str, &str)> = seat(&found, LEAD)
            .holds
            .iter()
            .map(|holding| (holding.title.as_str(), holding.short.as_str()))
            .collect();
        assert_eq!(
            shorts,
            [
                ("Refunds \u{2014} threshold", "threshold"),
                ("Vendor-choice - 2026", "Vendor-choice - 2026"),
            ]
        );
    }

    #[test]
    fn a_units_counts_cover_its_own_seats_and_holdings_but_not_a_room_inside_it() {
        let desk = "organization/units/desk";
        let found = chart(vec![
            document(desk, "Desk", &[written("part_of", TEAM)]),
            document(FINANCE, "Finance", &[written("in", desk)]),
            document(
                THRESHOLD,
                "Threshold",
                &[written("decided_by", TEAM), written("decided_by", LEAD)],
            ),
            document(
                "organization/decisions/vendor",
                "Vendor",
                &[
                    written("decided_by", FINANCE),
                    written("decided_by", OFFICE),
                ],
            ),
            document(
                "organization/commitments/late",
                "Late",
                &[written("promised_by", CLERK), written("due", "2026-11-01")],
            ),
            document(
                "organization/commitments/late-by-the-team",
                "Late by the team",
                &[written("promised_by", TEAM), written("due", "2026-11-10")],
            ),
            document(
                "organization/commitments/not-yet",
                "Not yet",
                &[written("promised_by", LEAD), written("due", "2026-12-01")],
            ),
            document(
                "organization/commitments/late-at-the-desk",
                "Late at the desk",
                &[
                    written("promised_by", FINANCE),
                    written("due", "2026-11-01"),
                ],
            ),
        ]);
        let team = unit(&found, TEAM);
        assert_eq!(
            (team.seats, team.differ, team.past_due),
            (2, 1, 2),
            "{team:?}"
        );
        let desk = unit(&found, desk);
        assert_eq!((desk.seats, desk.differ, desk.past_due), (1, 1, 1));
        let office = unit(&found, OFFICE);
        assert_eq!((office.seats, office.differ, office.past_due), (0, 1, 0));
    }

    #[test]
    fn ask_counts_the_open_questions_that_name_the_seat_and_not_another() {
        let found = chart(vec![asking(
            "organization/systems/ledger",
            "Ledger",
            &[],
            &[
                "Who owns it? (ask organization/roles/lead)",
                "Since when? (ask organization/roles/lead)",
                "Who pays? (ask organization/roles/finance)",
                "Who knows?",
            ],
        )]);
        assert_eq!(
            (
                seat(&found, LEAD).ask,
                seat(&found, FINANCE).ask,
                seat(&found, CLERK).ask
            ),
            (2, 1, 0)
        );
    }

    /// A promise as (title, to, due, past due, days late).
    type PromiseRow<'a> = (&'a str, Option<&'a str>, Option<&'a str>, bool, i64);

    #[test]
    fn a_seats_promises_are_its_open_commitments_with_whom_to_and_the_days_late() {
        let commitment = |name: &str, claims: &[String]| {
            document(&format!("organization/commitments/{name}"), name, claims)
        };
        let found = chart(vec![
            commitment(
                "late",
                &[
                    written("promised_by", LEAD),
                    written("promised_to", FINANCE),
                    written("due", "2026-11-15"),
                    written("state", "promised"),
                ],
            ),
            commitment(
                "later",
                &[written("promised_by", LEAD), written("due", "2026-11-24")],
            ),
            commitment(
                "soon",
                &[
                    written("promised_by", LEAD),
                    written("promised_to", FINANCE),
                    written("promised_to", CLERK),
                    written("due", "2026-12-01"),
                ],
            ),
            commitment(
                "done",
                &[
                    written("promised_by", LEAD),
                    written("due", "2026-11-01"),
                    written("state", "done"),
                ],
            ),
            commitment(
                "dropped",
                &[written("promised_by", LEAD), written("state", "dropped")],
            ),
            commitment(
                "by-the-team",
                &[written("promised_by", TEAM), written("due", "2026-11-01")],
            ),
        ]);
        let lead = seat(&found, LEAD);
        let rows: Vec<PromiseRow<'_>> = lead
            .promises
            .iter()
            .map(|promise| {
                (
                    promise.title.as_str(),
                    promise.to.as_ref().map(|to| to.slug.as_str()),
                    promise.due.as_deref(),
                    promise.past_due,
                    promise.days_late,
                )
            })
            .collect();
        assert_eq!(
            rows,
            [
                ("late", Some(FINANCE), Some("2026-11-15"), true, 10),
                ("later", None, Some("2026-11-24"), true, 1),
                ("soon", None, Some("2026-12-01"), false, 0),
            ]
        );
        assert_eq!(
            lead.past_due,
            Some(PastDuePromises {
                count: 2,
                days_late: 10
            })
        );
        assert_eq!(seat(&found, CLERK).past_due, None);
        assert_eq!(seat(&found, CLERK).promises, []);
    }

    #[test]
    fn days_late_count_calendar_days_across_months_and_leap_years() {
        let day = |text: &str| Day::parse(text).unwrap();
        assert_eq!(days_between("2024-02-28", &day("2024-03-01")), 2);
        assert_eq!(days_between("2023-02-28", &day("2023-03-01")), 1);
        assert_eq!(days_between("2025-12-31", &day("2026-11-25")), 329);
        assert_eq!(days_between("1970-01-01", &day("1970-01-01")), 0);
        assert_eq!(day_number("1970-01-02"), Some(1));
        assert_eq!(days_between("soon", &day("2026-11-25")), 0);
    }

    #[test]
    fn a_goals_stances_say_who_wants_and_opposes_it_and_which_are_known_only_secondhand() {
        fn stances(stances: &[Stance]) -> Vec<(&str, bool)> {
            stances
                .iter()
                .map(|stance| (stance.who.slug.as_str(), stance.secondhand_only))
                .collect()
        }

        let speed = "organization/goals/speed";
        let found = chart(vec![document(
            speed,
            "Speed",
            &[
                said("wanted_by", TEAM, LEAD),
                said("wanted_by", FINANCE, LEAD),
                said("opposed_by", OFFICE, LEAD),
                with(&said("opposed_by", CLERK, LEAD), "ruled_out", "2026-11-21"),
            ],
        )]);
        let speed = goal(&found, speed);
        assert_eq!(stances(&speed.wanted_by), [(TEAM, false), (FINANCE, true)]);
        assert_eq!(stances(&speed.opposed_by), [(OFFICE, true)]);
        assert!(speed.tension);
    }

    #[test]
    fn tension_is_an_opposition_or_a_pull_and_goals_that_pull_sit_together_after_the_tension() {
        let goal_named = |name: &str, claims: &[String]| {
            document(&format!("organization/goals/{name}"), name, claims)
        };
        let found = chart(vec![
            goal_named("a-calm", &[written("wanted_by", TEAM)]),
            goal_named(
                "b-fast",
                &[written("pulls_against", "organization/goals/y-cheap")],
            ),
            goal_named("c-safe", &[written("opposed_by", TEAM)]),
            goal_named(
                "d-ruled",
                &[with(
                    &written("opposed_by", TEAM),
                    "ruled_out",
                    "2026-11-21",
                )],
            ),
            goal_named("y-cheap", &[]),
            goal_named(
                "z-small",
                &[written("pulls_against", "organization/goals/y-cheap")],
            ),
        ]);
        let order: Vec<(&str, bool)> = found
            .goals
            .iter()
            .map(|goal| (goal.title.as_str(), goal.tension))
            .collect();
        assert_eq!(
            order,
            [
                ("b-fast", true),
                ("y-cheap", true),
                ("z-small", true),
                ("c-safe", true),
                ("a-calm", false),
                ("d-ruled", false),
            ]
        );
        assert_eq!(
            slugs(&goal(&found, "organization/goals/b-fast").pulls_against),
            ["organization/goals/y-cheap"]
        );
        assert_eq!(
            slugs(&goal(&found, "organization/goals/y-cheap").pulls_against),
            Vec::<&str>::new()
        );
    }

    #[test]
    fn what_no_standing_answer_holds_is_in_the_tray_and_on_no_seat() {
        let found = chart(vec![
            document("organization/decisions/vendor", "Vendor", &[]),
            document(
                THRESHOLD,
                "Threshold",
                &[with(
                    &written("decided_by", LEAD),
                    "ruled_out",
                    "2026-11-21",
                )],
            ),
            document(
                "organization/decisions/held",
                "Held",
                &[written("decided_by", LEAD)],
            ),
            document(
                "organization/systems/ledger",
                "Ledger",
                &[written("access_granted_by", LEAD)],
            ),
            document("organization/work/refunds", "Refunds", &[]),
            document(
                "organization/work/audits",
                "Audits",
                &[written("done_by", TEAM)],
            ),
            document("organization/goals/speed", "Speed", &[]),
            document(
                "organization/commitments/report",
                "Report",
                &[written("promised_by", LEAD)],
            ),
        ]);
        let tray: Vec<(&str, HoldingType, Hold)> = found
            .held_by_no_one
            .iter()
            .map(|holding| (holding.slug.as_str(), holding.kind, holding.hold))
            .collect();
        assert_eq!(
            tray,
            [
                (THRESHOLD, HoldingType::Decision, Hold::Decides),
                (
                    "organization/decisions/vendor",
                    HoldingType::Decision,
                    Hold::Decides
                ),
                (
                    "organization/systems/ledger",
                    HoldingType::System,
                    Hold::Owns
                ),
                ("organization/work/refunds", HoldingType::Work, Hold::Does),
            ]
        );
        assert_eq!(
            holds(&seat(&found, LEAD).holds),
            [
                ("organization/decisions/held", Hold::Decides, false),
                ("organization/systems/ledger", Hold::OpensAccess, false),
            ]
        );
    }

    #[test]
    fn units_and_seats_keep_the_folders_order_and_holdings_go_by_type_then_title() {
        let found = chart(vec![
            document(
                "organization/work/a-work",
                "A work",
                &[written("done_by", LEAD)],
            ),
            document(
                "organization/systems/b-system",
                "B system",
                &[written("owned_by", LEAD)],
            ),
            document(
                "organization/decisions/z-first",
                "Zebra",
                &[written("decided_by", LEAD)],
            ),
            document(
                "organization/decisions/a-second",
                "Yak",
                &[written("decided_by", LEAD)],
            ),
        ]);
        let titles: Vec<&str> = seat(&found, LEAD)
            .holds
            .iter()
            .map(|holding| holding.title.as_str())
            .collect();
        assert_eq!(titles, ["Yak", "Zebra", "B system", "A work"]);
        let seats: Vec<&str> = found.seats.iter().map(|seat| seat.slug.as_str()).collect();
        assert_eq!(seats, [CLERK, FINANCE, LEAD]);
        let units: Vec<&str> = found.units.iter().map(|unit| unit.slug.as_str()).collect();
        assert_eq!(units, [OFFICE, TEAM]);
    }
}
