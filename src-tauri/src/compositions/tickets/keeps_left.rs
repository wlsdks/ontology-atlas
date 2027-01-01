//! What tickets leave again and again, by the label their agents gave it.

use std::cmp::Reverse;
use std::collections::BTreeMap;

use atlas_contract::{Count, Moment};
use work_tickets::{Left, SettledBy, Ticket};

use super::operations::{KeepsBeingLeft, LeftGroup, LeftLine};

const DAYS: i64 = 30;
pub(super) const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Left by fewer, it is no habit yet.
const FEWEST_TICKETS: usize = 3;
const MOST_GROUPS: usize = 5;
pub(super) const MOST_LINES: usize = 200;

/// Agents write one label in many ways.
fn key_of(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    words.join(" ").to_lowercase()
}

/// Whether what was left at `at` still counts.
pub(super) const fn is_lately(at: Moment, now_ms: i64) -> bool {
    at.epoch_ms() >= now_ms - DAYS * DAY_MS
}

fn is_recent(ticket: &Ticket, now_ms: i64) -> bool {
    ticket
        .closed
        .is_some_and(|closed| is_lately(closed, now_ms))
}

/// From when what a finished ticket left counts, settled since or not. One that landed and is not closed may still
/// leave something, and counts from its landing meanwhile.
pub(super) fn leaves_from(ticket: &Ticket) -> Option<Moment> {
    match ticket.closed {
        Some(closed) => ticket.left().next().is_some().then_some(closed),
        None => ticket.landed.as_ref().and_then(|landed| landed.at),
    }
}

/// The other tickets that left the label open.
pub(super) fn also_left_by(tickets: &[&Ticket], of: &Ticket, label: &str, now_ms: i64) -> usize {
    let key = key_of(label);
    let left_it = |ticket: &&&Ticket| {
        ticket.number != of.number
            && is_recent(ticket, now_ms)
            && ticket.open_lines().any(|left| key_of(&left.about) == key)
    };
    tickets.iter().filter(left_it).count()
}

/// Those that still count, the one closed last first.
fn closed_lately<'t>(tickets: &[&'t Ticket], now_ms: i64) -> Vec<&'t Ticket> {
    let mut closed: Vec<&Ticket> = tickets.to_vec();
    closed.retain(|ticket| is_recent(ticket, now_ms));
    closed.sort_by_key(|ticket| Reverse((ticket.closed, ticket.number)));
    closed
}

/// Whether its agent said that nobody else can settle it.
pub(super) fn is_for_person(left: &Left) -> bool {
    left.settled_by == Some(SettledBy::Person)
}

/// The open lines that wait for a person, each with its ticket.
pub(super) fn left_for_person<'t>(
    tickets: &[&'t Ticket],
    now_ms: i64,
) -> Vec<(&'t Ticket, &'t Left)> {
    let closed = closed_lately(tickets, now_ms).into_iter();
    let lines = closed.flat_map(|ticket| ticket.open_lines().map(move |left| (ticket, left)));
    lines.filter(|(_, left)| is_for_person(left)).collect()
}

/// O(lines that were left).
pub(super) fn keeps_being_left(tickets: &[&Ticket], now_ms: i64) -> KeepsBeingLeft {
    let mut groups: BTreeMap<String, Vec<(&Ticket, LeftLine, &str)>> = BTreeMap::new();
    for ticket in closed_lately(tickets, now_ms) {
        for left in ticket.open_lines() {
            let line = LeftLine {
                ticket: ticket.number.to_string(),
                line: left.line.to_string(),
                text: left.text.clone(),
            };
            let group = groups.entry(key_of(&left.about)).or_default();
            group.push((ticket, line, &left.about));
        }
    }
    let counted = groups.into_iter().filter_map(|(key, lines)| {
        let mut numbers: Vec<_> = lines.iter().map(|(ticket, ..)| ticket.number).collect();
        numbers.dedup();
        let is_habit = !key.is_empty() && numbers.len() >= FEWEST_TICKETS;
        is_habit.then_some((numbers.len(), lines))
    });
    let mut counted: Vec<_> = counted.collect();
    counted.sort_by_key(|(tickets, _)| Reverse(*tickets));
    counted.truncate(MOST_GROUPS);
    let groups = counted.into_iter().map(|(tickets, lines)| LeftGroup {
        about: lines
            .first()
            .map_or_default(|(_, _, about)| (*about).to_string()),
        tickets: Count::of(tickets as u64),
        lines: lines
            .into_iter()
            .map(|(_, line, _)| line)
            .take(MOST_LINES)
            .collect(),
    });
    KeepsBeingLeft {
        groups: groups.collect(),
    }
}
