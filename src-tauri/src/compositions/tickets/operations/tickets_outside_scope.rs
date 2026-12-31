use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};

use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketsUnread};
use crate::compositions::work_changes::operations::{AskedMap, MapRead};

pub(crate) struct TicketsOutsideScope;

#[wire(input)]
pub(crate) struct TicketsOutsideScopeInput {
    /// Any folder of the repository the person opened.
    pub(super) repository_path: Text<LONGEST_PATH>,
    /// The open folder that says what each file belongs to; without one there are folders alone.
    pub(super) map: Option<AskedMap>,
}

#[wire(output)]
pub(crate) enum TicketsOutsideScopeOutput {
    /// The tickets are read in the background, whether or not the page asks again. No line is told before all
    /// are read.
    Reading {
        progress: TicketsReadSoFar,
    },
    Told {
        basis: Basis,
        standing: ScopesStand,
        /// Every part a compared ticket was meant for and each end of a line. The one with the most tickets first.
        parts: Vec<Part>,
        map: MapRead,
        /// Whether what was read is kept for the next time. Where it is not, all of it is read again then.
        is_kept: bool,
    },
    /// The folder is held at another revision by now, so the page asks again. Where it holds no newer one, the
    /// map cannot be read, and the page asks without it.
    MapMoved,
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct TicketsReadSoFar {
    pub(crate) read: Count,
    /// While it equals `read`, Git still tells what each ticket changed. 0 until the tickets are listed.
    pub(crate) of: Count,
}

/// What the figures rest on. `merged` is the sum of `compared`, `withoutScope`, `needsMap` and `notReadable`.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Basis {
    /// How far back a ticket may have been merged.
    pub(crate) days: Count,
    /// The tickets merged in those days.
    pub(crate) merged: Count,
    pub(crate) compared: Count,
    /// Those whose first scope names no place, all of the repository, or a concept without code on the map.
    pub(crate) without_scope: Count,
    /// Those whose first scope names a concept, while no map was asked for.
    pub(crate) needs_map: Count,
    /// Those whose two commits are not both known, or not in Git any more.
    pub(crate) not_readable: Count,
    /// The tickets that wait for their agent or for their merge.
    pub(crate) open_tickets: Count,
    /// When the newest merged ticket landed, however long ago; `null` where none was merged.
    pub(crate) last_merged_at: Option<Moment>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum ScopesStand {
    /// No ticket was merged yet.
    NoneMerged,
    /// None was merged in the last days, and some before.
    NoneLately,
    /// More than a third have no scope to compare with.
    TooManyWithoutScope,
    /// No part has enough tickets to compare.
    Few {
        /// Those merged last, the newest first, at most 20.
        tickets: Vec<MergedTicket>,
    },
    /// No work often leaves its scope.
    NoLine,
    Lines {
        /// At most five, the highest share first.
        lines: Vec<ScopeLine>,
        /// Those that pass the same limits after them, in the same order.
        weaker: Vec<ScopeLine>,
    },
}

/// Of `of` tickets whose first scope names `from`, `changed` also changed `to`, which lies outside it.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ScopeLine {
    pub(crate) from: PartPlace,
    pub(crate) to: PartPlace,
    pub(crate) changed: Count,
    pub(crate) of: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Part {
    pub(crate) place: PartPlace,
    /// The compared tickets that were meant for it. 0 of a part that a line only leads to.
    pub(crate) tickets: Count,
    /// The lines from it or to it, the weaker ones included.
    pub(crate) lines: Count,
}

/// A part of the product. A concept is told as a place of a ticket is, and a folder as one outside its scope.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) enum PartPlace {
    /// The slug the concept has on the map now, which has its title.
    Concept { concept: String },
    /// From the top of the repository, with no `/` at its end; empty for the top itself.
    Folder { folder: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct MergedTicket {
    /// `T-214`.
    pub(crate) number: String,
    pub(crate) title: String,
    pub(crate) landed_at: Moment,
    /// Where its first scope was; none where that cannot be compared with.
    pub(crate) meant_for: Vec<PartPlace>,
    /// What it changed beside tests, documents and translations, what lies outside its scope first and at most
    /// 20; `null` where that cannot be read any more.
    pub(crate) went_to: Option<Vec<WentTo>>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WentTo {
    pub(crate) place: PartPlace,
    /// Never of a ticket without `meantFor`.
    pub(crate) is_outside: bool,
}

impl Operation for TicketsOutsideScope {
    const NAME: &'static str = "tickets_outside_scope";
    const SUMMARY: &'static str = "From which part of the code to which other one the merged tickets of the last 90 days often left the scope they began with.";
}

impl Fetch for TicketsOutsideScope {
    const DEADLINE: Duration = Duration::from_secs(20);
    type Input = TicketsOutsideScopeInput;
    type Output = TicketsOutsideScopeOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsOutsideScopeInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsOutsideScope> for Reads {
    fn fetch(
        &self,
        _: TicketsOutsideScopeInput,
        _: &Budget,
    ) -> Result<TicketsOutsideScopeOutput, Halt<Infallible>> {
        Ok(TicketsOutsideScopeOutput::Unread {
            why: TicketsUnread::Unreadable,
        })
    }
}
