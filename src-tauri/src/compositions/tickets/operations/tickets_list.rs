use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};
use task_changes::TaskId;

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsStamp, TicketsUnread};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct TicketsList;

#[wire(input)]
pub(crate) struct TicketsListInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// The open folder that says which files a concept has; without one a ticket that names concepts has
    /// no `outside`.
    map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum TicketsListOutput {
    Read {
        /// Every open ticket, and those that ended in the last three days. The highest number first.
        rows: Vec<RowRead>,
        keeps: KeepsBeingLeft,
        without_ticket: Vec<BranchWithoutTicket>,
        /// The finished tickets that are in no row. The search finds them.
        older: Count,
        /// Tickets past the newest 1,000 are read in the background, and an open one among them is not in
        /// `rows` yet. `stamp` changes once they are read.
        is_still_reading: bool,
        map: MapRead,
        stamp: TicketsStamp,
    },
    Unread {
        why: TicketsUnread,
    },
}

/// What tickets of the last 30 days left under the same label, and nothing settled.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct KeepsBeingLeft {
    /// At most five, each of three tickets or more; the one with the most tickets first.
    pub(crate) groups: Vec<LeftGroup>,
    /// The numbers of the last 80 tickets that were closed, the first closed first.
    pub(crate) last_closed: Vec<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftGroup {
    /// The label, as the newest of the tickets writes it.
    pub(crate) about: String,
    pub(crate) tickets: Count,
    /// The one left last first, at most 200.
    pub(crate) lines: Vec<LeftLine>,
    /// For each of `lastClosed`, in the same order: whether it left this, settled since or not.
    pub(crate) left_by: Vec<bool>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftLine {
    pub(crate) ticket: String,
    pub(crate) line: String,
    pub(crate) text: String,
}

/// A worktree whose branch has commits that main does not have, and no ticket.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct BranchWithoutTicket {
    pub(crate) branch: String,
    pub(crate) folder: String,
    pub(crate) task: Option<TaskId>,
    pub(crate) last_commit_at: Moment,
}

impl Operation for TicketsList {
    const NAME: &'static str = "tickets_list";
    const SUMMARY: &'static str = "The open tickets of a repository and the last finished ones, where each stands, and what keeps being left.";
}

impl Fetch for TicketsList {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketsListInput;
    type Output = TicketsListOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsListInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsList> for Reads {
    fn fetch(
        &self,
        _: TicketsListInput,
        _: &Budget,
    ) -> Result<TicketsListOutput, Halt<Infallible>> {
        Ok(TicketsListOutput::Unread {
            why: TicketsUnread::NoRepository,
        })
    }
}
