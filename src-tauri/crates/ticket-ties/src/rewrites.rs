//! How many lines of code each ticket's own work added, and which later ticket replaced or removed how many.
//!
//! Git's line history tells it, and nothing is guessed. What a step of work did to the lines of each commit rests
//! on that step alone, so it is asked of Git once and kept; which ticket a commit belongs to rests on all
//! tickets, and is worked out anew at each look.

mod changed_lines;
mod history;
mod kept;
mod known;
mod landed_whole;
mod owners;

use std::collections::{HashMap, HashSet};
use std::io;
use std::panic::resume_unwind;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use hardened_git::{CommitId, GitRunError, Repository};
use work_tickets::{TicketNumber, TicketStore};

use crate::git::{Git, GitFailed};
use crate::read::{NotRead, Progress, Tie, Ties, Watch};
use crate::shelf::Shelf;

use changed_lines::{Change, Lines, SharedGit};
use history::{Base, History, Listed, Place};
use kept::{Book, CameToMain, CommitNumber, Commits, Ends, Reach, Step, StepLines, Written};
use known::{Known, Named};
use landed_whole::{AsOne, Holds, Span};

/// Small enough that a stop and the progress come soon, large enough that four programs have work.
const STEPS_AT_ONCE: usize = 48;
/// A time and an id of each of a million commits.
const MOST_OF_TIMES: usize = 64 * 1024 * 1024;
const ASKED_TO_STOP_EVERY: Duration = Duration::from_millis(10);
/// What is read is kept on the way, for others who ask meanwhile, and that takes a tenth of the time at most.
const READS_TIMES_AS_LONG: u32 = 10;

/// What is known of a ticket's own work.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Work {
    /// The ticket names no two commits yet.
    NoCommits,
    /// Git has one of its commits no more, or not what came before one. It is asked again at each look.
    NotInGit,
    NotReadYet,
    /// The commit it came to main as holds another ticket's work too, or only a part of its own, so nobody can
    /// tell which lines are its.
    Untold,
    /// The lines of code it added, without those it replaced itself.
    Added(u32),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Told {
    pub number: TicketNumber,
    pub work: Work,
}

/// `by` replaced or removed `lines` lines of code that the earlier ticket `of` had added.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rewrite {
    pub of: TicketNumber,
    pub by: TicketNumber,
    pub lines: u32,
}

#[derive(Debug)]
pub struct Rewrites {
    /// Of each ticket that was asked for and is there, in the order asked.
    pub tickets: Vec<Told>,
    /// What the tickets asked for rewrote, of any ticket. What one that was not asked for rewrote is not in it,
    /// so a ticket's losses are whole only where every later ticket was asked for too.
    pub rewrites: Vec<Rewrite>,
    /// Why the next look has to read again.
    pub not_kept: Option<io::Error>,
    /// Why some of the tickets asked for are still [`Work::NotReadYet`].
    pub git_failed: Option<GitFailed>,
}

impl Rewrites {
    pub fn not_read_yet(&self) -> usize {
        let is_unread = |told: &&Told| told.work == Work::NotReadYet;
        self.tickets.iter().filter(is_unread).count()
    }
}

/// What was kept of the tickets `asked` for, without asking Git. Takes as long as the kept file is, and from then
/// on as many steps as the commits of all `ties` and the lines of those asked for.
pub fn kept_rewrites(
    store: &TicketStore,
    ties: &Ties,
    cache: &Path,
    asked: &[TicketNumber],
) -> Rewrites {
    let (book, not_kept) = match Shelf::<Book>::open(cache, store.shared()) {
        Ok((_, book)) => (book, None),
        Err(error) => (Book::default(), Some(error)),
    };
    let known = Known::of(&book, ties, &HashSet::new());
    known.told(asked, not_kept, None)
}

/// As [`kept_rewrites`], and asks Git for what is not kept yet, ticket by ticket in the order asked. It keeps what it has
/// read on the way, also where it is stopped. `ties` are all tickets of `store`: a commit of one that was not asked for is that one's.
///
/// The history of the repository is listed once where a ticket names commits that are new. Each new step of work
/// then takes a share of one comparison and a look at the history of each file it took lines from.
pub fn read_rewrites(
    store: &TicketStore,
    ties: &Ties,
    cache: &Path,
    asked: &[TicketNumber],
    watch: &Watch<'_>,
) -> Result<Rewrites, NotRead> {
    let (shelf, book, not_kept) = match Shelf::open(cache, store.shared()) {
        Ok((shelf, book)) => (Some(shelf), book, None),
        Err(error) => (None, Book::default(), Some(error)),
    };
    let mut reading = Reading {
        store,
        ties,
        watch,
        book,
        lost: HashSet::new(),
        git_failed: None,
        shelf,
        not_kept,
        is_new: false,
        kept_at: Instant::now(),
        keeping_took: Duration::ZERO,
    };
    let read = reading.catch_up(asked);
    reading.keeps_what_is_new();
    read?;
    let known = Known::of(&reading.book, ties, &reading.lost);
    Ok(known.told(asked, reading.not_kept, reading.git_failed))
}

struct Reading<'a> {
    store: &'a TicketStore,
    ties: &'a Ties,
    watch: &'a Watch<'a>,
    book: Book,
    /// Git lacks one of the commits it needs.
    lost: HashSet<TicketNumber>,
    git_failed: Option<GitFailed>,
    /// `None` where nothing can be kept.
    shelf: Option<Shelf<Book>>,
    not_kept: Option<io::Error>,
    /// Something is in the book that is not kept yet.
    is_new: bool,
    kept_at: Instant,
    keeping_took: Duration,
}

/// What the tickets asked for still need, in the order asked.
#[derive(Default)]
struct Plan {
    steps: Vec<Change>,
    /// After how many of the steps each ticket is whole.
    whole_after: Vec<usize>,
}

impl Reading<'_> {
    fn catch_up(&mut self, asked: &[TicketNumber]) -> Result<(), NotRead> {
        let told = self
            .read_new_reaches()
            .and_then(|()| self.read_new_steps(asked));
        match told {
            Err(error) if error.is_stop() => Err(NotRead::Stopped),
            // What Git did not tell is not known, and asked for next time.
            told => {
                self.git_failed = told.err().or_else(|| self.git_failed.take());
                Ok(())
            }
        }
    }

    fn git(&self) -> Git<'_> {
        Git {
            folder: self.store.top(),
            stop: self.watch.stop,
        }
    }

    fn read_new_reaches(&mut self) -> Result<(), GitFailed> {
        let known = Known::of(&self.book, self.ties, &self.lost);
        let new: Vec<(TicketNumber, Named)> = self
            .ties
            .tickets
            .iter()
            .filter(|tie| known.reach_of(tie.number) == Err(Work::NotReadYet))
            .filter_map(|tie| Some((tie.number, Named::by(tie).ok()?)))
            .collect();
        if new.is_empty() {
            return Ok(());
        }
        let commits = new.iter().flat_map(|(_, named)| {
            let ends = [&named.base, &named.commit].into_iter();
            ends.chain(&named.landed)
        });
        let listed = Listed::up_to(&self.git(), commits)?;
        let history = listed.history().ok_or(GitFailed::NotAnAnswer)?;
        if history
            .id_length()
            .is_some_and(|length| !self.book.is_of(length))
        {
            self.book = Book::default();
        }
        let mut ends: HashSet<Ends> = self.book.reaches.iter().map(|reach| reach.ends).collect();
        let mut came_as_one = Vec::new();
        let mut asked_of_git = Vec::new();
        for (number, named) in &new {
            let Some(Found { reach, as_one }) = found_in(&history, named, &mut self.book.commits)
            else {
                self.lost.insert(*number);
                continue;
            };
            if !ends.insert(reach.ends) {
                continue;
            }
            if let Some(as_one) = as_one {
                came_as_one.push(reach);
                asked_of_git.push(as_one);
            } else {
                self.book.reaches.push(reach);
                self.is_new = true;
            }
        }
        let holds = self.git().what_landed_holds(&asked_of_git)?;
        let broken = holds.iter().filter(|holds| holds.is_none()).count();
        if broken > 0 {
            self.git_failed = Some(GitFailed::Compare(broken));
        }
        for (mut reach, holds) in came_as_one.into_iter().zip(holds) {
            reach.came = match (holds, reach.came) {
                (None, _) => continue,
                (Some(Holds::AllOfIt), CameToMain::InPart(landed)) => CameToMain::Squashed(landed),
                (Some(_), came) => came,
            };
            self.book.reaches.push(reach);
            self.is_new = true;
        }
        Ok(())
    }

    fn read_new_steps(&mut self, asked: &[TicketNumber]) -> Result<(), GitFailed> {
        let plan = self.planned(asked)?;
        if !plan.steps.is_empty() {
            let repository = Repository::at(self.store.top());
            let told = repository.can_tell_writers();
            told.map_err(|_| GitFailed::Ended)?;
        }
        let mut done = 0;
        for changes in plan.steps.chunks(STEPS_AT_ONCE) {
            if (self.watch.stop)() {
                return Err(GitRunError::Stopped.into());
            }
            let (lines, failures) = self.lines_of(changes);
            for (change, lines) in changes.iter().zip(lines) {
                if let Some(lines) = lines {
                    self.keep(change, &lines);
                }
            }
            for failure in failures {
                // Any other would end the next steps too.
                if !failure.is_of_one_part() {
                    return Err(failure);
                }
                self.git_failed = Some(failure);
            }
            done += changes.len();
            if self.kept_at.elapsed() >= self.keeping_took * READS_TIMES_AS_LONG {
                self.keeps_what_is_new();
            }
            (self.watch.progress)(Progress {
                read: plan.whole_after.partition_point(|after| *after <= done),
                of: plan.whole_after.len(),
            });
        }
        Ok(())
    }

    fn planned(&mut self, asked: &[TicketNumber]) -> Result<Plan, GitFailed> {
        let known = Known::of(&self.book, self.ties, &self.lost);
        let ties: Vec<&Tie> = asked.iter().filter_map(|one| self.ties.tie(*one)).collect();
        let is_kept = |step: &Step| self.book.steps.contains_key(step);
        let wanted: Vec<(TicketNumber, Vec<Step>)> = ties
            .iter()
            .filter_map(|tie| {
                let mut steps = known.steps_of(tie.number).ok()?;
                steps.retain(|step| !is_kept(step));
                Some((tie.number, steps))
            })
            .collect();
        let steps = wanted.iter().flat_map(|(_, steps)| steps);
        let commits = steps.flat_map(|step| [step.before, step.after]);
        let made = self.when_made(&commits.collect())?;
        let change = |step: &Step| {
            made.get(&step.after)?;
            Some(Change {
                step: *step,
                before: CommitId::new(self.book.commits.id(step.before))?,
                after: CommitId::new(self.book.commits.id(step.after))?,
                made: *made.get(&step.before)?,
            })
        };
        let mut plan = Plan::default();
        let mut planned = HashSet::new();
        for (number, steps) in wanted {
            if let Some(changes) = steps.iter().map(change).collect::<Option<Vec<_>>>() {
                let new = changes.into_iter().filter(|one| planned.insert(one.step));
                plan.steps.extend(new);
                plan.whole_after.push(plan.steps.len());
            } else {
                self.lost.insert(number);
            }
        }
        Ok(plan)
    }

    /// In seconds. A commit that Git lacks is not among them.
    fn when_made(
        &self,
        commits: &HashSet<CommitNumber>,
    ) -> Result<HashMap<CommitNumber, i64>, GitFailed> {
        if commits.is_empty() {
            return Ok(HashMap::new());
        }
        let ids = &self.book.commits;
        let numbers: HashMap<&str, CommitNumber> =
            commits.iter().map(|one| (ids.id(*one), *one)).collect();
        let asked: String = numbers.keys().flat_map(|id| [*id, "\n"]).collect();
        let args = [
            "rev-list",
            "--no-walk=unsorted",
            "--timestamp",
            "--ignore-missing",
            "--stdin",
        ];
        let printed = self.git().text(&args, &asked, MOST_OF_TIMES)?;
        let time_of = |line: &str| {
            let (seconds, id) = line.split_once(' ')?;
            Some((*numbers.get(id)?, seconds.parse().ok()?))
        };
        let made = printed.lines().map(time_of).collect::<Option<_>>();
        made.ok_or(GitFailed::NotAnAnswer)
    }

    /// Only the caller's thread may ask whether to stop, so the work is done beside it.
    fn lines_of(&self, changes: &[Change]) -> (Vec<Option<Lines>>, Vec<GitFailed>) {
        let is_stopped = AtomicBool::new(false);
        let git = SharedGit {
            folder: self.store.top(),
            stop: &|| is_stopped.load(Ordering::Relaxed),
            failures: Mutex::default(),
        };
        let lines = std::thread::scope(|scope| {
            let work = scope.spawn(|| git.lines_of(changes));
            while !work.is_finished() {
                if (self.watch.stop)() {
                    is_stopped.store(true, Ordering::Relaxed);
                }
                std::thread::sleep(ASKED_TO_STOP_EVERY);
            }
            work.join().unwrap_or_else(|panic| resume_unwind(panic))
        });
        let failures = git.failures.into_inner();
        (lines, failures.unwrap_or_else(PoisonError::into_inner))
    }

    fn keep(&mut self, change: &Change, lines: &Lines) {
        let commits = &mut self.book.commits;
        let mut replaced: Vec<(CommitNumber, u32)> = lines
            .replaced
            .iter()
            .map(|(commit, count)| (commits.number_of(commit.as_str()), *count))
            .collect();
        replaced.sort_unstable();
        let added = lines.added;
        let steps = &mut self.book.steps;
        steps.insert(change.step, StepLines { added, replaced });
        self.is_new = true;
    }

    fn keeps_what_is_new(&mut self) {
        if !std::mem::take(&mut self.is_new) {
            return;
        }
        let began = Instant::now();
        self.drop_what_no_ticket_has();
        if let Some(shelf) = &mut self.shelf {
            self.not_kept = shelf.keep(&self.book).err();
        }
        (self.kept_at, self.keeping_took) = (Instant::now(), began.elapsed());
    }

    fn drop_what_no_ticket_has(&mut self) {
        let known = Known::of(&self.book, self.ties, &self.lost);
        let (ends, steps) = known.in_use();
        self.book.keep_only(&ends, &steps);
    }
}

/// A new reach, and what Git has still to be asked of it.
struct Found {
    reach: Reach,
    as_one: Option<AsOne>,
}

/// `None` where Git lacks a commit that is needed. Every id that gets a number is one Git listed.
fn found_in(history: &History<'_>, named: &Named, commits: &mut Commits) -> Option<Found> {
    let base = history.place(&named.base)?;
    let commit = history.place(&named.commit)?;
    let landed = match &named.landed {
        Some(landed) => Some(history.place(landed)?),
        None => None,
    };
    let between = history.between(base, commit);
    // One with two parents merged a branch, which has the work by its own commits.
    let squashed = landed
        .filter(|landed| !between.is_empty() && !between.has(*landed))
        .and_then(|landed| match history.parents(landed) {
            [before] => Some((landed, *before)),
            _ => None,
        });
    let span = |before: Place, after: Place| {
        Some(Span {
            before: CommitId::new(history.id(before))?,
            after: CommitId::new(history.id(after))?,
        })
    };
    let own_from = match between.base {
        Base::Below => Some(base),
        Base::Aside => between.fork,
    };
    let as_one = squashed.zip(own_from).and_then(|((landed, before), from)| {
        Some(AsOne {
            own: span(from, commit)?,
            landed: span(before, landed)?,
        })
    });
    let mut number = |place: Place| commits.number_of(history.id(place));
    let ends = Ends {
        base: number(base),
        commit: number(commit),
        landed: landed.map(&mut number),
    };
    let came = match (squashed, between.base) {
        (Some((landed, before)), _) => {
            CameToMain::InPart(Written(number(landed), Some(number(before))))
        }
        (None, Base::Below) => CameToMain::Whole,
        (None, Base::Aside) => CameToMain::OneByOne,
    };
    let mut written = |place: Place| {
        let parent = history.parents(place).first();
        Written(number(place), parent.map(|parent| number(*parent)))
    };
    let reach = Reach {
        ends,
        chain: between.chain.into_iter().map(&mut written).collect(),
        beside: between.beside.into_iter().map(written).collect(),
        came,
    };
    Some(Found { reach, as_one })
}
