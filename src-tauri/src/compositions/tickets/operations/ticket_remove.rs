use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, Operation, Text, wire};
use work_tickets::{TicketNumber, TicketStore};

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::reads::{Asked, Reads};
use crate::compositions::tickets::repository::locked;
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

pub(crate) struct Removing {
    asked: Asked,
    number: TicketNumber,
    how: RemoveHow,
}

/// The own id of the ticket under that number; `None` where there is none.
#[derive(PartialEq)]
pub(crate) struct IdSeen(Option<String>);

fn id_at(store: &TicketStore, number: TicketNumber) -> Result<IdSeen, TicketActFailure> {
    match Read::of(store, number) {
        None => Ok(IdSeen(None)),
        Some(Read::Ticket(ticket)) => Ok(IdSeen(Some(ticket.id.clone()))),
        Some(Read::Newer) => Err(TicketActFailure::Newer),
        Some(Read::Damaged) => Err(TicketActFailure::Damaged),
    }
}

impl Performs<TicketRemove> for Reads {
    type Target = Removing;
    type Seen = IdSeen;

    fn offer(&self, input: TicketRemoveInput, _: &Budget) -> OfferOf<TicketRemove, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let asked = asked.map_err(|why| Halt::Refused(TicketActFailure::of_unread(why)))?;
        let not_there = Halt::Refused(TicketActFailure::NotThere);
        let Some(number) = TicketNumber::parse(input.number.as_str()) else {
            return Err(not_there);
        };
        let seen = id_at(&asked.store, number).map_err(Halt::Refused)?;
        let can_be_done = match input.how {
            RemoveHow::Remove => seen.0.is_some(),
            RemoveHow::PutBack => locked(&asked.repository.removed).contains_key(&number),
        };
        if !can_be_done {
            return Err(not_there);
        }
        let removing = Removing {
            asked,
            number,
            how: input.how,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(removing, seen)],
        })
    }

    fn look(&self, removing: &Removing) -> Result<IdSeen, TicketActFailure> {
        id_at(&removing.asked.store, removing.number)
    }

    fn recorded(removing: &Removing, _: &IdSeen) -> Record {
        let how = match removing.how {
            RemoveHow::Remove => "remove",
            RemoveHow::PutBack => "put-back",
        };
        Record::default()
            .in_repository(removing.asked.store.top())
            .name("name", &removing.number.to_string())
            .name("how", how)
    }

    fn perform(&self, cleared: Cleared<'_, Removing, IdSeen>) -> Became<(), TicketActFailure> {
        let Removing { asked, number, how } = cleared.target();
        let mut removed = locked(&asked.repository.removed);
        let done = match how {
            RemoveHow::Remove => asked.store.remove(*number).map(|one| {
                removed.insert(*number, one);
            }),
            RemoveHow::PutBack => {
                let Some(one) = removed.get(number) else {
                    return Became::NotDone(TicketActFailure::NotThere);
                };
                let done = asked.store.put_back(one);
                if done.is_ok() {
                    removed.remove(number);
                }
                done
            }
        };
        match done {
            Ok(()) => Became::Done(()),
            Err(why) => Became::NotDone(TicketActFailure::of_unwritten(&why)),
        }
    }
}

#[cfg(test)]
#[path = "ticket_remove_tests.rs"]
mod tests;
