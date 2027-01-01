//! All tickets of a repository in the order the picture has them.

use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

use atlas_contract::Moment;
use ticket_ties::Ties;
use work_tickets::{Landed, Ticket, TicketNumber};

use crate::compositions::tickets::agents::TalkNow;
use crate::compositions::tickets::repository::{Present, Stands};
use crate::compositions::tickets::row::TicketState;

/// The order of the page: what nobody took first, what ended long ago last.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Stage {
    NotTaken,
    Open { began: Reverse<Option<Moment>> },
    Ended(Reverse<Moment>),
}

/// When work that is finished ended: once its agent closed it, else once main had it.
fn finished_at(
    closed: Option<Moment>,
    landed: Option<&Landed>,
    began: Option<Moment>,
) -> Option<Moment> {
    // One that landed nobody knows when is no open work.
    closed.or_else(|| landed.and_then(|landed| landed.at.or(began)))
}

/// `None` while it is open or nobody took it. Work that is gone, or of which nothing is known, does not go on: it
/// ended when it was last seen.
pub(crate) fn ended_at(ticket: &Ticket, stands: &Stands) -> Option<Moment> {
    let finished = finished_at(ticket.closed, ticket.landed.as_ref(), ticket.began);
    let goes_on = stands.state.is_open() && stands.state != TicketState::NotKnown;
    finished.or_else(|| (!goes_on && ticket.is_taken()).then(|| stands.last_work(ticket)))
}

fn stage_of(ticket: &Ticket, stands: &Stands) -> Stage {
    match ended_at(ticket, stands) {
        Some(at) => Stage::Ended(Reverse(at)),
        None if ticket.is_taken() => Stage::Open {
            began: Reverse(ticket.began),
        },
        None => Stage::NotTaken,
    }
}

pub(crate) struct Timeline {
    /// In order.
    tickets: Vec<(Stage, Reverse<TicketNumber>)>,
    /// Some ticket is not among them, as it was not read yet.
    pub(crate) lacks_some: bool,
}

impl Timeline {
    /// Reads no ticket: those not in memory have all ended, and their ties tell when.
    pub(crate) fn of(
        present: &Present,
        held: &HashMap<TicketNumber, &Ticket>,
        ties: Option<&Ties>,
        talks: &[TalkNow],
    ) -> Self {
        let not_readable = present.read.iter().filter(|(_, it)| it.ticket().is_none());
        let not_readable = not_readable.map(|(number, _)| *number);
        let of_ties = ties.iter().flat_map(|ties| &ties.unread).copied();
        let not_readable: HashSet<TicketNumber> = not_readable.chain(of_ties).collect();
        let mut tickets = Vec::with_capacity(present.numbers.len());
        let mut lacks_some = false;
        for number in &present.numbers {
            let stage = if let Some(ticket) = held.get(number) {
                Some(stage_of(ticket, &present.stands(ticket, talks)))
            } else {
                let tie = ties.and_then(|ties| ties.tie(*number));
                let ended =
                    tie.and_then(|tie| finished_at(tie.closed, tie.landed.as_ref(), tie.began));
                ended.map(|at| Stage::Ended(Reverse(at)))
            };
            match stage {
                Some(stage) => tickets.push((stage, Reverse(*number))),
                None => lacks_some |= !not_readable.contains(number),
            }
        }
        tickets.sort_unstable();
        Self {
            tickets,
            lacks_some,
        }
    }

    /// The first `most` of those that ended by `until`, or of all, and whether there are more.
    pub(crate) fn page(&self, until: Option<Moment>, most: usize) -> (Vec<TicketNumber>, bool) {
        let (_, rest) = self.tickets.split_at(self.first_by(until));
        let page = rest.iter().take(most).map(|(_, number)| number.0);
        (page.collect(), rest.len() > most)
    }

    /// Those before the first of [`Self::page`], the nearest to it first.
    pub(crate) fn later_than(&self, until: Option<Moment>) -> Vec<TicketNumber> {
        let (later, _) = self.tickets.split_at(self.first_by(until));
        later.iter().rev().map(|(_, number)| number.0).collect()
    }

    fn first_by(&self, until: Option<Moment>) -> usize {
        until.map_or(0, |until| {
            let before = Stage::Ended(Reverse(until));
            self.tickets.partition_point(|(stage, _)| *stage < before)
        })
    }

    /// How many ended on each of the days that begin at `starts`, the newest day first and up to now.
    pub(crate) fn days(&self, mut starts: Vec<Moment>) -> Vec<(Moment, usize)> {
        starts.sort_unstable_by_key(|start| Reverse(*start));
        starts.dedup();
        let mut days: Vec<(Moment, usize)> = starts.into_iter().map(|start| (start, 0)).collect();
        let mut at = 0;
        for (stage, _) in &self.tickets {
            let Stage::Ended(Reverse(ended)) = stage else {
                continue;
            };
            while days.get(at).is_some_and(|(start, _)| ended < start) {
                at += 1;
            }
            let Some((_, tickets)) = days.get_mut(at) else {
                break;
            };
            *tickets += 1;
        }
        days
    }
}
