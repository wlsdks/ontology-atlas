use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};
use task_changes::PlaceOf;

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{
    LONGEST_NUMBER, LONGEST_PATH, TicketPlace, TicketRow, TicketsUnread,
};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct TicketOpen;

#[wire(input)]
pub(crate) struct TicketOpenInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// `T-214`.
    number: Text<LONGEST_NUMBER>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum TicketOpenOutput {
    Open {
        ticket: Box<OpenedTicket>,
    },
    /// A newer Atlas wrote it.
    Newer {
        /// Its file on this computer.
        path: String,
    },
    Damaged {
        path: String,
        /// The file as it stands, up to 64 KiB.
        text: String,
        /// The file is longer than `text`.
        is_cut: bool,
    },
    /// There is no such ticket, or not any more.
    Gone,
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct OpenedTicket {
    pub(crate) row: TicketRow,
    pub(crate) written_by: WrittenBy,
    pub(crate) asked: String,
    pub(crate) asked_is: AskedIs,
    /// The worktree it is done in; `null` until it is taken.
    pub(crate) folder: Option<String>,
    /// As it was set at the start; `row.places` has what was added too.
    pub(crate) may_change: Vec<TicketPlace>,
    pub(crate) widened: Vec<Widened>,
    pub(crate) must_not: Vec<MustNot>,
    pub(crate) done_when: Vec<DoneWhen>,
    pub(crate) found: Vec<FoundLine>,
    pub(crate) did: Vec<String>,
    pub(crate) decided: Vec<String>,
    /// First what was left out, then what was not checked.
    pub(crate) left: Vec<LeftInTicket>,
    pub(crate) commits: TicketCommits,
    pub(crate) changes: TicketChanges,
    pub(crate) map: MapRead,
    /// The whole file, to copy or to save elsewhere.
    pub(crate) markdown: String,
    /// The ticket's file on this computer.
    pub(crate) path: String,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WrittenBy {
    Agent,
    Person,
    /// A task that was started in Atlas.
    Start,
}

/// Whose words `asked` holds.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AskedIs {
    TheirWords,
    /// The agent's summary.
    MySummary,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Widened {
    pub(crate) widened_at: Moment,
    pub(crate) places: Vec<TicketPlace>,
    pub(crate) why: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum MustNot {
    /// Git can check it.
    Place {
        place: TicketPlace,
        /// The changed files that lie in it; `null` where it is a concept and the map was not read, or
        /// the changes were not.
        changed: Option<Count>,
    },
    /// Only a reader can check it.
    Words { words: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DoneWhen {
    pub(crate) text: String,
    /// The agent's word. While `checkedAt` is `null` nothing was said of it yet.
    pub(crate) met: Met,
    /// How that was seen, in the agent's words.
    pub(crate) how: Option<String>,
    pub(crate) checked_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Met {
    Met,
    NotMet,
    NotChecked,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FoundLine {
    /// `null` of a line written by hand without its time.
    pub(crate) found_at: Option<Moment>,
    pub(crate) text: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftInTicket {
    /// `L1`: names the line to `ticket_settle` and `ticket_write`.
    pub(crate) line: String,
    pub(crate) heading: LeftHeading,
    pub(crate) about: String,
    pub(crate) text: String,
    pub(crate) settled_by: Option<WhoSettles>,
    /// `null` while it is open.
    pub(crate) settled: Option<Settled>,
    /// The other tickets of the last 30 days that left the same label open.
    pub(crate) also_left_by: Count,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LeftHeading {
    LeftOut,
    NotChecked,
}

/// Who can settle it, by the agent's word.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhoSettles {
    Agent,
    Person,
    AnotherComputer,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Settled {
    ByTicket { settled_at: Moment, ticket: String },
    NotNeeded { settled_at: Moment },
}

/// Full hashes, `null` while nothing was seen.
#[wire(output)]
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct TicketCommits {
    /// What its changes are counted from.
    pub(crate) base: Option<String>,
    /// The newest commit seen in the work, also once its branch is gone.
    pub(crate) newest: Option<String>,
    /// When that was made; `null` also where Git has cleared the commit away.
    pub(crate) newest_at: Option<Moment>,
    /// The commit of main that has it.
    pub(crate) landed: Option<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum TicketChanges {
    Read {
        total: Count,
        outside: Count,
        /// First each place of the ticket in its own order, also one without a file, and then what lies
        /// outside. A file stands in one of them.
        places: Vec<PlaceChanged>,
    },
    /// Nobody took it yet.
    NotTaken,
    NotRead {
        why: ChangesNotRead,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ChangesNotRead {
    /// It names concepts, and the map that knows their files was not read.
    NeedsMap,
    /// Its worktree and its commits are not there any more.
    Gone,
    /// Git gave no answer in time.
    Unreadable,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PlaceChanged {
    pub(crate) of: ChangedIn,
    /// The one with the most changed lines first.
    pub(crate) files: Vec<TicketFile>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ChangedIn {
    /// One of `row.places`.
    Scope { place: TicketPlace },
    /// The concept that has the files, or else their folder.
    Outside { place: PlaceOf },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketFile {
    /// From the top of the repository.
    pub(crate) path: String,
    /// `null` where they are not counted, as of a picture.
    pub(crate) lines: Option<LinesChanged>,
    /// Whether a commit of the work changes it. One that is `false` waits for its first commit.
    pub(crate) is_committed: bool,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LinesChanged {
    pub(crate) added: Count,
    pub(crate) removed: Count,
}

impl Operation for TicketOpen {
    const NAME: &'static str = "ticket_open";
    const SUMMARY: &'static str = "One ticket whole: what was set at its start beside the files that changed, and what was left.";
}

impl Fetch for TicketOpen {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketOpenInput;
    type Output = TicketOpenOutput;
    type Failure = Infallible;

    fn subject(input: &TicketOpenInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketOpen> for Reads {
    fn fetch(&self, _: TicketOpenInput, _: &Budget) -> Result<TicketOpenOutput, Halt<Infallible>> {
        Ok(TicketOpenOutput::Unread {
            why: TicketsUnread::NoRepository,
        })
    }
}
