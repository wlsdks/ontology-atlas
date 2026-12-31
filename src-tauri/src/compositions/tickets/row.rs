//! One ticket as the list shows it, and the words the list, the search and the opened ticket share.

use atlas_contract::{Count, Moment, Text, wire};
use task_changes::TaskId;

pub(super) const LONGEST_PATH: usize = 4096;
/// `T-` or `L` and a number of 32 bits.
pub(super) const LONGEST_NUMBER: usize = 12;

/// Changes whenever something the list shows may have changed. The page only compares it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketsStamp(pub(super) String);

/// Worked out from Git and from what runs, and never written.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TicketState {
    /// Nobody works on it yet.
    NotTaken,
    /// An agent took it, and no commit was seen.
    NotBegun,
    Working,
    WaitsForYou,
    /// Ended, or nobody is seen at it, and not in main.
    AtRest,
    Merged,
    /// Its branch is not there any more, or another ticket follows it, and its work was not seen in main.
    /// It does not say that nothing was merged.
    Gone,
    /// Git did not answer.
    NotKnown,
}

/// What is seen of an agent where the ticket's work is done.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum AgentNow {
    Works,
    WaitsForYou,
    /// Every agent there came to rest, or none is there.
    NobodySeen,
    /// This computer does not tell, or the person has the list of sessions switched off.
    NotKnown,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Report {
    NotGiven,
    Closed {
        /// When the agent last wrote its results.
        closed_at: Moment,
        /// The lines that were left and that nothing settled since.
        left: Count,
    },
}

/// A place a ticket names itself.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) enum TicketPlace {
    /// The slug of a concept of the map.
    Concept { concept: String },
    /// A concept that is not on the map any more, by the slug it was named with: another one has that now.
    LostConcept { concept: String },
    /// From the top of the repository. A folder may end in `/`, and `./` is all of it.
    Path { path: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketRow {
    /// `T-214`.
    pub(super) number: String,
    pub(super) title: String,
    pub(in crate::compositions::tickets) state: TicketState,
    pub(super) agent_now: AgentNow,
    pub(super) report: Report,
    /// The program that took it, as the ticket names it: `claude-code`.
    pub(super) agent: Option<String>,
    /// The task Atlas started whose folder the work stands in; `null` for work Atlas did not start. What
    /// it asks the person is in `task_asks`.
    pub(super) task: Option<TaskId>,
    /// `null` until it is taken, and of a worktree with no branch checked out.
    pub(super) branch: Option<String>,
    pub(in crate::compositions::tickets) written_at: Moment,
    /// When its work began; `null` until it is taken or started.
    pub(super) began_at: Option<Moment>,
    /// When its agent last did something for it: wrote in it, committed, or was at work. What a person does
    /// with the ticket does not move it.
    pub(super) last_word_at: Moment,
    /// Since when its agent waits for the person; `null` also where only the waiting itself is known.
    pub(super) waiting_since_at: Option<Moment>,
    /// When main took its work.
    pub(super) landed_at: Option<Moment>,
    /// All it may change by now, what was added later included.
    pub(super) places: Vec<TicketPlace>,
    /// The committed files outside `places`, and of an opened ticket those that wait for a commit too.
    /// `null` where that is not known: not read yet, no place is named, or a concept the map does not have.
    pub(super) outside: Option<Count>,
    /// The other open tickets that may change the same place, or did change the same file.
    pub(super) shares_with: Vec<String>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RowRead {
    Ticket {
        row: Box<TicketRow>,
    },
    /// A newer Atlas wrote it.
    Newer {
        number: String,
    },
    Damaged {
        number: String,
    },
}

/// Why no ticket is told of. The files are as they were.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TicketsUnread {
    /// The person has not opened this folder.
    NotGranted,
    /// The folder is in no Git repository, so it has no tickets.
    NoRepository,
    Unreadable,
}

/// A line that was left in a ticket, named by the page.
#[wire(input)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AskedLine {
    /// `T-214`.
    pub(super) ticket: Text<LONGEST_NUMBER>,
    /// `L1`.
    pub(super) line: Text<LONGEST_NUMBER>,
}

/// A line that stands as it did.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct NotSettledLine {
    pub(super) ticket: String,
    pub(super) line: String,
    pub(super) why: WhyNotSettled,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhyNotSettled {
    /// The ticket or the line is not there.
    Gone,
    AlreadySettled,
    Newer,
    Damaged,
    /// The disk did not take it, or another program was writing.
    NotSaved,
}
