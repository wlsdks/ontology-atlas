use std::convert::Infallible;

use act_door::{Became, Cleared, OfferOf, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_NUMBER, LONGEST_PATH};

/// No branch, commit or folder is touched.
pub(crate) struct TicketRemove;

#[wire(input)]
pub(crate) struct TicketRemoveInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// `T-214`.
    number: Text<LONGEST_NUMBER>,
    how: RemoveHow,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RemoveHow {
    Remove,
    PutBack,
}

impl Operation for TicketRemove {
    const NAME: &'static str = "ticket_remove";
    const SUMMARY: &'static str =
        "Takes a ticket's file away, or puts back one that was removed since Atlas opened.";
}

impl Act for TicketRemove {
    type Input = TicketRemoveInput;
    type Shown = ();
    type Did = ();
    type Failure = TicketActFailure;
}

impl Performs<TicketRemove> for Reads {
    type Target = Infallible;
    type Seen = bool;

    fn offer(&self, _: TicketRemoveInput, _: &Budget) -> OfferOf<TicketRemove, Self> {
        Err(Halt::Refused(TicketActFailure::NoRepository))
    }

    fn look(&self, target: &Infallible) -> Result<bool, TicketActFailure> {
        match *target {}
    }

    fn recorded(target: &Infallible, _: &bool) -> Record {
        match *target {}
    }

    fn perform(&self, cleared: Cleared<'_, Infallible, bool>) -> Became<(), TicketActFailure> {
        match *cleared.target() {}
    }
}
