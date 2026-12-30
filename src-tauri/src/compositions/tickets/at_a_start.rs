//! The ticket of a piece of work a person starts in Atlas, written before its agent opens.

use std::time::{Duration, Instant};

use started_work::{WorkToWriteDown, WritesTickets};
use work_tickets::{AskedIs, Begun, NewTicket, NotWritten, Plan, Taker, TicketStore, WrittenBy};

/// A person waits for their agent meanwhile.
const LONGEST_LOOK: Duration = Duration::from_secs(2);

pub(crate) struct TicketsAtAStart;

impl WritesTickets for TicketsAtAStart {
    fn work_starts(&self, work: &WorkToWriteDown<'_>) {
        // Work whose ticket could not be written is listed as work without one.
        let _unwritten = write(work);
    }
}

fn write(work: &WorkToWriteDown<'_>) -> Result<Begun, NotWritten> {
    let store = TicketStore::of_until(work.folder, Instant::now() + LONGEST_LOOK)?;
    let place = store.place_of(work.folder)?;
    store.begin(&NewTicket {
        written_by: WrittenBy::Start,
        asked: work.asked.to_owned(),
        asked_is: AskedIs::TheirWords,
        title: None,
        plan: Plan::default(),
        taker: Some(Taker {
            agent: work.agent.map(str::to_owned),
            place,
        }),
    })
}

#[cfg(test)]
#[path = "at_a_start_tests.rs"]
mod tests;
