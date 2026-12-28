use std::convert::Infallible;

use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};

use super::ticket_write::MOST_LINES;
use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{AskedLine, LONGEST_PATH, NotSettledLine};

/// It changes no work: a line only leaves or joins what is open.
pub(crate) struct TicketSettle;

#[wire(input)]
pub(crate) struct TicketSettleInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    lines: List<AskedLine, MOST_LINES>,
    how: SettleHow,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SettleHow {
    NotNeeded,
    /// They are open again, whatever settled them.
    Undo,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketSettled {
    /// Those that stand as they did.
    pub(crate) not_settled: Vec<NotSettledLine>,
}

impl Operation for TicketSettle {
    const NAME: &'static str = "ticket_settle";
    const SUMMARY: &'static str =
        "Marks lines that tickets left as not needed, or opens them again.";
}

impl Act for TicketSettle {
    type Input = TicketSettleInput;
    type Shown = ();
    type Did = TicketSettled;
    type Failure = TicketActFailure;
}

impl Performs<TicketSettle> for Reads {
    type Target = Infallible;
    type Seen = bool;

    fn offer(&self, _: TicketSettleInput, _: &Budget) -> OfferOf<TicketSettle, Self> {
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
    ) -> Became<TicketSettled, TicketActFailure> {
        match *cleared.target() {}
    }
}
