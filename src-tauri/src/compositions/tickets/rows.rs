//! Tickets as the list shows them.

use std::cmp::Reverse;
use std::collections::HashMap;
use std::sync::Arc;

use atlas_contract::Count;
use work_tickets::{GitSays, Ticket, TicketNumber, may_change_the_same};

use super::belongs::place_of;
use super::held::Read;
use super::reads::OnTheMap;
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
    let last_work = stands.last_work(ticket);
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
        written_at: ticket.written,
        began_at: ticket.began,
        last_word_at: last_work,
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

/// Whether the list has it: open, or ended in the last days. Work that is gone ended when it was last seen.
pub(super) fn is_listed(ticket: &Ticket, stands: &Stands, now_ms: i64) -> bool {
    let ended = match stands.state {
        TicketState::Merged => ticket.landed.as_ref().and_then(|landed| landed.at),
        TicketState::Gone => Some(stands.last_work(ticket)),
        _ => None,
    };
    ended.is_none_or(|at| at.epoch_ms() >= now_ms - ENDED_LISTED)
}

/// A ticket that is open, and what Git said of it.
pub(super) type Open = (Arc<Ticket>, GitSays);

/// The numbers of the others that may change a place each of `open` may change, by the rule an agent is told
/// of them. O(tickets² × places², with the code of the concepts they name).
pub(super) fn sharing(open: &[Open], map: &OnTheMap) -> HashMap<TicketNumber, Vec<String>> {
    let mut pairs = Vec::new();
    let mut rest = open;
    // Each pair is asked once, since it holds for both.
    while let Some(((ticket, _), others)) = rest.split_first() {
        for other in sharing_with(ticket, others, map) {
            pairs.push((ticket.number, other));
            pairs.push((other, ticket.number));
        }
        rest = others;
    }
    pairs.sort_unstable_by_key(|(_, other)| Reverse(*other));
    let mut shares: HashMap<TicketNumber, Vec<String>> = HashMap::new();
    for (number, other) in pairs {
        shares.entry(number).or_default().push(other.to_string());
    }
    shares
}

/// Those of `others`, in their order.
pub(super) fn sharing_with(ticket: &Ticket, others: &[Open], map: &OnTheMap) -> Vec<TicketNumber> {
    let tickets: Vec<&Ticket> = others.iter().map(|(other, _)| &**other).collect();
    let says = |_: &[&Ticket]| others.iter().map(|(_, says)| *says).collect();
    let shares = may_change_the_same(ticket, &tickets, |concept| map.paths_of(concept), says);
    shares.iter().map(|other| other.ticket.number).collect()
}
