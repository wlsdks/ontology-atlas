use std::cmp::Reverse;
use std::collections::HashSet;
use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Subject, Text, wire};
use task_changes::TaskId;
use work_tickets::{GitSays, Scope, Ticket, TicketNumber};

use crate::compositions::tickets::agents::TalkNow;
use crate::compositions::tickets::belongs::{asks_the_map, count_outside};
use crate::compositions::tickets::git_reads::Changed;
use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::keeps_left::keeps_being_left;
use crate::compositions::tickets::reads::{Asked, Reads, Tops, now_ms};
use crate::compositions::tickets::repository::{Present, Stands};
use crate::compositions::tickets::row::{LONGEST_PATH, RowRead, TicketsStamp, TicketsUnread};
use crate::compositions::tickets::rows::{Open, count, is_listed, row_of, sharing, told};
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
        /// `not-asked` also where no ticket names a concept.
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
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftGroup {
    /// The label, as the newest of the tickets writes it.
    pub(crate) about: String,
    pub(crate) tickets: Count,
    /// The one left last first, at most 200.
    pub(crate) lines: Vec<LeftLine>,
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
        input: TicketsListInput,
        budget: &Budget,
    ) -> Result<TicketsListOutput, Halt<Infallible>> {
        let told = self.with_present(input.repository_path.as_str(), budget, listed)?;
        Ok(match told {
            Ok(listed) => listed.told(self, input.map.as_ref()),
            Err(why) => TicketsListOutput::Unread { why },
        })
    }
}

struct Listed {
    tops: Tops,
    rows: Vec<(TicketNumber, Read, Option<OfRow>)>,
    keeps: KeepsBeingLeft,
    without_ticket: Vec<BranchWithoutTicket>,
    older: usize,
    is_still_reading: bool,
    stamp: TicketsStamp,
}

struct OfRow {
    stands: Stands,
    says: GitSays,
    changed: Option<Arc<Vec<Changed>>>,
}

fn listed(asked: &Asked, present: &Present, talks: &[TalkNow]) -> Listed {
    let now_ms = now_ms();
    let mut rows = Vec::new();
    for (number, read) in &present.read {
        let of_row = read.ticket().map(|ticket| OfRow {
            stands: present.stands(ticket, talks),
            says: present.git_says(ticket),
            changed: asked.repository.committed_of(ticket),
        });
        let is_in = read.ticket().zip(of_row.as_ref());
        if is_in.is_none_or(|(ticket, of)| is_listed(ticket, &of.stands, now_ms)) {
            rows.push((*number, read.clone(), of_row));
        }
    }
    Listed {
        tops: present.tops(&asked.store),
        keeps: keeps_being_left(&present.that_may_have_left(), now_ms),
        without_ticket: without_ticket(present),
        older: present.numbers.len().saturating_sub(rows.len()),
        rows,
        is_still_reading: present.is_still_reading,
        stamp: present.stamp.clone(),
    }
}

/// The branches of worktrees that no ticket names, the one with the newest commit first.
pub(super) fn without_ticket(present: &Present) -> Vec<BranchWithoutTicket> {
    let Some(git) = &present.git else {
        return Vec::new();
    };
    let tickets = present.tickets();
    let named: HashSet<&str> = tickets
        .iter()
        .filter_map(|ticket| ticket.branch.as_deref())
        .collect();
    let without = git.not_in_main.iter().filter_map(|(branch, _, at)| {
        let mut worktrees = git.now.worktrees().iter();
        let place = worktrees.find(|place| place.branch.as_ref() == Some(branch))?;
        (!named.contains(branch.as_str())).then(|| BranchWithoutTicket {
            branch: branch.clone(),
            folder: place.folder.to_string_lossy().into_owned(),
            task: present.agents.task_in(&place.folder).cloned(),
            last_commit_at: *at,
        })
    });
    let mut without: Vec<BranchWithoutTicket> = without.collect();
    without.sort_by_key(|one| Reverse(one.last_commit_at));
    without
}

/// Its places, and what its commits changed where that was read.
type OfTicket = (Vec<Scope>, Option<Arc<Vec<Changed>>>);

impl Listed {
    fn told(mut self, reads: &Reads, map: Option<&AskedMap>) -> TicketsListOutput {
        let tickets = self.rows.iter().filter_map(|(_, read, _)| read.ticket());
        let names = reads.names_for(map, tickets);
        for (_, read, _) in &mut self.rows {
            if let Some(ticket) = read.ticket_mut() {
                names.follow(ticket);
            }
        }
        let changed: Vec<OfTicket> = self
            .rows
            .iter()
            .map(|(_, read, of)| {
                let scopes = read.ticket().map_or_default(|ticket| ticket.scope());
                (scopes, of.as_ref().and_then(|of| of.changed.clone()))
            })
            .collect();
        // The map alone knows the files of a concept.
        let asks = changed.iter().flat_map(|(scopes, files)| {
            let files = files.iter().flat_map(|files| files.iter());
            files.filter(|file| asks_the_map(scopes, file))
        });
        let asks: Vec<&[String]> = asks.map(|file| file.names.as_slice()).collect();
        let mut scopes = changed.iter().flat_map(|(scopes, _)| scopes);
        let names_one = scopes
            .clone()
            .any(|scope| matches!(scope, Scope::Concept(_)));
        let map = map.filter(|_| names_one);
        let on_the_map = reads.on_the_map(map, &self.tops, &asks, &mut scopes);
        let open = self.rows.iter().filter_map(|(_, read, of)| {
            let (ticket, of) = read.ticket().zip(of.as_ref())?;
            let is_open = ticket.is_taken() && of.stands.state.is_open();
            is_open.then(|| (Arc::clone(ticket), of.says))
        });
        let mut shares = sharing(&open.collect::<Vec<Open>>(), &on_the_map);
        let mut belongs = on_the_map.files.iter();
        let mut rows = Vec::new();
        for ((number, read, of), (scopes, files)) in self.rows.into_iter().zip(&changed) {
            let outside = files.as_ref().and_then(|files| {
                let files = files.iter().map(|file| {
                    let is_asked = asks_the_map(scopes, file);
                    (file, is_asked.then(|| belongs.next()).flatten())
                });
                count_outside(scopes, &on_the_map.missing, files)
            });
            let row = |ticket: &Ticket| {
                let stands = of.map_or_else(Stands::not_known, |of| of.stands);
                let shares = shares.remove(&number).unwrap_or_default();
                row_of(ticket, stands, outside, shares)
            };
            rows.push(told(number, &read, row));
        }
        TicketsListOutput::Read {
            rows,
            keeps: self.keeps,
            without_ticket: self.without_ticket,
            older: count(self.older),
            is_still_reading: self.is_still_reading,
            map: on_the_map.read,
            stamp: self.stamp,
        }
    }
}

#[cfg(test)]
#[path = "tickets_list_tests.rs"]
mod tests;
