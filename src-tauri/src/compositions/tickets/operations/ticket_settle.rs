use std::collections::{BTreeMap, HashMap};

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};
use work_tickets::{Addition, LeftLine, SettledAs, TicketNumber, TicketStore};

use super::ticket_write::{MOST_LINES, lines_of};
use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{AskedLine, LONGEST_PATH, NotSettledLine, WhyNotSettled};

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

pub(crate) struct Settling {
    store: TicketStore,
    lines: Vec<LeftLine>,
    how: SettleHow,
}

/// What had settled each line: `Err` where there is no such line.
#[derive(PartialEq)]
pub(crate) struct Stood(Vec<Result<Option<SettledAs>, WhyNotSettled>>);

fn standing(store: &TicketStore, lines: &[LeftLine]) -> Stood {
    let mut read = HashMap::new();
    for line in lines {
        let number = line.ticket;
        read.entry(number)
            .or_insert_with(|| Read::of(store, number));
    }
    let stands = lines.iter().map(|line| match read.get(&line.ticket) {
        Some(Some(Read::Ticket(ticket))) => {
            let is_left = ticket.left().any(|left| left.line == line.line);
            let settled = is_left.then(|| ticket.settled_as(line.line));
            settled.ok_or(WhyNotSettled::Gone)
        }
        Some(Some(Read::Newer)) => Err(WhyNotSettled::Newer),
        Some(Some(Read::Damaged)) => Err(WhyNotSettled::Damaged),
        Some(None) | None => Err(WhyNotSettled::Gone),
    });
    Stood(stands.collect())
}

impl Performs<TicketSettle> for Reads {
    type Target = Settling;
    type Seen = Stood;

    fn offer(&self, input: TicketSettleInput, _: &Budget) -> OfferOf<TicketSettle, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let store = asked
            .map_err(|why| Halt::Refused(TicketActFailure::of_unread(why)))?
            .store;
        let lines = lines_of(input.lines.as_slice()).map_err(Halt::Refused)?;
        if lines.is_empty() {
            return Err(Halt::Refused(TicketActFailure::Empty));
        }
        let seen = standing(&store, &lines);
        let settling = Settling {
            store,
            lines,
            how: input.how,
        };
        Ok(Offered {
            shown: (),
            targets: vec![(settling, seen)],
        })
    }

    fn look(&self, settling: &Settling) -> Result<Stood, TicketActFailure> {
        Ok(standing(&settling.store, &settling.lines))
    }

    fn recorded(settling: &Settling, _: &Stood) -> Record {
        let how = match settling.how {
            SettleHow::NotNeeded => "not-needed",
            SettleHow::Undo => "undo",
        };
        Record::default()
            .in_repository(settling.store.top())
            .place("folder", settling.store.top())
            .number("lines", settling.lines.len() as u64)
            .name("how", how)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Settling, Stood>,
    ) -> Became<TicketSettled, TicketActFailure> {
        let settling = cleared.target();
        let mut not_settled = Vec::new();
        // Each ticket is written once, however many of its lines are named.
        let mut to_write: BTreeMap<TicketNumber, Vec<LeftLine>> = BTreeMap::new();
        for (line, stood) in settling.lines.iter().zip(&cleared.seen().0) {
            let why = match (stood, settling.how) {
                (Err(why), _) => *why,
                (Ok(Some(_)), SettleHow::NotNeeded) | (Ok(None), SettleHow::Undo) => {
                    WhyNotSettled::AlreadySettled
                }
                (Ok(None), SettleHow::NotNeeded) | (Ok(Some(_)), SettleHow::Undo) => {
                    let lines = to_write.entry(line.ticket).or_default();
                    if !lines.contains(line) {
                        lines.push(*line);
                    }
                    continue;
                }
            };
            not_settled.push(not_settled_line(*line, why));
        }
        let how = match settling.how {
            SettleHow::NotNeeded => SettledAs::NotNeeded,
            SettleHow::Undo => SettledAs::OpenAgain,
        };
        for (number, lines) in to_write {
            let additions: Vec<Addition> = lines
                .iter()
                .map(|line| Addition::Settle {
                    line: line.line,
                    how,
                })
                .collect();
            if let Err(error) = settling.store.add(number, &additions) {
                log::warn!("lines of a ticket were not settled: {error}");
                let lines = lines.into_iter();
                not_settled
                    .extend(lines.map(|line| not_settled_line(line, WhyNotSettled::NotSaved)));
            }
        }
        Became::Done(TicketSettled { not_settled })
    }
}

fn not_settled_line(line: LeftLine, why: WhyNotSettled) -> NotSettledLine {
    NotSettledLine {
        ticket: line.ticket.to_string(),
        line: line.line.to_string(),
        why,
    }
}

#[cfg(test)]
#[path = "ticket_settle_tests.rs"]
mod tests;
