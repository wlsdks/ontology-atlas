use std::convert::Infallible;
use std::time::{Duration, Instant};

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use work_tickets::{LONGEST_WALK, Linked, Links, TakenUp, Ticket, TicketNumber, Under, linked};

use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{
    LONGEST_NUMBER, LONGEST_PATH, RowRead, TicketRow, TicketsUnread,
};
use crate::compositions::tickets::rows::{row_of, told};

pub(crate) struct TicketLinks;

#[wire(input)]
pub(crate) struct TicketLinksInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// `T-214`.
    number: Text<LONGEST_NUMBER>,
}

#[wire(output)]
pub(crate) enum TicketLinksOutput {
    Read {
        /// The lowest number first, the asked one among them, each once; none where that one is not there.
        tickets: Vec<LinkedTicket>,
        /// Those a line names that are not linked by it: it was taken back, or no such ticket ever was.
        not_linked: Vec<String>,
        /// Not every ticket that a line names was read, so there may be more.
        goes_on: bool,
    },
    Unread {
        why: TicketsUnread,
    },
}

/// One ticket of the line of work that the asked one stands in.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LinkedTicket {
    pub(crate) number: String,
    /// `null` for a ticket that is deleted.
    pub(crate) read: Option<RowRead>,
    /// What it left that the asked one, or a ticket between the two, took up.
    pub(crate) left: Vec<String>,
    /// What it took up of the asked one, or of a ticket between the two.
    pub(crate) took_up: Vec<TookUp>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TookUp {
    /// The ticket that left it.
    pub(crate) from: String,
    pub(crate) text: String,
}

impl Operation for TicketLinks {
    const NAME: &'static str = "ticket_links";
    const SUMMARY: &'static str =
        "The tickets one ticket is linked with, by the lines one left and another took up.";
}

impl Fetch for TicketLinks {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketLinksInput;
    type Output = TicketLinksOutput;
    type Failure = Infallible;

    fn subject(input: &TicketLinksInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketLinks> for Reads {
    fn fetch(
        &self,
        input: TicketLinksInput,
        budget: &Budget,
    ) -> Result<TicketLinksOutput, Halt<Infallible>> {
        let none = Links {
            tickets: Vec::new(),
            not_linked: Vec::new(),
            goes_on: false,
        };
        let number = TicketNumber::parse(input.number.as_str());
        let folder = input.repository_path.as_str();
        let told = self.with_present(folder, budget, |asked, present, talks| {
            let read = |number| present.read_of(&asked.store, number);
            let opened = number.and_then(|number| Some((number, read(number)?)));
            let links = opened.map_or(none, |(number, opened)| {
                let until = Instant::now() + LONGEST_WALK;
                linked(number, opened, until, ticket_in, |number| {
                    match read(number) {
                        Some(read) => Under::Here(read),
                        None if asked.store.never_gave(number) => Under::NeverWas,
                        None => Under::Deleted,
                    }
                })
            });
            let row =
                |ticket: &Ticket| row_of(ticket, present.stands(ticket, talks), None, Vec::new());
            TicketLinksOutput::Read {
                goes_on: links.goes_on,
                not_linked: links.not_linked.iter().map(ToString::to_string).collect(),
                tickets: links
                    .tickets
                    .into_iter()
                    .map(|one| LinkedTicket::of(one, row))
                    .collect(),
            }
        })?;
        Ok(told.unwrap_or_else(|why| TicketLinksOutput::Unread { why }))
    }
}

fn ticket_in(read: &Read) -> Option<&Ticket> {
    read.ticket().map(AsRef::as_ref)
}

impl LinkedTicket {
    fn of(one: Linked<Read>, row: impl FnOnce(&Ticket) -> TicketRow) -> Self {
        Self {
            number: one.number.to_string(),
            read: one.file.map(|read| told(one.number, &read, row)),
            left: one.left,
            took_up: one.took_up.into_iter().map(TookUp::of).collect(),
        }
    }
}

impl TookUp {
    fn of(line: TakenUp) -> Self {
        Self {
            from: line.from.to_string(),
            text: line.text,
        }
    }
}

#[cfg(test)]
#[path = "ticket_links_tests.rs"]
mod tests;
