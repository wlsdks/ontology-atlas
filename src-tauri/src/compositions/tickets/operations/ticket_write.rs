use std::path::PathBuf;

use act_door::{Became, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{Act, Budget, Halt, List, Operation, Text, wire};
use work_tickets::{
    AskedIs, Begun, ConceptUid, GitNow, LeftLine, LineId, MOST_SEEN_IN, Mends, NewTicket,
    NotSettled, NotWritten, Plan, Scope, Taker, TicketNumber, TicketStore, WrittenBy,
};

use super::tickets_of_line::AskedPlace;
use super::tickets_outside_scope::PartPlace;

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::outside_scope::compared::Compared;
use crate::compositions::tickets::outside_scope::often::standing;
use crate::compositions::tickets::outside_scope::settled::{Barred, Work};
use crate::compositions::tickets::outside_scope::ties_read::NotYet;
use crate::compositions::tickets::reads::{Reads, now_ms};
use crate::compositions::tickets::row::{AskedLine, LONGEST_PATH, NotSettledLine, WhyNotSettled};
use crate::compositions::work_changes::operations::AskedMap;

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
    /// The line it is to settle, by the two places it was told with, and no `from` or `worktree` beside it. The
    /// ticket names both, and the newest tickets behind the line. Refused where there is no such line any
    /// more, and where a ticket is on it already.
    line: Option<LineToSettle>,
    /// The worktree whose branch it is for, where work goes on without one; else it waits for an agent.
    worktree: Option<Text<LONGEST_PATH>>,
}

#[wire(input)]
pub(crate) struct LineToSettle {
    from: AskedPlace,
    to: AskedPlace,
    /// As for the lines.
    map: Option<AskedMap>,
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
    line: Option<Settling>,
    worktree: Option<PathBuf>,
}

/// The line a ticket is written for.
struct Settling {
    mends: Mends,
    uids: Vec<ConceptUid>,
    /// The last ticket that was looked at for one that settles it already.
    known: Option<TicketNumber>,
}

impl Reads {
    /// Reads which tickets stand behind `line` now.
    fn settling(
        &self,
        folder: &str,
        line: &LineToSettle,
        budget: &Budget,
    ) -> Result<Settling, Halt<TicketActFailure>> {
        let refused = |why| Err(Halt::Refused(why));
        let ground = match self.ground(folder, budget)? {
            Ok(ground) => ground,
            // The page has the line of an answer, so this is over in a moment.
            Err(NotYet::Reading(_)) => return refused(TicketActFailure::Busy),
            Err(NotYet::Unread(why)) => return refused(TicketActFailure::of_unread(why)),
        };
        let map = line.map.as_ref();
        let Ok(compared) = Compared::of(
            &ground.ties,
            self,
            map,
            &ground.tops,
            &ground.files_now,
            ground.git_ends,
            now_ms(),
        ) else {
            return refused(TicketActFailure::Busy);
        };
        let ends = [&line.from, &line.to].map(PartPlace::from);
        let [from, to] = ends.each_ref().map(|end| compared.id_of(end));
        let standing = standing(compared.merged(), &compared.counted(), &compared);
        let told = ground.lines(&standing, &compared);
        let found = told
            .lines
            .iter()
            .find(|(line, _)| (Some(line.from), Some(line.to)) == (from, to));
        let Some(&(line, work)) = found else {
            return refused(TicketActFailure::NotThere);
        };
        let barred = match (work, told.barred(&line, work, &compared)) {
            (Work::OnIt(_), _) | (_, Some(Barred::TooFewSince | Barred::Calmer)) => {
                Some(TicketActFailure::HasOne)
            }
            (_, Some(Barred::NeedsMap)) => Some(TicketActFailure::NeedsMap),
            (_, Some(Barred::NotNameable) | None) => None,
        };
        if let Some(why) = barred {
            return refused(why);
        }
        let Some([from, to]) = compared.ends_named(&line) else {
            return refused(TicketActFailure::NotNameable);
        };
        let uids = [&from, &to].into_iter().filter_map(|end| match end {
            Scope::Concept(slug) => ConceptUid::of(slug, compared.names().uid_of(slug)?),
            Scope::LostConcept(_) | Scope::Path(_) => None,
        });
        let behind = compared.behind(line.from, line.to);
        Ok(Settling {
            uids: uids.collect(),
            known: ground.newest,
            mends: Mends {
                seen_in: behind.take(MOST_SEEN_IN).collect(),
                from,
                to,
            },
        })
    }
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

    fn offer(&self, input: TicketWriteInput, budget: &Budget) -> OfferOf<TicketWrite, Self> {
        let asked = self.asked(input.repository_path.as_str());
        let store = asked
            .map_err(|why| Halt::Refused(TicketActFailure::of_unread(why)))?
            .store;
        let words = input.asked.as_str().trim();
        if words.is_empty() {
            return Err(Halt::Refused(TicketActFailure::Empty));
        }
        let from = lines_of(input.from.as_slice()).map_err(Halt::Refused)?;
        let line = input.line.as_ref();
        if line.is_some() && (!from.is_empty() || input.worktree.is_some()) {
            return Err(Halt::Refused(TicketActFailure::Empty));
        }
        let folder = input.repository_path.as_str();
        let line = line.map(|line| self.settling(folder, line, budget));
        let line = line.transpose()?;
        let seen = Within(store.shared().to_path_buf());
        let writing = Writing {
            store,
            asked: words.to_string(),
            from,
            line,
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
        let begun = match &writing.line {
            None => writing.store.begin_from(&new, &writing.from),
            Some(Settling { mends, uids, known }) => {
                let begun = (writing.store).begin_mending(&writing.asked, mends, uids, *known);
                begun.map(|begun| (begun, Vec::new()))
            }
        };
        match begun {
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
