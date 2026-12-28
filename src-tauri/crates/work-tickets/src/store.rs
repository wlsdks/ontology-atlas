//! The tickets of one repository on the disk: read without a lock, and written one change at a time by
//! whichever program holds it.

use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use confined_files::{
    InTurn, OwnLogRefused, ProbeFolder, StoredError, StoredRecord, lock_in_turn,
    read_stored_within, remove_stored, replace_stored, write_file_durably,
};
use hardened_git::GitRunError;
use serde::de::Error as _;
use serde_json::Error as JsonError;
use uuid::Uuid;

use crate::additions::{Addition, WorkPlace};
use crate::form::{self, Found, NewTicket, Plan, Taker, Unfit};
use crate::git_now::GitNow;
use crate::kept_text::now;
use crate::page::Page;
use crate::place;
use crate::ticket::{LineId, SettledAs, Ticket, TicketNumber};

/// Longer, the agent goes on without its ticket.
const LONGEST_WAIT: Duration = Duration::from_secs(2);
/// The tickets looked through for one of the same branch and for those that share a place.
pub const NEWEST: usize = 1000;
const MOST_FOUND: usize = 100;
/// Past it nothing new is found and widened, so that a report still fits.
const MOST_BEFORE_THE_END: usize = 48 * 1024;
const MOST_BYTES: usize = 64 * 1024;
/// A person may write on by hand.
const MOST_READ: u64 = 256 * 1024;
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
            Unfit::NoSuchLine => Self::NoSuchLine,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Begun {
    New(Ticket),
    /// Its branch had one, or another agent had taken it. Nothing was written.
    AlreadyOpen(Ticket),
}

impl Begun {
    pub fn ticket(&self) -> &Ticket {
        let (Self::New(ticket) | Self::AlreadyOpen(ticket)) = self;
        ticket
    }
}

/// A line that was left in a ticket.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct LeftLine {
    pub ticket: TicketNumber,
    pub line: LineId,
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
    top: PathBuf,
    shared: PathBuf,
    tickets: PathBuf,
}

impl TicketStore {
    /// The store of the repository `folder` is in. Nothing is written yet.
    pub fn of(folder: &Path) -> Result<Self, NotWritten> {
        let repository = place::repository_of(folder)?;
        Ok(Self {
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
        let repository = place::repository_of(folder).map_err(|error| match error {
            NotWritten::NoRepository => NotWritten::NotThisRepository,
            other => other,
        })?;
        if repository.shared != self.shared {
            return Err(NotWritten::NotThisRepository);
        }
        // A folder can say of itself that it belongs here.
        let listed = place::worktrees(&self.top)?;
        place::listed_as(listed, &repository.top).ok_or(NotWritten::NotThisRepository)
    }

    /// Writes a ticket, or answers with the open one of the same branch.
    pub fn begin(&self, new: &NewTicket) -> Result<Begun, NotWritten> {
        self.begin_from(new, &[]).map(|(begun, _)| begun)
    }

    /// [`Self::begin`], and settles `lines` of other tickets by the one it answers with, under one lock.
    /// A line that cannot be settled stops nothing and is named.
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
        let turn = self.turn()?;
        let open = match place {
            Some(place) => self.newest_at(place)?,
            None => None,
        };
        let begun = match open {
            Some(open) if finished != Some(open.number) => Begun::AlreadyOpen(open),
            _ => Begun::New(turn.create(new)?),
        };
        let not_settled = turn.settle_by(begun.ticket().number, lines);
        Ok((begun, not_settled))
    }

    /// The newest ticket of the branch that was not closed.
    fn newest_at(&self, place: &WorkPlace) -> io::Result<Option<Ticket>> {
        let is_here = |ticket: &Ticket| match (&ticket.branch, &place.branch) {
            (Some(one), Some(other)) => one == other,
            (None, None) => form::is_folder_of(ticket, &place.folder),
            _ => false,
        };
        let newest = self.newest(NEWEST)?.into_iter().find_map(|(_, found)| {
            let Found::Ticket(ticket) = found else {
                return None;
            };
            (ticket.is_taken() && is_here(&ticket)).then_some(*ticket)
        });
        Ok(newest.filter(|ticket| ticket.closed.is_none()))
    }

    /// The ticket [`Self::newest_at`] names, where main has its work already.
    fn finished_at(&self, place: &WorkPlace) -> Result<Option<TicketNumber>, NotWritten> {
        let Some(ticket) = self.newest_at(place)? else {
            return Ok(None);
        };
        if ticket.landed.is_some() {
            return Ok(Some(ticket.number));
        }
        // Where Git does not answer, the ticket stays open.
        let is_finished = GitNow::of(self).is_ok_and(|now| now.has_landed(&ticket));
        Ok(is_finished.then_some(ticket.number))
    }

    /// Gives a ticket nobody works on to `by`, with what its plan adds.
    pub fn take(&self, number: TicketNumber, by: &Taker, plan: &Plan) -> Result<Begun, NotWritten> {
        let turn = self.turn()?;
        let mut was_taken = false;
        let ticket = turn.change(number, |page, ticket| {
            was_taken = ticket.is_taken();
            if !was_taken {
                form::take(page, by, now());
                form::add_plan(page, plan);
            }
            Ok(())
        })?;
        Ok(if was_taken {
            Begun::AlreadyOpen(ticket)
        } else {
            Begun::New(ticket)
        })
    }

    /// Writes all of `more` or nothing of it.
    pub fn add(&self, number: TicketNumber, more: &[Addition]) -> Result<Ticket, NotWritten> {
        self.turn()?.change(number, |page, ticket| {
            for addition in more {
                form::add(page, ticket, addition, now())?;
            }
            let brings_new_lines =
                |one: &Addition| matches!(one, Addition::Found(_) | Addition::Widen { .. });
            let is_full =
                page.text().len() > MOST_BEFORE_THE_END || page.bullets("Found").len() > MOST_FOUND;
            if is_full && more.iter().any(brings_new_lines) {
                return Err(NotWritten::Full);
            }
            Ok(())
        })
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
        read_stored_within(&self.file_of(number), "format", 0, MOST_READ, |bytes| {
            Ok(form::read(number, bytes))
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

/// The lock, held: only through it a ticket is made or changed.
struct Turn<'a> {
    store: &'a TicketStore,
    _held: InTurn,
}

impl Turn<'_> {
    fn next_number(&self) -> Result<TicketNumber, NotWritten> {
        let last = self.store.tickets.join(LAST);
        let given = read_stored_within(&last, "format", 0, 64, |bytes| {
            let text = std::str::from_utf8(bytes).map_err(JsonError::custom)?;
            text.trim().parse::<u32>().map_err(JsonError::custom)
        })?;
        let given = given.own().map_or(0, |given| *given);
        let highest = self.store.numbers()?.first().map_or(0, |it| it.get());
        let next = given.max(highest).checked_add(1);
        let next = next.and_then(TicketNumber::new).ok_or(NotWritten::Full)?;
        // First: a number that was given and not used costs nothing.
        let _flushed = write_file_durably(&last, format!("{}\n", next.get()).as_bytes())?;
        Ok(next)
    }

    fn create(&self, new: &NewTicket) -> Result<Ticket, NotWritten> {
        let number = self.next_number()?;
        let page = form::written(number, &Uuid::new_v4().to_string(), new, now());
        let text = page.text();
        if text.len() > MOST_BYTES {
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

    /// Each ticket is written once, however many of its lines are settled.
    fn settle_by(&self, by: TicketNumber, lines: &[LeftLine]) -> Vec<NotSettled> {
        let mut refused = Vec::new();
        let (lines, too_many) = lines.split_at(lines.len().min(MOST_LINES_SETTLED));
        let mut tickets: Vec<TicketNumber> = lines.iter().map(|line| line.ticket).collect();
        tickets.sort_unstable();
        tickets.dedup();
        for number in tickets {
            let mut here: Vec<LeftLine> = lines.to_vec();
            here.retain(|line| line.ticket == number);
            let mut not_here = Vec::new();
            let written = self.change(number, |page, ticket| {
                not_here.clear();
                for (at, line) in here.iter().enumerate() {
                    let is_twice = here.iter().take(at).any(|before| before == line);
                    let is_left = ticket.left().any(|left| left.line == line.line);
                    let why = if !is_left {
                        WhyNotSettled::Gone
                    } else if ticket.settled_as(line.line).is_some() {
                        WhyNotSettled::AlreadySettled
                    } else {
                        if !is_twice {
                            let settle = Addition::Settle {
                                line: line.line,
                                how: SettledAs::Ticket(by),
                            };
                            form::add(page, ticket, &settle, now())?;
                        }
                        continue;
                    };
                    not_here.push(NotSettled { line: *line, why });
                }
                Ok(())
            });
            match written {
                Ok(_) => refused.append(&mut not_here),
                Err(error) => {
                    let why = match error {
                        NotWritten::NoSuchTicket => WhyNotSettled::Gone,
                        NotWritten::Newer => WhyNotSettled::Newer,
                        NotWritten::Damaged => WhyNotSettled::Damaged,
                        _ => WhyNotSettled::NotSaved,
                    };
                    refused.extend(here.iter().map(|line| NotSettled { line: *line, why }));
                }
            }
        }
        let too_many = too_many.iter().map(|line| NotSettled {
            line: *line,
            why: WhyNotSettled::TooMany,
        });
        refused.extend(too_many);
        refused
    }
}
