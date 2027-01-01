//! What tickets leave again and again, by the label their agents gave it.

use std::cmp::Reverse;
use std::collections::BTreeMap;

use atlas_contract::{Count, Moment};
use work_tickets::Ticket;

use super::operations::{KeepsBeingLeft, LeftGroup, LeftLine};

const DAYS: i64 = 30;
pub(super) const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Left by fewer, it is no habit yet.
const FEWEST_TICKETS: usize = 3;
const MOST_GROUPS: usize = 5;
const MOST_LINES: usize = 200;

/// Agents write one label in many ways.
fn key_of(label: &str) -> String {
    let words: Vec<&str> = label.split_whitespace().collect();
    words.join(" ").to_lowercase()
}

/// Whether what was left at `closed` still counts.
pub(super) const fn is_lately(closed: Moment, now_ms: i64) -> bool {
    closed.epoch_ms() >= now_ms - DAYS * DAY_MS
}

fn is_recent(ticket: &Ticket, now_ms: i64) -> bool {
    ticket
        .closed
        .is_some_and(|closed| is_lately(closed, now_ms))
}

/// Whether what the ticket left, settled since or not, counts among what is left again.
pub(super) fn has_left_lately(ticket: &Ticket, now_ms: i64) -> bool {
    is_recent(ticket, now_ms) && ticket.left().next().is_some()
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

/// O(lines that were left).
pub(super) fn keeps_being_left(tickets: &[&Ticket], now_ms: i64) -> KeepsBeingLeft {
    let mut closed: Vec<&Ticket> = tickets.to_vec();
    closed.retain(|ticket| is_recent(ticket, now_ms));
    closed.sort_by_key(|ticket| Reverse((ticket.closed, ticket.number)));
    let mut groups: BTreeMap<String, Vec<(&Ticket, LeftLine, &str)>> = BTreeMap::new();
    for ticket in closed {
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
