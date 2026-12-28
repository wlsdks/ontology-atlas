use std::convert::Infallible;

use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{AskedLine, LONGEST_PATH, NotSettledLine};

/// The person writes it, and no agent has it yet.
pub(crate) struct TicketWrite;

#[wire(input)]
pub(crate) struct TicketWriteInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The title is made of its first line.
    asked: Text<LONGEST_ASKED>,
    /// The lines this ticket takes up. They are settled by it.
    from: List<AskedLine, MOST_LINES>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketWritten {
    /// `T-214`.
    pub(crate) number: String,
    /// Those of `from` that stay open or were settled before. The ticket stands either way.
    pub(crate) not_settled: Vec<NotSettledLine>,
}

const LONGEST_ASKED: usize = 300;
pub(super) const MOST_LINES: usize = 200;

impl Operation for TicketWrite {
    const NAME: &'static str = "ticket_write";
    const SUMMARY: &'static str = "Writes a ticket in the person's own words, for an agent to take, and settles by it what others left.";
}

impl Act for TicketWrite {
    type Input = TicketWriteInput;
    type Shown = ();
    type Did = TicketWritten;
    type Failure = TicketActFailure;
}

impl Performs<TicketWrite> for Reads {
    type Target = Infallible;
    type Seen = bool;

    fn offer(&self, _: TicketWriteInput, _: &Budget) -> OfferOf<TicketWrite, Self> {
        Err(Halt::Refused(TicketActFailure::NoRepository))
    }

    fn look(&self, target: &Infallible) -> Result<bool, TicketActFailure> {
        match *target {}
    }

    fn recorded(target: &Infallible, _: &bool) -> Record {
        match *target {}
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Infallible, bool>,
    ) -> Became<TicketWritten, TicketActFailure> {
        match *cleared.target() {}
    }
}
