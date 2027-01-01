use std::collections::{BTreeSet, HashMap, HashSet};
use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{
    Budget, Count, Fetch, Fetches, Halt, List, Moment, Operation, Subject, Text, wire,
};
use ticket_ties::Work;
use work_tickets::{Ticket, TicketNumber, TicketStore};

use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::keeps_left::{MOST_LINES, is_for_person, left_for_person};
use crate::compositions::tickets::outside_scope::ties_read::NotYet;
use crate::compositions::tickets::over_time::is_drawn;
use crate::compositions::tickets::over_time::rewrites_read::{AskedAbout, KnownRewrites, Missing};
use crate::compositions::tickets::over_time::timeline::{Timeline, ended_at};
use crate::compositions::tickets::reads::{Reads, now_ms};
use crate::compositions::tickets::repository::Stands;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketState, TicketsUnread};
use crate::compositions::tickets::rows::count;

pub(crate) struct TicketsOverTime;

const MOST_TICKETS: usize = 300;
const MOST_DAYS: usize = 91;
/// How long the tickets may take that are not in memory.
const READS_OLDER: Duration = Duration::from_secs(6);

#[wire(input)]
pub(crate) struct TicketsOverTimeInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// Only tickets that ended at this moment or before it; `null` for the newest, open ones and those nobody took included.
    until_at: Option<Moment>,
    /// Where each day of the strip begins on the person's clock, the newest first, at most 91; empty where no strip is asked for.
    day_starts: List<Moment, MOST_DAYS>,
}

#[wire(output)]
pub(crate) enum TicketsOverTimeOutput {
    Told {
        /// At most 300: not taken first, then open, then by end, the newest first.
        tickets: Vec<TicketInTime>,
        /// Every pair of which one end is in `tickets`.
        rewrites: Vec<Rewrite>,
        /// The other ends. One that was not read in time is missing, and `isStillReading` says so.
        others: Vec<TicketTitled>,
        has_older: bool,
        /// Tickets Git is still asked about, of `tickets` and, on an older page, of the 300 next later ones: ask
        /// again soon. 0 where `isGitUnread`, though their `lines` stay `reading`.
        reading: Count,
        /// Git could not be asked about some of them; it is tried again after a while.
        is_git_unread: bool,
        /// On an older page, tickets later than those 300 of which nobody knows yet whose lines they rewrote: a
        /// rewrite by one of them is missing in `rewrites`, and no question about this page has it read.
        later_not_asked: Count,
        /// One for each of `dayStarts`.
        days: Vec<TicketsOfDay>,
        /// What tickets closed in the last 30 days left for a person, still open.
        for_person: LeftForPerson,
        /// Not every ticket is in memory yet: ask again soon.
        is_still_reading: bool,
    },
    Unread {
        why: TicketsUnread,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketInTime {
    /// `T-214`.
    number: String,
    title: String,
    state: TicketState,
    /// The program that took it, as the ticket names it: `claude-code`.
    agent: Option<String>,
    /// `null` of one nobody took.
    began_at: Option<Moment>,
    /// When its agent closed it, else when main took it; `null` while it is open or nobody took it. Of one without
    /// either that is `gone` or `not-known`, the last moment anything was known of it.
    ended_at: Option<Moment>,
    /// Since when its agent waits for the person.
    waiting_since_at: Option<Moment>,
    /// Left lines nobody settled, of which only a person can do so.
    left_for_person: Count,
    /// Left lines nobody settled, all.
    left: Count,
    lines: LinesRead,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LinesRead {
    /// Code lines its own commits added, tests, documents and translations not counted.
    Read {
        added: Count,
    },
    Reading,
    /// It names no two commits yet: nothing was committed, or nobody took it.
    None,
    /// Git has its commits no more.
    Gone,
    /// It came to main in one commit with another ticket, or with a part of its work alone, so nobody can tell
    /// which lines are its: it is in no pair of `rewrites`.
    Untold,
}

/// The later ticket replaced or removed so many of the code lines the earlier one added.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Rewrite {
    later: String,
    earlier: String,
    lines: Count,
    /// At least 10 lines and 1% of what the earlier one added: drawn. Others are told on a press.
    is_drawn: bool,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketTitled {
    /// `T-214`.
    number: String,
    title: String,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TicketsOfDay {
    starts_at: Moment,
    /// Those that ended on it.
    tickets: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeftForPerson {
    /// All of them, those that are not in `lines` too.
    count: Count,
    /// Those of the ticket closed last first, at most 200.
    lines: Vec<PersonLine>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct PersonLine {
    /// `T-214`.
    ticket: String,
    /// Of that ticket.
    title: String,
    /// `L1`.
    line: String,
    text: String,
}

impl Operation for TicketsOverTime {
    const NAME: &'static str = "tickets_over_time";
    const SUMMARY: &'static str = "The tickets of a repository in time, which later one replaced lines of which earlier one, and what they left for a person.";
}

impl Fetch for TicketsOverTime {
    const DEADLINE: Duration = Duration::from_secs(10);
    type Input = TicketsOverTimeInput;
    type Output = TicketsOverTimeOutput;
    type Failure = Infallible;

    fn subject(input: &TicketsOverTimeInput) -> Option<Subject> {
        Some(Subject::of(input.repository_path.as_str()))
    }
}

impl Fetches<TicketsOverTime> for Reads {
    fn fetch(
        &self,
        input: TicketsOverTimeInput,
        budget: &Budget,
    ) -> Result<TicketsOverTimeOutput, Halt<Infallible>> {
        let until = budget.share(READS_OLDER);
        let folder = input.repository_path.as_str();
        let told = self.with_present(folder, budget, |asked, present, talks| {
            let (ties, without_ties) = match self.ties(asked, present.of_files) {
                Ok(ties) => (Some(ties), Missing::IsRead),
                Err(NotYet::Unread(why @ TicketsUnread::NotGranted)) => {
                    return TicketsOverTimeOutput::Unread { why };
                }
                // The tickets stand without their lines meanwhile.
                Err(NotYet::Reading(_)) => (None, Missing::IsRead),
                Err(NotYet::Unread(_)) => (None, Missing::Rests),
            };
            let may_have_left = present.that_may_have_left();
            let held = may_have_left.iter().map(|ticket| (ticket.number, *ticket));
            let held: HashMap<TicketNumber, &Ticket> = held.collect();
            let timeline = Timeline::of(present, &held, ties.as_deref(), talks);
            let (page, has_older) = timeline.page(input.until_at, MOST_TICKETS);
            let later = timeline.later_than(input.until_at);
            let (next_later, far_later) = later.split_at(later.len().min(MOST_TICKETS));
            let asked_about = AskedAbout {
                page: &page,
                later: next_later,
            };
            let known =
                ties.map(|ties| self.rewrites(asked, &ties, present.of_files, &asked_about));
            let missing = known.as_ref().map_or(without_ties, |known| known.missing);

            let mut older = Older {
                held: &held,
                store: &asked.store,
                until,
                lacks_some: false,
            };
            let tell = |ticket: &Ticket| {
                in_time(
                    ticket,
                    &present.stands(ticket, talks),
                    lines_of(ticket, known.as_ref()),
                )
            };
            let tickets = page.iter();
            let tickets = tickets.filter_map(|number| older.told(*number, tell));
            let tickets: Vec<TicketInTime> = tickets.collect();
            let page: HashSet<TicketNumber> = page.into_iter().collect();
            let pairs = known.as_ref().map_or(&[][..], |known| &known.rewrites);
            let is_of_page =
                |pair: &&ticket_ties::Rewrite| page.contains(&pair.of) || page.contains(&pair.by);
            let pairs = pairs.iter().filter(is_of_page);
            let ends = pairs.clone().flat_map(|pair| [pair.of, pair.by]);
            let others: BTreeSet<TicketNumber> = ends.filter(|end| !page.contains(end)).collect();
            let others = others.iter().rev().filter_map(|number| {
                older.told(*number, |ticket| TicketTitled {
                    number: ticket.number.to_string(),
                    title: ticket.title.clone(),
                })
            });
            let others = others.collect();
            let is_reading = |ticket: &&TicketInTime| ticket.lines == LinesRead::Reading;
            let unread_of = |later: &[TicketNumber]| {
                let known = known.as_ref();
                known.map_or(0, |known| {
                    later.iter().filter(|one| known.lacks(**one)).count()
                })
            };
            let unread = tickets.iter().filter(is_reading).count() + unread_of(next_later);
            let reading = match missing {
                Missing::IsRead => unread,
                Missing::Rests => 0,
            };
            let days = timeline.days(input.day_starts.into_vec()).into_iter();
            TicketsOverTimeOutput::Told {
                reading: count(reading),
                is_git_unread: missing == Missing::Rests && unread > 0,
                later_not_asked: count(unread_of(far_later)),
                rewrites: pairs.map(|pair| rewrite(known.as_ref(), pair)).collect(),
                tickets,
                others,
                has_older,
                days: days
                    .map(|(starts_at, tickets)| TicketsOfDay {
                        starts_at,
                        tickets: count(tickets),
                    })
                    .collect(),
                for_person: for_person(&may_have_left),
                is_still_reading: present.is_still_reading
                    || timeline.lacks_some
                    || older.lacks_some,
            }
        })?;
        Ok(told.unwrap_or_else(|why| TicketsOverTimeOutput::Unread { why }))
    }
}

/// The tickets that are told, those in memory and the others from their files.
struct Older<'a> {
    held: &'a HashMap<TicketNumber, &'a Ticket>,
    store: &'a TicketStore,
    until: Budget,
    lacks_some: bool,
}

impl Older<'_> {
    /// `None` of one that is gone or not read in time.
    fn told<T>(&mut self, number: TicketNumber, tell: impl FnOnce(&Ticket) -> T) -> Option<T> {
        if let Some(ticket) = self.held.get(&number) {
            return Some(tell(ticket));
        }
        if self.until.left().is_err() {
            self.lacks_some = true;
            return None;
        }
        let read = Read::of(self.store, number)?;
        read.ticket().map(|ticket| tell(ticket))
    }
}

fn in_time(ticket: &Ticket, stands: &Stands, lines: LinesRead) -> TicketInTime {
    let for_person = ticket.open_lines().filter(|left| is_for_person(left));
    TicketInTime {
        number: ticket.number.to_string(),
        title: ticket.title.clone(),
        state: stands.state,
        agent: ticket.agent.clone(),
        began_at: ticket.began,
        ended_at: ended_at(ticket, stands),
        waiting_since_at: stands.at_work.waiting_since,
        left_for_person: count(for_person.count()),
        left: count(ticket.open_lines().count()),
        lines,
    }
}

fn lines_of(ticket: &Ticket, known: Option<&KnownRewrites>) -> LinesRead {
    let work = known.and_then(|known| known.work.get(&ticket.number));
    match work {
        Some(Work::Added(added)) => LinesRead::Read {
            added: Count::of(u64::from(*added)),
        },
        Some(Work::NotInGit) => LinesRead::Gone,
        Some(Work::NoCommits) => LinesRead::None,
        Some(Work::Untold) => LinesRead::Untold,
        None if ticket.base.is_none() || ticket.commit.is_none() => LinesRead::None,
        Some(Work::NotReadYet) | None => LinesRead::Reading,
    }
}

fn rewrite(known: Option<&KnownRewrites>, pair: &ticket_ties::Rewrite) -> Rewrite {
    let added = match known.and_then(|known| known.work.get(&pair.of)) {
        Some(Work::Added(added)) => Some(*added),
        _ => None,
    };
    Rewrite {
        later: pair.by.to_string(),
        earlier: pair.of.to_string(),
        lines: Count::of(u64::from(pair.lines)),
        is_drawn: is_drawn(pair.lines, added),
    }
}

fn for_person(tickets: &[&Ticket]) -> LeftForPerson {
    let left = left_for_person(tickets, now_ms());
    let lines = left
        .iter()
        .take(MOST_LINES)
        .map(|(ticket, left)| PersonLine {
            ticket: ticket.number.to_string(),
            title: ticket.title.clone(),
            line: left.line.to_string(),
            text: left.text.clone(),
        });
    LeftForPerson {
        count: count(left.len()),
        lines: lines.collect(),
    }
}

#[cfg(test)]
#[path = "tickets_over_time_tests.rs"]
mod tests;
