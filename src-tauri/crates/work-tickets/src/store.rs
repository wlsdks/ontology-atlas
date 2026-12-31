//! The tickets of one repository on the disk: read without a lock, and written one change at a time by
//! whichever program holds it.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use confined_files::{
    InTurn, OwnLogRefused, ProbeFolder, StoredError, StoredRecord, lock_in_turn,
    read_stored_within, remove_stored, replace_stored, write_file_durably,
};
use hardened_git::GitRunError;
use serde::de::Error as _;
use serde_json::Error as JsonError;
use uuid::Uuid;

use crate::additions::{Addition, GitFacts, WorkPlace};
use crate::follow::ConceptUid;
use crate::form::{self, Found, MOST_POINTS, NewTicket, Plan, Taker, Unfit};
use crate::git_now::GitNow;
use crate::kept_text::now;
use crate::page::Page;
use crate::place::{self, Asking};
use crate::ticket::{AskedIs, LeftLine, Mends, SettledAs, Ticket, TicketNumber, WrittenBy};

/// Longer, the agent goes on without its ticket.
const LONGEST_WAIT: Duration = Duration::from_secs(2);
/// The tickets looked through for one of the same branch and for those that share a place.
pub const NEWEST: usize = 1000;
const MOST_FOUND: usize = 100;
/// Past it nothing new is found and widened.
const MOST_BEFORE_THE_END: usize = 64 * 1024;
/// The most that is read, all of it there for a report, what settles its lines and what Git says.
const MOST_BYTES: usize = 256 * 1024;
/// So many lines are settled by one ticket.
pub const MOST_LINES_SETTLED: usize = 200;
const TRIES: usize = 3;
const LOCK: &str = ".lock";
/// Holds the highest number ever given.
const LAST: &str = ".last";
const ENDING: &str = ".md";

#[derive(Debug, thiserror::Error)]
pub enum NotWritten {
    #[error("the folder is in no Git repository")]
    NoRepository,
    #[error("the folder is no worktree of this repository")]
    NotThisRepository,
    #[error("there is no such ticket")]
    NoSuchTicket,
    #[error("the ticket has no such line")]
    NoSuchLine,
    #[error("the ticket has {0} points in `done_when`, and another number was answered")]
    NotItsPoints(usize),
    #[error("the ticket has {0} points in `done_when`, and one past them was named")]
    NoSuchPoint(usize),
    #[error(
        "the ticket would have more than {} points in `done_when`",
        MOST_POINTS
    )]
    TooManyPoints,
    #[error("no agent has taken the ticket")]
    NotTaken,
    #[error("a newer Atlas wrote the ticket")]
    Newer,
    #[error("the ticket's file is damaged")]
    Damaged,
    #[error("another program is writing a ticket")]
    Busy,
    #[error("the ticket has no room left")]
    Full,
    #[error(transparent)]
    Io(#[from] io::Error),
}

impl From<GitRunError> for NotWritten {
    fn from(error: GitRunError) -> Self {
        Self::Io(io::Error::other(error))
    }
}

impl From<StoredError> for NotWritten {
    fn from(error: StoredError) -> Self {
        match error {
            StoredError::Io(error) => Self::Io(error),
            StoredError::Changed => Self::Busy,
            StoredError::WrittenByNewerAtlas => Self::Newer,
        }
    }
}

impl From<OwnLogRefused> for NotWritten {
    fn from(error: OwnLogRefused) -> Self {
        match error {
            OwnLogRefused::HeldByAnother => Self::Busy,
            OwnLogRefused::NoLock(error) | OwnLogRefused::Unusable(error) => Self::Io(error),
        }
    }
}

impl From<Unfit> for NotWritten {
    fn from(unfit: Unfit) -> Self {
        match unfit {
            Unfit::Points(points) => Self::NotItsPoints(points),
            Unfit::NoSuchPoint(points) => Self::NoSuchPoint(points),
            Unfit::NoSuchLine => Self::NoSuchLine,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Begun {
    /// What was asked for stands in it: a new one, or one that waited for its agent.
    New(Ticket),
    /// The branch had one, or another agent had taken it. No ticket was written.
    AlreadyOpen(Ticket),
}

impl Begun {
    pub fn ticket(&self) -> &Ticket {
        let (Self::New(ticket) | Self::AlreadyOpen(ticket)) = self;
        ticket
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WhyNotSettled {
    /// The ticket or the line is not there.
    Gone,
    AlreadySettled,
    Newer,
    Damaged,
    /// It is past [`MOST_LINES_SETTLED`].
    TooMany,
    /// The disk took the new ticket and not this line.
    NotSaved,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotSettled {
    pub line: LeftLine,
    pub why: WhyNotSettled,
}

/// A ticket that was removed, to put back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Removed {
    pub number: TicketNumber,
    text: String,
}

#[derive(Debug, Clone)]
pub struct TicketStore {
    git: Asking,
    top: PathBuf,
    shared: PathBuf,
    tickets: PathBuf,
}

impl TicketStore {
    /// The store of the repository `folder` is in. Nothing is written yet.
    pub fn of(folder: &Path) -> Result<Self, NotWritten> {
        Self::asking(Asking::default(), folder)
    }

    /// [`Self::of`], for one who waits: past `deadline` Git is not asked any more, and what it would have
    /// said is not known. A ticket is written all the same.
    pub fn of_until(folder: &Path, deadline: Instant) -> Result<Self, NotWritten> {
        let until = Some(deadline);
        Self::asking(Asking { until }, folder)
    }

    /// The same store with another deadline.
    #[must_use]
    pub fn until(mut self, deadline: Instant) -> Self {
        self.git.until = Some(deadline);
        self
    }

    pub(crate) fn git(&self) -> Asking {
        self.git
    }

    fn asking(git: Asking, folder: &Path) -> Result<Self, NotWritten> {
        let repository = place::repository_of(git, folder)?;
        Ok(Self {
            git,
            tickets: place::tickets_in(&repository.shared),
            top: repository.top,
            shared: repository.shared,
        })
    }

    /// The Git folder that all worktrees of the repository share.
    pub fn shared(&self) -> &Path {
        &self.shared
    }

    /// The worktree the store was asked for from.
    pub fn top(&self) -> &Path {
        &self.top
    }

    /// The folder of the tickets. Every write of Atlas moves its time; an edit by hand may not.
    pub fn folder(&self) -> &Path {
        &self.tickets
    }

    pub fn file_of(&self, number: TicketNumber) -> PathBuf {
        self.tickets.join(format!("{number}{ENDING}"))
    }

    /// The worktree of this repository that `folder` is in, as it stands now.
    pub fn place_of(&self, folder: &Path) -> Result<WorkPlace, NotWritten> {
        let repository = place::repository_of(self.git, folder).map_err(|error| match error {
            NotWritten::NoRepository => NotWritten::NotThisRepository,
            other => other,
        })?;
        if repository.shared != self.shared {
            return Err(NotWritten::NotThisRepository);
        }
        // A folder can say of itself that it belongs here.
        let listed = place::worktrees(self.git, &self.top, &self.shared)?;
        place::listed_as(listed, &repository.top).ok_or(NotWritten::NotThisRepository)
    }

    /// Writes a ticket, or answers with the open one of the same branch. One that Atlas wrote as the task
    /// started gets the plan of the first agent that says one.
    pub fn begin(&self, new: &NewTicket) -> Result<Begun, NotWritten> {
        self.begin_from(new, &[]).map(|(begun, _)| begun)
    }

    /// [`Self::begin`], and settles `lines` of other tickets by the one it answers with, under one lock.
    /// The ticket names them as `from` before any of them is settled: where a program ends between the two,
    /// the next write of the ticket settles the rest. A line that cannot be settled stops nothing and is
    /// named.
    pub fn begin_from(
        &self,
        new: &NewTicket,
        lines: &[LeftLine],
    ) -> Result<(Begun, Vec<NotSettled>), NotWritten> {
        let place = new.taker.as_ref().map(|taker| &taker.place);
        // Git is asked before the lock, for it may take longer than another waits.
        let finished = match place {
            Some(place) => self.finished_at(place)?,
            None => None,
        };
        let agent = new.taker.as_ref();
        let agent = agent.filter(|_| new.written_by == WrittenBy::Agent);
        let moved = agent.and_then(|by| self.started_before_its_branch(&by.place));
        let turn = self.turn()?;
        // Removed or planned while this waited for its turn.
        let moved = moved.filter(|it| self.still_waits(it.number));
        let open = match place {
            Some(place) => self.open_at(place, finished.as_ref())?.or(moved),
            None => None,
        };
        let room = open.as_ref().map_or(0, |open| open.from.len());
        let (from, mut refused) = turn.sorted(lines, MOST_LINES_SETTLED.saturating_sub(room));
        let begun = match open {
            Some(open) => {
                let mut is_planned = false;
                let changed = turn.change(open.number, |page, ticket| {
                    let by = agent.filter(|_| ticket.waits_for_a_plan());
                    is_planned = by.is_some();
                    if let Some(by) = by {
                        form::plan_as(page, by, &new.plan, now());
                        form::ask_as(page, ticket, new);
                    }
                    form::add_from(page, &from);
                    Ok(())
                });
                match changed {
                    Ok(ticket) if is_planned => Begun::New(ticket),
                    Ok(ticket) => Begun::AlreadyOpen(ticket),
                    Err(why) if is_planned => return Err(why),
                    Err(_) => {
                        let why = WhyNotSettled::NotSaved;
                        refused.extend(from.into_iter().map(|line| NotSettled { line, why }));
                        return Ok((Begun::AlreadyOpen(open), refused));
                    }
                }
            }
            None => Begun::New(turn.create(new, &from)?),
        };
        turn.keep(finished);
        let not_saved = turn.settle_from(begun.ticket());
        refused.extend(not_saved.into_iter().filter(|it| from.contains(&it.line)));
        Ok((begun, refused))
    }

    /// Writes the ticket a person pressed for, to settle a line between two parts of the code; `uids` are
    /// those of its concepts. Where one above `known`, the last ticket the person was told of, settles the
    /// same line, it answers with that one: a second press writes nothing.
    pub fn begin_mending(
        &self,
        asked: &str,
        mends: &Mends,
        uids: &[ConceptUid],
        known: Option<TicketNumber>,
    ) -> Result<Begun, NotWritten> {
        let new = NewTicket {
            written_by: WrittenBy::Person,
            asked: asked.to_string(),
            asked_is: AskedIs::TheirWords,
            title: None,
            plan: Plan::default(),
            taker: None,
        };
        let turn = self.turn()?;
        let newer = self.numbers()?.into_iter();
        for number in newer.take_while(|number| Some(*number) > known) {
            if let Ok(Found::Ticket(ticket)) = self.read(number)
                && let Some(other) = &ticket.mends
                && (&other.from, &other.to) == (&mends.from, &mends.to)
            {
                return Ok(Begun::AlreadyOpen(*ticket));
            }
        }
        turn.create_with(&new, |page| form::add_mends(page, mends, uids))
            .map(Begun::New)
    }

    fn still_waits(&self, number: TicketNumber) -> bool {
        matches!(self.read(number), Ok(Found::Ticket(ticket)) if ticket.waits_for_a_plan())
    }

    /// The ticket of a started task whose agent made another branch in its folder before it said its plan.
    fn started_before_its_branch(&self, place: &WorkPlace) -> Option<Ticket> {
        let all = self.newest(NEWEST).ok()?.into_iter();
        let waiting = all.filter_map(|(_, found)| match found {
            Found::Ticket(ticket)
                if ticket.waits_for_a_plan()
                    && ticket.branch != place.branch
                    && form::is_folder_of(&ticket, &place.folder) =>
            {
                Some(*ticket)
            }
            _ => None,
        });
        let started = waiting.max_by_key(Ticket::order)?;
        let moved = self.moved_to(&GitNow::of(self).ok()?, &started)?;
        (moved.branch == place.branch).then_some(started)
    }

    /// The ticket the work at `place` belongs to: of those that stand there, the one begun last.
    fn last_at(&self, place: &WorkPlace) -> io::Result<Option<Ticket>> {
        let is_here = |ticket: &Ticket| match (&ticket.branch, &place.branch) {
            (Some(one), Some(other)) => one == other,
            (None, None) => form::is_folder_of(ticket, &place.folder),
            _ => false,
        };
        let all = self.newest(NEWEST)?.into_iter();
        let here = all.filter_map(|(_, found)| match found {
            Found::Ticket(ticket) if ticket.is_taken() && is_here(&ticket) => Some(*ticket),
            _ => None,
        });
        Ok(here.max_by_key(Ticket::order))
    }

    /// The one at `place` that nobody closed and that is not `finished`.
    fn open_at(
        &self,
        place: &WorkPlace,
        finished: Option<&Finished>,
    ) -> io::Result<Option<Ticket>> {
        let last = self.last_at(place)?;
        Ok(last.filter(|ticket| {
            ticket.closed.is_none() && finished.is_none_or(|it| it.number != ticket.number)
        }))
    }

    /// The open ticket at `place`, where main has its work already.
    fn finished_at(&self, place: &WorkPlace) -> Result<Option<Finished>, NotWritten> {
        let Some(ticket) = self.open_at(place, None)? else {
            return Ok(None);
        };
        let seen = if ticket.landed.is_some() {
            Some(GitFacts::default())
        } else {
            // Where Git does not answer, the ticket stays open.
            let now = GitNow::of(self).ok();
            now.and_then(|now| now.landed_now(&ticket).ok()).flatten()
        };
        Ok(seen.map(|seen| Finished {
            number: ticket.number,
            seen,
        }))
    }

    /// Gives a ticket nobody works on to `by`, with what its plan adds, or its plan to the one of a started
    /// task that waits for it at the same place. Where one stands open at the place of
    /// `by`, it answers with that one.
    pub fn take(&self, number: TicketNumber, by: &Taker, plan: &Plan) -> Result<Begun, NotWritten> {
        let finished = self.finished_at(&by.place)?;
        let moved = self.started_before_its_branch(&by.place);
        let turn = self.turn()?;
        let open = self.open_at(&by.place, finished.as_ref())?;
        let open = open.filter(|open| open.number != number);
        let mut is_new = false;
        let ticket = turn.change(number, |page, ticket| {
            let is_of_this_work = ticket.branch == by.place.branch
                || moved.as_ref().is_some_and(|moved| moved.number == number);
            let waits_here = ticket.waits_for_a_plan() && is_of_this_work;
            is_new = open.is_none() && (!ticket.is_taken() || waits_here);
            if is_new && waits_here {
                form::plan_as(page, by, plan, now());
            } else if is_new {
                form::take(page, by, now());
                form::add_plan(page, plan);
            }
            Ok(())
        })?;
        if is_new {
            turn.keep(finished);
            return Ok(Begun::New(ticket));
        }
        let is_taken = ticket.is_taken();
        Ok(Begun::AlreadyOpen(match open {
            Some(open) if !is_taken => open,
            _ => ticket,
        }))
    }

    /// The branch the work of `ticket` moved to in its own folder, as when an agent makes its branch after
    /// its ticket; to be written as [`Addition::Place`]. None where that branch has a newer ticket.
    pub fn moved_to(&self, now: &GitNow, ticket: &Ticket) -> Option<WorkPlace> {
        if ticket.closed.is_some() || ticket.landed.is_some() {
            return None;
        }
        let place = now.went_on_in(ticket).ok()??;
        let last = self.last_at(place).ok()?;
        let is_free = last.is_none_or(|last| last.order() < ticket.order());
        is_free.then(|| place.clone())
    }

    /// Writes all of `more` or nothing of it, as the words of the ticket's own agent.
    pub fn add(&self, number: TicketNumber, more: &[Addition]) -> Result<Ticket, NotWritten> {
        self.add_signed(number, more, |_| None)
    }

    /// [`Self::add`] of the agent `by`, whose name each line gets where the ticket is another's.
    pub fn add_as(
        &self,
        number: TicketNumber,
        by: Option<&str>,
        more: &[Addition],
    ) -> Result<Ticket, NotWritten> {
        self.add_signed(number, more, |ticket| form::signature_of(ticket, by))
    }

    fn add_signed(
        &self,
        number: TicketNumber,
        more: &[Addition],
        signature: impl Fn(&Ticket) -> Option<String>,
    ) -> Result<Ticket, NotWritten> {
        let brings_new_lines = |one: &Addition| {
            matches!(
                one,
                Addition::Found(_) | Addition::Widen { .. } | Addition::Check { .. }
            )
        };
        let turn = self.turn()?;
        let ticket = turn.change(number, |page, ticket| {
            // A person may settle a line of any, and a uid is no agent's word.
            let is_for_any = |one: &Addition| {
                matches!(one, Addition::Settle { .. } | Addition::ConceptUids { .. })
            };
            if !ticket.is_taken() && !more.iter().all(is_for_any) {
                return Err(NotWritten::NotTaken);
            }
            let by = signature(ticket);
            let mut is_full = false;
            for addition in more {
                form::add(page, ticket, addition, by.as_deref(), now())?;
                // Looked at here, and not after a report that came in the same call.
                is_full |= brings_new_lines(addition)
                    && (page.text().len() > MOST_BEFORE_THE_END
                        || page.bullets("Found").len() > MOST_FOUND);
            }
            if is_full {
                return Err(NotWritten::Full);
            }
            Ok(())
        })?;
        let _still_open = turn.settle_from(&ticket);
        Ok(ticket)
    }

    pub fn read(&self, number: TicketNumber) -> Result<Found, NotWritten> {
        if !place::is_there(&self.tickets)? {
            return Err(NotWritten::NoSuchTicket);
        }
        match self.stored(number)? {
            StoredRecord::Absent => Err(NotWritten::NoSuchTicket),
            StoredRecord::Own(read) => Ok(read.into_inner().0),
            StoredRecord::Newer => Ok(Found::Newer),
            StoredRecord::Damaged(_) => Ok(Found::Damaged),
        }
    }

    /// The ticket where its text has a slug of `were`; another is not read any further than that.
    pub(crate) fn read_naming(
        &self,
        number: TicketNumber,
        were: &[ConceptUid],
    ) -> io::Result<Option<Ticket>> {
        let named = |bytes: &[u8]| {
            let mut slugs = were.iter().map(|one| one.slug().as_bytes());
            slugs.any(|slug| bytes.windows(slug.len()).any(|it| it == slug))
        };
        let read = self.stored_as(number, |bytes| {
            match named(bytes).then(|| form::read(number, bytes)) {
                Some((Found::Ticket(ticket), _)) => Some(*ticket),
                _ => None,
            }
        })?;
        Ok(match read {
            StoredRecord::Own(read) => read.into_inner(),
            StoredRecord::Absent | StoredRecord::Newer | StoredRecord::Damaged(_) => None,
        })
    }

    /// The numbers there are, the highest first.
    pub fn numbers(&self) -> io::Result<Vec<TicketNumber>> {
        if !place::is_there(&self.tickets)? {
            return Ok(Vec::new());
        }
        let mut numbers = Vec::new();
        for entry in ProbeFolder::open(&self.tickets)?.list("")? {
            let number = entry.name.strip_suffix(ENDING);
            numbers.extend(number.and_then(TicketNumber::parse));
        }
        numbers.sort_unstable_by(|one, other| other.cmp(one));
        Ok(numbers)
    }

    /// The highest number ever given, as it was written down; `None` where it was not.
    fn last_given(&self) -> Result<Option<u32>, StoredError> {
        let last = self.tickets.join(LAST);
        let given = read_stored_within(&last, "format", 0, 64, |bytes| {
            let text = std::str::from_utf8(bytes).map_err(JsonError::custom)?;
            text.trim().parse::<u32>().map_err(JsonError::custom)
        })?;
        Ok(given.own().map(|given| *given))
    }

    /// Whether `number` lies past every number given so far, so that no ticket ever had it. `false` where
    /// that is not known.
    pub fn never_gave(&self, number: TicketNumber) -> bool {
        matches!(self.last_given(), Ok(Some(last)) if number.get() > last)
    }

    /// The `most` tickets of the highest numbers, the highest first.
    pub fn newest(&self, most: usize) -> io::Result<Vec<(TicketNumber, Found)>> {
        let numbers = self.numbers()?.into_iter().take(most);
        let read = numbers.filter_map(|number| match self.read(number) {
            Ok(found) => Some((number, found)),
            // Removed since it was listed.
            Err(NotWritten::NoSuchTicket) => None,
            Err(_) => Some((number, Found::Damaged)),
        });
        Ok(read.collect())
    }

    /// Takes the ticket's file away and answers with what [`Self::put_back`] needs. Its number is not
    /// given again.
    pub fn remove(&self, number: TicketNumber) -> Result<Removed, NotWritten> {
        let _turn = self.turn()?;
        let read = match self.stored(number)? {
            StoredRecord::Absent => return Err(NotWritten::NoSuchTicket),
            StoredRecord::Newer => return Err(NotWritten::Newer),
            StoredRecord::Damaged(_) => return Err(NotWritten::Damaged),
            StoredRecord::Own(read) => read,
        };
        let text = match &*read {
            (Found::Ticket(_), Some(page)) => page.text(),
            (Found::Newer, _) => return Err(NotWritten::Newer),
            _ => return Err(NotWritten::Damaged),
        };
        remove_stored(&self.file_of(number), StoredRecord::Own(read))?;
        Ok(Removed { number, text })
    }

    pub fn put_back(&self, removed: &Removed) -> Result<(), NotWritten> {
        let _turn = self.turn()?;
        self.write_new(removed.number, &removed.text)
    }

    fn write_new(&self, number: TicketNumber, text: &str) -> Result<(), NotWritten> {
        let StoredRecord::Absent = self.stored(number)? else {
            return Err(NotWritten::Busy);
        };
        let mut absent = StoredRecord::Absent.with(())?;
        let _flushed = replace_stored(&self.file_of(number), &mut absent, text.as_bytes())?;
        Ok(())
    }

    fn stored(&self, number: TicketNumber) -> io::Result<StoredRecord<(Found, Option<Page>)>> {
        self.stored_as(number, |bytes| form::read(number, bytes))
    }

    fn stored_as<T>(
        &self,
        number: TicketNumber,
        read: impl FnOnce(&[u8]) -> T,
    ) -> io::Result<StoredRecord<T>> {
        let most = u64::try_from(MOST_BYTES).unwrap_or(u64::MAX);
        read_stored_within(&self.file_of(number), "format", 0, most, |bytes| {
            Ok(read(bytes))
        })
    }

    fn turn(&self) -> Result<Turn<'_>, NotWritten> {
        place::make(&self.tickets)?;
        let held = lock_in_turn(&self.tickets.join(LOCK), LONGEST_WAIT)?;
        Ok(Turn {
            store: self,
            _held: held,
        })
    }
}

/// A ticket whose work main has, though nobody closed it.
struct Finished {
    number: TicketNumber,
    /// What was seen of it that its file does not say yet.
    seen: GitFacts,
}

/// The lock, held: only through it a ticket is made or changed.
struct Turn<'a> {
    store: &'a TicketStore,
    _held: InTurn,
}

impl Turn<'_> {
    fn next_number(&self) -> Result<TicketNumber, NotWritten> {
        let last = self.store.tickets.join(LAST);
        let given = self.store.last_given()?.unwrap_or(0);
        let highest = self.store.numbers()?.first().map_or(0, |it| it.get());
        let next = given.max(highest).checked_add(1);
        let next = next.and_then(TicketNumber::new).ok_or(NotWritten::Full)?;
        // First: a number that was given and not used costs nothing.
        let _flushed = write_file_durably(&last, format!("{}\n", next.get()).as_bytes())?;
        Ok(next)
    }

    fn create(&self, new: &NewTicket, from: &[LeftLine]) -> Result<Ticket, NotWritten> {
        self.create_with(new, |page| form::add_from(page, from))
    }

    fn create_with(
        &self,
        new: &NewTicket,
        add: impl FnOnce(&mut Page),
    ) -> Result<Ticket, NotWritten> {
        if new.plan.done_when.len() > MOST_POINTS {
            return Err(NotWritten::TooManyPoints);
        }
        let number = self.next_number()?;
        let mut page = form::written(number, &Uuid::new_v4().to_string(), new, now());
        add(&mut page);
        let text = page.text();
        if text.len() > MOST_BEFORE_THE_END {
            return Err(NotWritten::Full);
        }
        let (Found::Ticket(ticket), _) = form::read(number, text.as_bytes()) else {
            return Err(NotWritten::Damaged);
        };
        self.store.write_new(number, &text)?;
        Ok(*ticket)
    }

    /// The ticket as it stands after `change`, which is written only where it changed something.
    fn change(
        &self,
        number: TicketNumber,
        mut change: impl FnMut(&mut Page, &Ticket) -> Result<(), NotWritten>,
    ) -> Result<Ticket, NotWritten> {
        for _ in 0..TRIES {
            let mut kept = match self.store.stored(number)? {
                StoredRecord::Own(kept) => kept,
                StoredRecord::Absent => return Err(NotWritten::NoSuchTicket),
                StoredRecord::Newer => return Err(NotWritten::Newer),
                StoredRecord::Damaged(_) => return Err(NotWritten::Damaged),
            };
            let (ticket, page) = match &*kept {
                (Found::Ticket(ticket), Some(page)) => (ticket, page),
                (Found::Newer, _) => return Err(NotWritten::Newer),
                _ => return Err(NotWritten::Damaged),
            };
            let before = page.text();
            let mut page = page.clone();
            change(&mut page, ticket)?;
            let text = page.text();
            if text == before {
                return Ok((**ticket).clone());
            }
            if text.len() > MOST_BYTES && text.len() > before.len() {
                return Err(NotWritten::Full);
            }
            let (Found::Ticket(changed), _) = form::read(number, text.as_bytes()) else {
                return Err(NotWritten::Damaged);
            };
            match replace_stored(&self.store.file_of(number), &mut kept, text.as_bytes()) {
                // Edited by hand meanwhile.
                Err(StoredError::Changed) => {}
                written => return written.map(|_| *changed).map_err(Into::into),
            }
        }
        Err(NotWritten::Busy)
    }

    /// Those of `lines` that stand open, each once and at most `room`, and why each other does not count.
    fn sorted(&self, lines: &[LeftLine], room: usize) -> (Vec<LeftLine>, Vec<NotSettled>) {
        let mut read: HashMap<TicketNumber, Result<Ticket, WhyNotSettled>> = HashMap::new();
        let mut open: Vec<LeftLine> = Vec::new();
        let mut refused = Vec::new();
        for line in lines.iter().copied() {
            if open.contains(&line) {
                continue;
            }
            let ticket =
                read.entry(line.ticket)
                    .or_insert_with(|| match self.store.read(line.ticket) {
                        Ok(Found::Ticket(ticket)) => Ok(*ticket),
                        Ok(Found::Newer) => Err(WhyNotSettled::Newer),
                        Err(NotWritten::NoSuchTicket) => Err(WhyNotSettled::Gone),
                        Ok(Found::Damaged) | Err(_) => Err(WhyNotSettled::Damaged),
                    });
            let why = match ticket {
                Err(why) => *why,
                Ok(ticket) if !ticket.left().any(|left| left.line == line.line) => {
                    WhyNotSettled::Gone
                }
                Ok(ticket) if ticket.settled_as(line.line).is_some() => {
                    WhyNotSettled::AlreadySettled
                }
                Ok(_) if open.len() >= room => WhyNotSettled::TooMany,
                Ok(_) => {
                    open.push(line);
                    continue;
                }
            };
            refused.push(NotSettled { line, why });
        }
        (open, refused)
    }

    /// Settles each line `by` names as its `from` and never settled, and answers with those it could not.
    /// One that was opened again since stays open.
    fn settle_from(&self, by: &Ticket) -> Vec<NotSettled> {
        let mut tickets: Vec<TicketNumber> = by.from.iter().map(|line| line.ticket).collect();
        tickets.sort_unstable();
        tickets.dedup();
        let how = SettledAs::Ticket(by.number);
        let mut refused = Vec::new();
        for number in tickets {
            let here = by.from.iter().filter(|line| line.ticket == number);
            let written = self.change(number, |page, ticket| {
                for line in here.clone().map(|line| line.line) {
                    let was_settled = ticket
                        .settled
                        .iter()
                        .any(|one| one.line == line && one.how == how);
                    if !was_settled && ticket.open_lines().any(|left| left.line == line) {
                        form::add(page, ticket, &Addition::Settle { line, how }, None, now())?;
                    }
                }
                Ok(())
            });
            if written.is_err() {
                let why = WhyNotSettled::NotSaved;
                refused.extend(here.map(|line| NotSettled { line: *line, why }));
            }
        }
        refused
    }

    /// Writes down what was seen of a ticket's work; where it cannot, somebody looks again.
    fn keep(&self, finished: Option<Finished>) {
        if let Some(Finished { number, seen }) = finished {
            let _not_kept = self.change(number, |page, ticket| {
                form::add(page, ticket, &Addition::Git(seen.clone()), None, now())?;
                Ok(())
            });
        }
    }
}
