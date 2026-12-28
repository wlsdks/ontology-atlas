//! Tickets as the list shows them.

use std::collections::HashMap;
use std::sync::Arc;

use atlas_contract::Count;
use work_tickets::{Ticket, TicketNumber, shared_places};

use super::belongs::place_of;
use super::git_reads::Changed;
use super::held::Read;
use super::repository::{ENDED_LISTED, Stands};
use super::row::{Report, RowRead, TicketRow, TicketState};

pub(super) fn count(of: usize) -> Count {
    Count::of(of as u64)
}

pub(super) fn row_of(
    ticket: &Ticket,
    stands: Stands,
    outside: Option<usize>,
    shares_with: Vec<String>,
) -> TicketRow {
    TicketRow {
        number: ticket.number.to_string(),
        title: ticket.title.clone(),
        state: stands.state,
        agent_now: stands.at_work.now,
        report: ticket
            .closed
            .map_or(Report::NotGiven, |closed_at| Report::Closed {
                closed_at,
                left: count(ticket.open_lines().count()),
            }),
        agent: ticket.agent.clone(),
        task: stands.at_work.task,
        branch: ticket.branch.clone(),
        written_at: ticket.began,
        began_at: ticket.is_taken().then_some(ticket.began),
        last_word_at: ticket.last_word(),
        waiting_since_at: stands.at_work.waiting_since,
        landed_at: ticket.landed.as_ref().and_then(|landed| landed.at),
        places: ticket.scope().iter().map(place_of).collect(),
        outside: outside.map(count),
        shares_with,
    }
}

/// `row` for a ticket that is read, and its bare number for another.
pub(super) fn told(
    number: TicketNumber,
    read: &Read,
    row: impl FnOnce(&Ticket) -> TicketRow,
) -> RowRead {
    let number = number.to_string();
    match read {
        Read::Ticket(ticket) => RowRead::Ticket {
            row: Box::new(row(ticket)),
        },
        Read::Newer => RowRead::Newer { number },
        Read::Damaged => RowRead::Damaged { number },
    }
}

/// Whether the list has it: open, or ended in the last days. Work that is gone ended with its last word.
pub(super) fn is_listed(ticket: &Ticket, state: TicketState, now_ms: i64) -> bool {
    let ended = match state {
        TicketState::Merged => ticket.landed.as_ref().and_then(|landed| landed.at),
        TicketState::Gone => Some(ticket.last_word()),
        _ => None,
    };
    ended.is_none_or(|at| at.epoch_ms() >= now_ms - ENDED_LISTED)
}

/// For each of `open`, the others that may change a place it may change, or did change a file it did. It warns
/// and locks nothing. O(tickets² × places + changed files).
fn shares(open: &[(&Ticket, Option<Arc<Vec<Changed>>>)]) -> Vec<Vec<String>> {
    let mut with: Vec<Vec<bool>> = vec![vec![false; open.len()]; open.len()];
    let mut mark = |one: usize, other: usize| {
        for (one, other) in [(one, other), (other, one)] {
            if let Some(cell) = with.get_mut(one).and_then(|row| row.get_mut(other)) {
                *cell = one != other;
            }
        }
    };
    let scopes: Vec<_> = open.iter().map(|(ticket, _)| ticket.scope()).collect();
    for (one, mine) in scopes.iter().enumerate() {
        for (other, theirs) in scopes.iter().enumerate().skip(one + 1) {
            if !shared_places(mine, theirs).is_empty() {
                mark(one, other);
            }
        }
    }
    let mut changed_by: HashMap<&str, Vec<usize>> = HashMap::new();
    for (at, (_, files)) in open.iter().enumerate() {
        let files = files.iter().flat_map(|files| files.iter());
        for name in files.flat_map(|file| &file.names) {
            let known = changed_by.entry(name).or_default();
            for other in known.iter() {
                mark(at, *other);
            }
            if known.last() != Some(&at) {
                known.push(at);
            }
        }
    }
    let told = with.iter().map(|row| {
        let others = open.iter().zip(row).filter(|(_, shares)| **shares);
        others
            .map(|((ticket, _), _)| ticket.number.to_string())
            .collect()
    });
    told.collect()
}

/// [`shares`] by the number of each ticket.
pub(super) fn sharing(
    open: &[(&Ticket, Option<Arc<Vec<Changed>>>)],
) -> HashMap<TicketNumber, Vec<String>> {
    let numbers = open.iter().map(|(ticket, _)| ticket.number);
    numbers.zip(shares(open)).collect()
}
