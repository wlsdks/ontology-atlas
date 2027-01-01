//! The tickets of one repository as they were last read. A file is read again only when it moved.

use std::collections::BTreeMap;
use std::io;
use std::sync::Arc;

use work_tickets::{Found, NEWEST, NotWritten, Ticket, TicketNumber, TicketStore};

use super::keeps_left::{is_lately, leaves_from};
use super::marks::{FileMark, TicketMarks};

#[derive(Debug, Clone)]
pub(super) enum Read {
    Ticket(Arc<Ticket>),
    Newer,
    Damaged,
}

impl Read {
    /// `None` for a ticket that is not there any more.
    pub(super) fn of(store: &TicketStore, number: TicketNumber) -> Option<Self> {
        Some(match store.read(number) {
            Ok(Found::Ticket(ticket)) => Self::Ticket(Arc::from(ticket)),
            Ok(Found::Newer) => Self::Newer,
            Err(NotWritten::NoSuchTicket) => return None,
            Ok(Found::Damaged) | Err(_) => Self::Damaged,
        })
    }

    pub(super) fn ticket_mut(&mut self) -> Option<&mut Arc<Ticket>> {
        match self {
            Self::Ticket(ticket) => Some(ticket),
            Self::Newer | Self::Damaged => None,
        }
    }

    pub(super) fn ticket(&self) -> Option<&Arc<Ticket>> {
        match self {
            Self::Ticket(ticket) => Some(ticket),
            Self::Newer | Self::Damaged => None,
        }
    }

    pub(super) fn is_unfinished(&self) -> bool {
        self.ticket().is_some_and(|ticket| ticket.landed.is_none())
    }
}

type Marked = BTreeMap<TicketNumber, (Option<FileMark>, Read)>;

/// Past [`NEWEST`] only those whose work was not seen in main, and those that left something lately or still
/// may, stay in memory.
#[derive(Debug, Default)]
pub(super) struct Held {
    read: Marked,
    /// The finished ones past the newest that left something lately or still may. Git is asked nothing of them.
    left: Marked,
    has_read_older: bool,
}

impl Held {
    /// Those past the newest that are still looked at.
    pub(super) fn older(&self, numbers: &[TicketNumber]) -> Vec<TicketNumber> {
        let newest = numbers.get(..NEWEST).unwrap_or(numbers);
        let Some(oldest_of_them) = newest.last() else {
            return Vec::new();
        };
        let unfinished = self.read.range(..oldest_of_them);
        let left = self.left.range(..oldest_of_them);
        unfinished.chain(left).map(|(at, _)| *at).collect()
    }

    pub(super) fn marks(&self, store: &TicketStore) -> io::Result<TicketMarks> {
        let numbers = store.numbers()?;
        TicketMarks::of(store, self.older(&numbers).into_iter())
    }

    /// Brings what is held to where `marks` stand: O(tickets), and one read for each that moved.
    pub(super) fn follow(&mut self, store: &TicketStore, marks: &TicketMarks, now_ms: i64) {
        let is_newest = |at: usize| at < NEWEST;
        let mut before = std::mem::take(&mut self.read);
        let mut left = std::mem::take(&mut self.left);
        for (at, number) in marks.numbers.iter().enumerate() {
            let held = before.remove(number).or_else(|| left.remove(number));
            if !is_newest(at) && held.is_none() {
                continue;
            }
            let mark = marks.of_ticket(*number);
            let now = match held {
                Some((of, read)) if of == mark && mark.is_some() => Some(read),
                _ => Read::of(store, *number),
            };
            let Some(read) = now else { continue };
            if is_newest(at) || read.is_unfinished() {
                self.read.insert(*number, (mark, read));
            } else if (read.ticket().and_then(|ticket| leaves_from(ticket)))
                .is_some_and(|at| is_lately(at, now_ms))
            {
                self.left.insert(*number, (mark, read));
            }
        }
    }

    /// Reads those past the newest once, which takes as long as there are many. Answers whether it did.
    pub(super) fn read_older(&mut self, numbers: &[TicketNumber], read: Vec<(TicketNumber, Read)>) {
        for (number, one) in read {
            let is_there = numbers.binary_search_by(|it| number.cmp(it)).is_ok();
            if !is_there || self.read.contains_key(&number) {
                continue;
            }
            let held = if one.is_unfinished() {
                &mut self.read
            } else {
                &mut self.left
            };
            held.entry(number).or_insert((None, one));
        }
        self.has_read_older = true;
    }

    pub(super) fn is_still_reading(&self, numbers: &[TicketNumber]) -> bool {
        numbers.len() > NEWEST && !self.has_read_older
    }

    /// The highest number first.
    pub(super) fn all(&self) -> Vec<(TicketNumber, Read)> {
        let held = self.read.iter().rev();
        held.map(|(number, (_, read))| (*number, read.clone()))
            .collect()
    }

    /// The finished ones past the newest that left something lately or still may.
    pub(super) fn left(&self) -> Vec<Arc<Ticket>> {
        let tickets = self.left.values().filter_map(|(_, read)| read.ticket());
        tickets.cloned().collect()
    }
}
