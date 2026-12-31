use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};
use work_tickets::{
    AskedIs, Begun, GitNow, LeftLine, LineId, NewTicket, NotSettled, NotWritten, Plan, Taker,
    TicketNumber, TicketStore, WrittenBy,
};

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{AskedLine, LONGEST_PATH, NotSettledLine, WhyNotSettled};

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
    /// The worktree whose branch it is for, where work goes on without one; else it waits for an agent.
    worktree: Option<Text<LONGEST_PATH>>,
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

pub(crate) struct Writing {
    store: TicketStore,
    asked: String,
    from: Vec<LeftLine>,
    worktree: Option<PathBuf>,
}

impl Writing {
    fn taker(&self) -> Result<Option<Taker>, NotWritten> {
        let Some(worktree) = &self.worktree else {
            return Ok(None);
        };
        let mut place = self.store.place_of(worktree)?;
        let went_on = GitNow::of(&self.store)?.went_on_from(&place)?;
        let (start, began) = went_on.unzip();
        place.start = start.or(place.start);
        Ok(Some(Taker {
            agent: None,
            place,
            began,
        }))
    }
}

/// The Git folder it is written into, since the folder that was asked about may be another repository by now.
#[derive(PartialEq)]
pub(crate) struct Within(PathBuf);

/// `Err` for a line whose name is none.
pub(super) fn lines_of(lines: &[AskedLine]) -> Result<Vec<LeftLine>, TicketActFailure> {
    let read = lines.iter().map(|line| {
        Some(LeftLine {
            ticket: TicketNumber::parse(line.ticket.as_str())?,
            line: LineId::parse(line.line.as_str())?,
        })
    });
    read.collect::<Option<_>>().ok_or(TicketActFailure::Empty)
}

impl From<NotSettled> for NotSettledLine {
    fn from(not: NotSettled) -> Self {
        use work_tickets::WhyNotSettled as Why;
        Self {
            ticket: not.line.ticket.to_string(),
            line: not.line.line.to_string(),
            why: match not.why {
                Why::Gone => WhyNotSettled::Gone,
                Why::AlreadySettled => WhyNotSettled::AlreadySettled,
                Why::Newer => WhyNotSettled::Newer,
                Why::Damaged => WhyNotSettled::Damaged,
                Why::TooMany | Why::NotSaved => WhyNotSettled::NotSaved,
            },
        }
    }
}

impl Performs<TicketWrite> for Reads {
    type Target = Writing;
    type Seen = Within;

    fn offer(&self, input: TicketWriteInput, _: &Budget) -> OfferOf<TicketWrite, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let store = asked
            .map_err(|why| Halt::Refused(TicketActFailure::of_unread(why)))?
            .store;
        let words = input.asked.as_str().trim();
        if words.is_empty() {
            return Err(Halt::Refused(TicketActFailure::Empty));
        }
        let from = lines_of(input.from.as_slice()).map_err(Halt::Refused)?;
        let seen = Within(store.shared().to_path_buf());
        let writing = Writing {
            store,
            asked: words.to_string(),
            from,
            worktree: input.worktree.map(|it| PathBuf::from(it.as_str())),
        };
        Ok(Offered {
            shown: (),
            targets: vec![(writing, seen)],
        })
    }

    fn look(&self, writing: &Writing) -> Result<Within, TicketActFailure> {
        let now = TicketStore::of(writing.store.top());
        let now = now.map_err(|why| TicketActFailure::of_unwritten(&why))?;
        Ok(Within(now.shared().to_path_buf()))
    }

    fn recorded(writing: &Writing, _: &Within) -> Record {
        Record::default()
            .in_repository(writing.store.top())
            .place("folder", writing.store.top())
            .number("takes-up", writing.from.len() as u64)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, Writing, Within>,
    ) -> Became<TicketWritten, TicketActFailure> {
        let writing = cleared.target();
        let taker = match writing.taker() {
            Ok(taker) => taker,
            Err(why) => return Became::NotDone(TicketActFailure::of_unwritten(&why)),
        };
        let new = NewTicket {
            written_by: WrittenBy::Person,
            asked: writing.asked.clone(),
            asked_is: AskedIs::TheirWords,
            title: None,
            plan: Plan::default(),
            taker,
        };
        match writing.store.begin_from(&new, &writing.from) {
            Ok((Begun::AlreadyOpen(_), _)) => Became::NotDone(TicketActFailure::HasOne),
            Ok((begun, not_settled)) => Became::Done(TicketWritten {
                number: begun.ticket().number.to_string(),
                not_settled: not_settled.into_iter().map(Into::into).collect(),
            }),
            Err(why) => Became::NotDone(TicketActFailure::of_unwritten(&why)),
        }
    }

    fn recorded_after(did: &TicketWritten) -> Record {
        Record::default().name("ticket", &did.number)
    }
}

#[cfg(test)]
#[path = "ticket_write_tests.rs"]
mod tests;
