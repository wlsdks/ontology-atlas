use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::convert::Infallible;
use std::sync::Arc;
use std::time::{Duration, Instant};

use atlas_contract::{
    Budget, Count, Fetch, Fetches, Halt, Late, Moment, Operation, Subject, Text, wire,
};
use ticket_ties::{Progress, Ties};
use work_tickets::{Ticket, TicketNumber, TicketStore};

use crate::compositions::tickets::held::Read;
use crate::compositions::tickets::outside_scope::compared::{Compared, Lately};
use crate::compositions::tickets::outside_scope::files_now::FilesNow;
use crate::compositions::tickets::outside_scope::often::{
    DAYS, FEWEST_TICKETS, LINES_NAMED, Line, MOST_WEAKER, PartId, Standing, TICKETS_SHOWN,
    is_lately, standing,
};
use crate::compositions::tickets::outside_scope::settled::{self, Barred, Unmerged, Work};
use crate::compositions::tickets::outside_scope::ties_read::NotYet;
use crate::compositions::tickets::reads::{Asked, GIT_READS, Reads, Tops, now_ms};
use crate::compositions::tickets::repository::Present;
use crate::compositions::tickets::row::{LONGEST_PATH, TicketRow, TicketState, TicketsUnread};
use crate::compositions::tickets::rows::{count, row_of};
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
    /// are read, nor whether what is read can be kept: that is known once it was written.
    Reading {
        progress: TicketsReadSoFar,
    },
    Told {
        basis: Basis,
        standing: ScopesStand,
        /// The lines a ticket settled that fewer than a third of the 8 or more tickets begun since went again,
        /// for 90 days. No other list has them.
        calmer: Vec<ScopeLine>,
        /// Every part a compared ticket was meant for and each end of a line. The one with the most tickets first.
        /// Tests, documents and translations are none.
        parts: Vec<Part>,
        map: MapRead,
        /// The tickets a part needs before a line can begin at it.
        fewest_tickets: Count,
        /// Whether what was read is kept for the next time. Where it is not, all of it is read again then.
        is_kept: bool,
        /// Whether Git tells what each concept had when a ticket for it began. Where it does not, a ticket that
        /// changed nothing of a concept is not counted as going beyond it.
        is_map_history_known: bool,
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
        /// At most a hundred.
        weaker: Vec<ScopeLine>,
        /// How many pass them after those, and are not told.
        beyond: Count,
    },
}

/// Of `of` tickets whose first scope names `from`, `changed` also changed `to`, which lies outside it. A folder
/// is told as deep as the limits still hold, for the files below it that belong to no concept: no other line
/// from the same part leads to one above or below it, unless a ticket settles one of the two.
///
/// A line stays while a ticket of the last 90 days is to settle it, and for 90 days after main took that one,
/// also where the limits do not hold any more.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ScopeLine {
    pub(crate) from: PartPlace,
    pub(crate) to: PartPlace,
    pub(crate) changed: Count,
    pub(crate) of: Count,
    pub(crate) work: LineWork,
}

/// What a person had done about a line.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum LineWork {
    /// No ticket is to settle it, or the one that was is deleted or its branch gone.
    None,
    /// None is, and none can be written now.
    Barred { why: WhyNoTicket },
    /// The newest ticket that is to settle it, which main does not have yet.
    OnIt { row: Box<TicketRow> },
    /// Main has it. Of the `of` tickets for `from` begun after that, `changed` changed `to` as well.
    Since {
        /// `T-214`.
        ticket: String,
        changed: Count,
        of: Count,
        /// Of so many more nobody can tell, as files or concepts moved since. Neither figure has them.
        untold: Count,
        /// Why another ticket cannot be written; `null` where it can, as it is as often as before.
        barred: Option<WhyNoTicket>,
    },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WhyNoTicket {
    /// Fewer than 8 tickets for `from` began since the last one was merged, and are merged themselves.
    TooFewSince,
    /// It is seldom by now.
    Calmer,
    /// A ticket cannot hold the name of one of the two places.
    NotNameable,
    /// No map could be read, and an unmerged ticket that names a concept may be on this line.
    NeedsMap,
}

impl From<Barred> for WhyNoTicket {
    fn from(why: Barred) -> Self {
        match why {
            Barred::TooFewSince => Self::TooFewSince,
            Barred::Calmer => Self::Calmer,
            Barred::NotNameable => Self::NotNameable,
            Barred::NeedsMap => Self::NeedsMap,
        }
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Part {
    pub(crate) place: PartPlace,
    /// The compared tickets that were meant for it. 0 of a part that a line only leads to.
    pub(crate) tickets: Count,
    /// The told lines from it or to it, the weaker ones included.
    pub(crate) lines: Count,
    /// Whether what is told of it is all there is to say. Not where a line of it was left out for their number,
    /// nor where of too few of its tickets anybody can tell what lay outside its scope.
    pub(crate) is_judged: bool,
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
    /// Where its first scope was, in the order the ticket names it; none where that cannot be compared with, or
    /// names only tests, documents or translations.
    pub(crate) meant_for: Vec<PartPlace>,
    /// What it changed beside tests, documents and translations: what lies outside its scope first, then the
    /// most files, and at most 20; `null` where that cannot be read any more.
    pub(crate) went_to: Option<Vec<WentTo>>,
    /// All the places outside its scope, those beyond the 20 too.
    pub(crate) places_outside: Count,
    /// The files that `wentTo` leaves out, as nobody can tell whether they lay outside its scope then: they are
    /// there no more and no concept has them, or the ticket changed nothing of the concept it was meant for.
    pub(crate) files_untold: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct WentTo {
    pub(crate) place: PartPlace,
    /// `false` of a ticket whose scope cannot be compared with.
    pub(crate) is_outside: bool,
    /// The files it changed there; of a place outside, those that lie outside.
    pub(crate) files: Count,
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

impl TicketsReadSoFar {
    pub(crate) fn of(progress: Progress) -> Self {
        Self {
            read: count(progress.read),
            of: count(progress.of),
        }
    }
}

/// What both questions about the scopes rest on.
pub(super) struct Ground {
    pub(super) store: TicketStore,
    pub(super) tops: Tops,
    pub(super) ties: Arc<Ties>,
    pub(super) files_now: FilesNow,
    /// By when Git is to have told the rest.
    pub(super) git_ends: Instant,
    pub(super) open_tickets: usize,
    /// The tickets that settle a line and that main does not have.
    settling: HashMap<TicketNumber, TicketRow>,
    /// Those that settle a line and that main had, and took back.
    taken_back: HashSet<TicketNumber>,
    /// The newest ticket all of this was told of.
    pub(super) newest: Option<TicketNumber>,
}

impl Reads {
    /// Git is looked at as for every list, so a merge nobody saw yet is written in the background: it counts
    /// once the stamp has moved, for which the page asks again.
    pub(super) fn ground(
        &self,
        folder: &str,
        budget: &Budget,
    ) -> Result<Result<Ground, NotYet>, Late> {
        let git_ends = Instant::now() + budget.share(GIT_READS).left()?;
        let told = self.with_present(folder, budget, |asked, present, talks| {
            let ties = self.ties(asked, present.of_files)?;
            let files_now = FilesNow::of(asked.store.top());
            let tickets = present.tickets();
            let is_open = |ticket: &&&Ticket| present.stands(ticket, talks).state.is_open();
            let settles = |ticket: &&&Ticket| ticket.mends.is_some() && ticket.landed.is_none();
            let settling = tickets.iter().filter(settles).map(|ticket| {
                let stands = present.stands(ticket, talks);
                (ticket.number, row_of(ticket, stands, None, Vec::new()))
            });
            Ok(Ground {
                git_ends,
                store: asked.store.clone(),
                tops: present.tops(&asked.store),
                open_tickets: tickets.iter().filter(is_open).count(),
                settling: settling.collect(),
                taken_back: taken_back(asked, present, &ties),
                // Each of the two may have been read before the other.
                newest: (present.numbers.first().copied())
                    .min(ties.tickets.last().map(|tie| tie.number)),
                ties,
                files_now: files_now.ok_or(NotYet::Unread(TicketsUnread::Unreadable))?,
            })
        })?;
        Ok(told.unwrap_or_else(|why| Err(NotYet::Unread(why))))
    }
}

/// A landing may be dated by when it was seen, and taken back before: so many seconds.
const SEEN_LATE_BY: i64 = 30 * 24 * 60 * 60;

/// Git is asked only where a line was settled in the last days, and once for each place main stands at.
fn taken_back(asked: &Asked, present: &Present, ties: &Ties) -> HashSet<TicketNumber> {
    let now_ms = now_ms();
    let landed = ties.tickets.iter().filter(|tie| tie.mends.is_some());
    let landed = landed.filter_map(|tie| {
        let landed = tie.landed.as_ref()?;
        let at = landed.at.filter(|at| is_lately(*at, now_ms))?;
        Some((tie.number, &landed.commit, at))
    });
    let (Some(first), Some(git)) = (landed.clone().map(|(_, _, at)| at).min(), &present.git) else {
        return HashSet::new();
    };
    let (top, main) = (asked.store.top(), git.now.main_tips());
    let since = first.epoch_ms() / 1000 - SEEN_LATE_BY;
    let commits = landed.clone().map(|(_, commit, _)| commit.clone());
    let went = (asked.repository).taken_back(top, main, since, commits.collect());
    let taken_back = landed.filter(|(_, commit, _)| went.contains(*commit));
    taken_back.map(|(number, _, _)| number).collect()
}

impl Ground {
    /// The lines there are, each with what became of it.
    pub(super) fn lines(&self, standing: &Standing, compared: &Compared<'_>) -> settled::Told {
        let now_ms = now_ms();
        let stands = |number| {
            let row = self.settling.get(&number)?;
            Some(match row.state {
                TicketState::Gone => Unmerged::Gone,
                _ => Unmerged::Stands {
                    is_new: is_lately(row.written_at, now_ms),
                },
            })
        };
        let is_taken_back = |number| self.taken_back.contains(&number);
        settled::told(standing, compared, stands, is_taken_back, now_ms)
    }
}

impl Fetches<TicketsOutsideScope> for Reads {
    fn fetch(
        &self,
        input: TicketsOutsideScopeInput,
        budget: &Budget,
    ) -> Result<TicketsOutsideScopeOutput, Halt<Infallible>> {
        let ground = match self.ground(input.repository_path.as_str(), budget)? {
            Ok(ground) => ground,
            Err(NotYet::Reading(progress)) => {
                return Ok(TicketsOutsideScopeOutput::Reading {
                    progress: TicketsReadSoFar::of(progress),
                });
            }
            Err(NotYet::Unread(why)) => return Ok(TicketsOutsideScopeOutput::Unread { why }),
        };
        let (map, ties) = (input.map.as_ref(), &ground.ties);
        let Ok(compared) = Compared::of(
            ties,
            self,
            map,
            &ground.tops,
            &ground.files_now,
            ground.git_ends,
            now_ms(),
        ) else {
            return Ok(TicketsOutsideScopeOutput::MapMoved);
        };
        budget.left()?;
        Ok(told(&ground, &compared))
    }
}

fn told(ground: &Ground, compared: &Compared<'_>) -> TicketsOutsideScopeOutput {
    let counted = compared.counted();
    let standing = standing(compared.merged(), &counted, compared);
    let mut told = ground.lines(&standing, compared);
    let cut = leave_out_the_weakest(&mut told.lines);
    let settled::Told { lines, calmer, .. } = &told;
    let beyond = cut.len();
    let cut: HashSet<PartId> = (cut.iter())
        .flat_map(|(line, _)| [line.from, line.to])
        .collect();
    let judged = compared
        .lately
        .iter()
        .filter(|it| it.is_compared() && !it.has_untold);
    let mut judged_of: HashMap<PartId, usize> = HashMap::new();
    for place in judged.flat_map(|ticket| &ticket.parts.meant_for) {
        *judged_of.entry(*place).or_default() += 1;
    }
    let is_judged = |place: &PartId| {
        let judged = judged_of.get(place).copied().unwrap_or_default();
        judged >= FEWEST_TICKETS && !cut.contains(place)
    };
    let mut parts: HashMap<PartId, (usize, usize)> = HashMap::new();
    for (place, tickets) in counted.meant_for.each() {
        parts.entry(place).or_default().0 = tickets;
    }
    for place in lines.iter().flat_map(|(line, _)| [line.from, line.to]) {
        parts.entry(place).or_default().1 += 1;
    }
    let mut parts: Vec<(PartId, (usize, usize))> = parts.into_iter().collect();
    parts.sort_unstable_by_key(|(place, (tickets, _))| (Reverse(*tickets), *place));
    let parts = parts.into_iter().map(|(place, (tickets, lines))| Part {
        place: compared.place(place),
        tickets: count(tickets),
        lines: count(lines),
        is_judged: is_judged(&place),
    });
    TicketsOutsideScopeOutput::Told {
        basis: Basis {
            days: Count::of(DAYS.unsigned_abs()),
            merged: count(compared.lately.len()),
            compared: count(compared.compared().count()),
            without_scope: count(compared.without_scope()),
            needs_map: count(compared.needing_a_map()),
            not_readable: count(compared.not_readable()),
            open_tickets: count(ground.open_tickets),
            last_merged_at: compared.last_merged_at,
        },
        parts: parts.collect(),
        standing: told_as(&standing, &told, beyond, ground, compared),
        calmer: calmer
            .iter()
            .map(|line| line_of(line, &told, ground, compared))
            .collect(),
        map: compared.map,
        fewest_tickets: count(FEWEST_TICKETS),
        is_kept: ground.ties.not_kept.is_none(),
        is_map_history_known: compared.is_map_history_known(),
    }
}

/// Leaves the lines a page is told of, and every other one that has a ticket; answers those that went.
fn leave_out_the_weakest(lines: &mut Vec<(Line, Work)>) -> Vec<(Line, Work)> {
    let past = lines.split_off(lines.len().min(LINES_NAMED + MOST_WEAKER));
    let (with_ticket, cut) =
        (past.into_iter()).partition(|(_, work)| !matches!(work, Work::Nobody));
    lines.extend::<Vec<_>>(with_ticket);
    cut
}

fn line_of(
    (line, work): &(Line, Work),
    told: &settled::Told,
    ground: &Ground,
    compared: &Compared<'_>,
) -> ScopeLine {
    let row = |ticket| ground.settling.get(&ticket).cloned();
    let barred = told.barred(line, *work, compared).map(WhyNoTicket::from);
    let of_nobody = || barred.map_or(LineWork::None, |why| LineWork::Barred { why });
    ScopeLine {
        from: compared.place(line.from),
        to: compared.place(line.to),
        changed: count(line.changed),
        of: count(line.of),
        work: match *work {
            Work::Nobody => of_nobody(),
            Work::OnIt(ticket) => {
                row(ticket).map_or(LineWork::None, |row| LineWork::OnIt { row: Box::new(row) })
            }
            Work::Since { ticket, since } => LineWork::Since {
                ticket: ticket.to_string(),
                changed: count(since.changed),
                of: count(since.of),
                untold: count(since.untold),
                barred,
            },
        },
    }
}

fn told_as(
    standing: &Standing,
    told: &settled::Told,
    beyond: usize,
    ground: &Ground,
    compared: &Compared<'_>,
) -> ScopesStand {
    let lines = &told.lines;
    if !lines.is_empty() {
        let (named, weaker) = lines.split_at(lines.len().min(LINES_NAMED));
        let of = |lines: &[(Line, Work)]| {
            let lines = lines
                .iter()
                .map(|line| line_of(line, told, ground, compared));
            lines.collect()
        };
        return ScopesStand::Lines {
            lines: of(named),
            weaker: of(weaker),
            beyond: count(beyond),
        };
    }
    match standing {
        Standing::NoneMerged => ScopesStand::NoneMerged,
        Standing::NoneLately => ScopesStand::NoneLately,
        Standing::TooManyWithoutScope => ScopesStand::TooManyWithoutScope,
        // All of them are calmer by now.
        Standing::NoLine | Standing::Lines(_) => ScopesStand::NoLine,
        Standing::Few => {
            let last = compared.lately.iter().take(TICKETS_SHOWN);
            ScopesStand::Few {
                tickets: last
                    .map(|ticket| merged_ticket(ticket, ground, compared))
                    .collect(),
            }
        }
    }
}

const MOST_PLACES: usize = 20;

fn merged_ticket(ticket: &Lately<'_>, ground: &Ground, compared: &Compared<'_>) -> MergedTicket {
    let read = Read::of(&ground.store, ticket.number());
    let title = read.as_ref().and_then(Read::ticket);
    let went = compared.went_to(ticket);
    let outside = went.to.iter().filter(|went| went.is_outside).count();
    let went_to = went.to.into_iter().take(MOST_PLACES);
    MergedTicket {
        number: ticket.number().to_string(),
        title: title.map_or_default(|ticket| ticket.title.clone()),
        landed_at: ticket.landed_at,
        meant_for: (ticket.parts.meant_for.iter())
            .map(|place| compared.place(*place))
            .collect(),
        went_to: ticket.is_readable().then(|| went_to.collect()),
        places_outside: count(outside),
        files_untold: count(went.untold),
    }
}

#[cfg(test)]
#[path = "tickets_outside_scope_tests.rs"]
mod tests;
