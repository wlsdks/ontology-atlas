//! The ticket of a piece of work a person starts in Atlas, written before its agent opens.

use std::sync::Arc;
use std::time::{Duration, Instant};

use started_work::{StartedWork, TicketAsked, WorkToWriteDown, WritesTickets};
use work_tickets::{
    AskedIs, Begun, NewTicket, NotWritten, Plan, Taker, TicketNumber, TicketStore, WrittenBy,
};

/// A person waits for their agent meanwhile.
const LONGEST_LOOK: Duration = Duration::from_secs(2);

pub(crate) struct TicketsAtAStart;

impl TicketsAtAStart {
    pub(crate) fn stand_by(work: &StartedWork) {
        work.write_tickets_with(Arc::new(Self));
    }
}

impl WritesTickets for TicketsAtAStart {
    fn work_starts(&self, work: &WorkToWriteDown<'_>) {
        // Work whose ticket could not be written is listed as work without one.
        let _unwritten = write(work);
    }
}

fn write(work: &WorkToWriteDown<'_>) -> Result<Begun, NotWritten> {
    let store = TicketStore::of_until(work.folder, Instant::now() + LONGEST_LOOK)?;
    let taker = Taker {
        began: None,
        agent: work.agent.map(str::to_owned),
        place: store.place_of(work.folder)?,
    };
    match work.ticket {
        TicketAsked::Written { asked } => store.begin(&NewTicket {
            written_by: WrittenBy::Start,
            asked: asked.clone(),
            asked_is: AskedIs::TheirWords,
            title: None,
            plan: Plan::default(),
            taker: Some(taker),
        }),
        TicketAsked::Taken { number, repository } => {
            // Another repository has a ticket of the same number.
            store.place_of(repository)?;
            let number = TicketNumber::parse(number).ok_or(NotWritten::NoSuchTicket)?;
            store.take(number, &taker, &Plan::default())
        }
    }
}

#[cfg(test)]
#[path = "at_a_start_tests.rs"]
mod tests;
