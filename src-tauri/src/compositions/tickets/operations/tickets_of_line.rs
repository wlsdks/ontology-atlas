use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};

use super::tickets_outside_scope::TicketsReadSoFar;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsUnread};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct TicketsOfLine;

#[wire(input)]
pub(crate) struct TicketsOfLineInput {
    /// Any folder of the repository the person opened.
    pub(super) repository_path: Text<LONGEST_PATH>,
    /// As for the lines.
    pub(super) map: Option<AskedMap>,
    pub(super) from: AskedPlace,
    pub(super) to: AskedPlace,
    /// How many rows the page has already.
    pub(super) skip: u32,
}

/// A place of a line, as it was told.
#[wire(input)]
pub(crate) enum AskedPlace {
    Concept { concept: Text<LONGEST_PATH> },
    Folder { folder: Text<LONGEST_PATH> },
}

#[wire(output)]
pub(crate) enum TicketsOfLineOutput {
    /// As for the lines.
    Reading {
        progress: TicketsReadSoFar,
    },
    /// Told of any two places, also where the line is under the limits by now.
    Read {
        /// The tickets for `from` that changed `to`, which lies outside their first scope.
        changed: Count,
        /// The tickets for `from`.
        of: Count,
        /// Of `changed`, those whose scope was widened into `to` later.
        widened: Count,
        /// Why, the ticket merged last first, at most 50.
        reasons: Vec<WidenedFor>,
        /// The tickets of `changed`, the one merged last first, at most 50. None of them says `outside` or
        /// `sharesWith`.
        rows: Vec<RowRead>,
        has_more: bool,
        map: MapRead,
    },
    /// As for the lines.
    MapMoved,
    Unread {
        why: TicketsUnread,
    },
}

/// What an agent wrote as it widened the scope of its ticket.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WidenedFor {
    /// `T-214`.
    pub(crate) ticket: String,
    pub(crate) widened_at: Moment,
    pub(crate) why: String,
}

impl Operation for TicketsOfLine {
    const NAME: &'static str = "tickets_of_line";
    const SUMMARY: &'static str = "The merged tickets that were meant for one part of the code and changed another one too, and why their agents widened their scope.";
}

impl Fetch for TicketsOfLine {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketsOfLineInput;
    type Output = TicketsOfLineOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsOfLineInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsOfLine> for Reads {
    fn fetch(
        &self,
        _: TicketsOfLineInput,
        _: &Budget,
    ) -> Result<TicketsOfLineOutput, Halt<Infallible>> {
        Ok(TicketsOfLineOutput::Unread {
            why: TicketsUnread::Unreadable,
        })
    }
}
