use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject, Text, wire};
use task_changes::PlaceOf;

use super::ticket_open::TicketFile;
use super::tickets_list::BranchWithoutTicket;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct WorkWithoutTicket;

#[wire(input)]
pub(crate) struct WorkWithoutTicketInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum WorkWithoutTicketOutput {
    Read {
        /// The one with the newest commit first, as in `tickets_list`.
        work: Vec<WorkOfBranch>,
        map: MapRead,
    },
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WorkOfBranch {
    pub(crate) of: BranchWithoutTicket,
    /// Its committed files by where they stand, the place with the most files first; `null` where Git did
    /// not tell in time.
    pub(crate) places: Option<Vec<PlaceOfWork>>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlaceOfWork {
    /// The concept that has the files, or else their folder.
    pub(crate) place: PlaceOf,
    /// The one with the most changed lines first.
    pub(crate) files: Vec<TicketFile>,
}

impl Operation for WorkWithoutTicket {
    const NAME: &'static str = "work_without_ticket";
    const SUMMARY: &'static str =
        "The files that each worktree changed whose branch has commits and no ticket.";
}

impl Fetch for WorkWithoutTicket {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = WorkWithoutTicketInput;
    type Output = WorkWithoutTicketOutput;
    type Failure = Infallible;

    fn subject(input: &WorkWithoutTicketInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<WorkWithoutTicket> for Reads {
    fn fetch(
        &self,
        _: WorkWithoutTicketInput,
        _: &Budget,
    ) -> Result<WorkWithoutTicketOutput, Halt<Infallible>> {
        Ok(WorkWithoutTicketOutput::Unread {
            why: TicketsUnread::NoRepository,
        })
    }
}
