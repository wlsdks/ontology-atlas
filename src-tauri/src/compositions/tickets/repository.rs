//! One repository's tickets as they are known now. Fetches read what is held and ask Git a few questions;
//! what takes longer, and all that is written down of what Git said, is one look in the background.

use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use crate::agent_sessions::for_tickets::{AgentSeen, AgentStands};
use atlas_contract::Moment;
use hardened_git::ending_by;
use task_changes::Kept;
use work_tickets::{
    Addition, GitFacts, GitNow, GitSays, Landing, NEWEST, Removed, Ticket, TicketNumber,
    TicketStore, WorkPlace,
};

use super::agents::{AgentsSeen, AtWork, TalkNow};
use super::git_reads::{self, Changed, Made};
use super::held::{Held, Read};
use super::keeps_left::DAY_MS;
use super::kept_places::{KeptOne, KeptPlaces, mark_of};
use super::marks::{TicketMarks, git_mark};
use super::outside_scope::ties_read::TiesRead;
use super::over_time::rewrites_read::RewritesRead;
use super::reads::{Needs, Tops, now_ms};
use super::row::{AgentNow, TicketState, TicketsStamp};
use super::rule::AddedRule;

/// How long one look may ask Git; the tickets it did not come to are first in the next one.
const LONGEST_LOOK: Duration = Duration::from_mins(1);
/// Agents come and go with no trace in Git.
const LOOKS_AGAIN: Duration = Duration::from_secs(5);
/// How long the sessions last seen stand for those of now, where another reader has the list.
const SESSIONS_HOLD: Duration = Duration::from_secs(20);
/// Work whose branch is gone is looked for in main as long as this after its last word.
const LOOKED_FOR: i64 = 30 * DAY_MS;
/// The ended tickets that are listed.
pub(super) const ENDED_LISTED: i64 = 3 * DAY_MS;

type Between = (String, String);
type Says = Arc<HashMap<TicketNumber, GitSays>>;
type CommittedAt = Arc<HashMap<String, Option<Moment>>>;

#[derive(Default)]
pub(super) struct Repository {
    held: Mutex<Held>,
    /// Of the tickets that are not held.
    places: Mutex<KeptPlaces>,
    git: Mutex<Option<Arc<GitRead>>>,
    /// While the files of the tickets and of Git stand so.
    says: Mutex<Option<(u64, Says)>>,
    /// Of the newest commit of each ticket; `None` for one Git has cleared away.
    committed_at: Mutex<CommittedAt>,
    /// What each work changed, by its two commits.
    committed: Mutex<HashMap<Between, Arc<Vec<Changed>>>>,
    /// The commits of the opened work, by the same two.
    made: Mutex<Option<(Between, Arc<Vec<Made>>)>>,
    seen: Mutex<Seen>,
    is_looking: AtomicBool,
    /// Those a person removed since Atlas opened.
    pub(super) removed: Mutex<HashMap<TicketNumber, Removed>>,
    /// What the person's last press since Atlas opened added to the instruction files of each worktree, by its
    /// top folder.
    pub(super) rule_added: Mutex<HashMap<PathBuf, AddedRule>>,
    /// What the last questions about files that wait for a commit found.
    pub(super) uncommitted: Mutex<Kept>,
    pub(super) ties: Arc<TiesRead>,
    pub(super) rewrites: RewritesRead,
    /// What main took back, while it stands at these commits.
    taken_back: Mutex<Option<(TakenBackAt, Arc<HashSet<String>>)>>,
}

/// The newest commits of main, and since when they were looked through.
type TakenBackAt = (Vec<String>, i64, Vec<String>);

/// The commits told of one work.
const MOST_COMMITS: usize = 200;

/// What Git said while its files stood at `mark`.
pub(super) struct GitRead {
    mark: u64,
    pub(super) now: GitNow,
    /// With the newest commit and its time.
    pub(super) not_in_main: Vec<(String, String, Moment)>,
}

#[derive(Default)]
struct Seen {
    agents: Arc<AgentsSeen>,
    sessions_at: Option<Instant>,
    /// Moves with each answer of a look that is another than before.
    answers: u64,
    last: Option<(Instant, u64)>,
    looked: HashMap<TicketNumber, Looked>,
}

impl Seen {
    fn landing_unknown(&self) -> HashSet<TicketNumber> {
        let unknown = self.looked.iter().filter(|(_, it)| it.is_landing_unknown);
        unknown.map(|(number, _)| *number).collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Here {
    branch: Option<String>,
    start: Option<String>,
    /// The ticket's own branch stands in a worktree, this one or another.
    has_its_own: bool,
}

/// What was asked of one ticket already, so that it is asked once.
#[derive(Default, Clone)]
struct Looked {
    /// What stood in the ticket's folder when it was asked whether the work moved to another branch there.
    here: Option<Here>,
    tip: Option<String>,
    main_tips: Vec<String>,
    commit: Option<String>,
    /// Git could not tell whether main has that commit's work.
    is_landing_unknown: bool,
}

/// A poisoned lock holds what the reader that panicked had finished.
pub(super) fn locked<T>(held: &Mutex<T>) -> MutexGuard<'_, T> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The tickets and Git at one moment.
pub(super) struct Present {
    pub(super) numbers: Vec<TicketNumber>,
    /// The highest number first.
    pub(super) read: Vec<(TicketNumber, Read)>,
    left_older: Vec<Arc<Ticket>>,
    pub(super) git: Option<Arc<GitRead>>,
    pub(super) agents: Arc<AgentsSeen>,
    pub(super) stamp: TicketsStamp,
    /// The part of it that says whether a look finds something new.
    pub(super) of_files: u64,
    pub(super) is_still_reading: bool,
    says: Says,
    committed_at: CommittedAt,
    landing_unknown: HashSet<TicketNumber>,
}

/// Where one ticket stands.
pub(super) struct Stands {
    pub(super) state: TicketState,
    pub(super) at_work: AtWork,
    /// When its agent last committed or was at work, as far as that was seen.
    seen_work: Option<Moment>,
}

impl Stands {
    pub(super) const fn not_known() -> Self {
        Self {
            state: TicketState::NotKnown,
            at_work: AtWork {
                now: AgentNow::NotKnown,
                waiting_since: None,
                task: None,
                worked_at: None,
            },
            seen_work: None,
        }
    }

    /// When the agent of `ticket` last did something: wrote in it, committed, or was at work.
    pub(super) fn last_work(&self, ticket: &Ticket) -> Moment {
        let word = ticket.last_word();
        self.seen_work.map_or(word, |at| at.max(word))
    }
}

impl TicketState {
    pub(super) const fn is_open(self) -> bool {
        !matches!(self, Self::Merged | Self::Gone)
    }
}

impl Present {
    /// The ticket `number` as it is held, or from its file; `None` for one that is not there.
    pub(super) fn read_of(&self, store: &TicketStore, number: TicketNumber) -> Option<Read> {
        let held = self.read.iter().find(|(at, _)| *at == number);
        held.map_or_else(|| Read::of(store, number), |(_, read)| Some(read.clone()))
    }

    pub(super) fn tickets(&self) -> Vec<&Ticket> {
        let tickets = self.read.iter().filter_map(|(_, read)| read.ticket());
        tickets.map(AsRef::as_ref).collect()
    }

    /// Every ticket whose left lines may count among what is left again, those past the newest too.
    pub(super) fn that_may_have_left(&self) -> Vec<&Ticket> {
        let older = self.left_older.iter().map(AsRef::as_ref);
        self.tickets().into_iter().chain(older).collect()
    }

    pub(super) fn tops(&self, store: &TicketStore) -> Tops {
        let worktrees = self.git.iter().flat_map(|git| git.now.worktrees());
        Tops::of(store.top(), worktrees.map(|place| place.folder.clone()))
    }

    pub(super) fn git_says(&self, ticket: &Ticket) -> GitSays {
        let says = self.says.get(&ticket.number);
        says.copied().unwrap_or(GitSays::NotKnown)
    }

    /// The worktree the work stands in now.
    pub(super) fn worktree_of(&self, ticket: &Ticket) -> Option<&WorkPlace> {
        self.git.as_ref()?.now.worktree_of(ticket)
    }

    /// [`Self::worktree_of`], unless another ticket has it by now, and its agent.
    pub(super) fn own_worktree_of(&self, ticket: &Ticket) -> Option<&WorkPlace> {
        let is_followed = matches!(
            self.git_says(ticket),
            GitSays::Known {
                is_followed: true,
                ..
            }
        );
        self.worktree_of(ticket).filter(|_| is_followed)
    }

    /// The worktree whose files are the ticket's: the work is open, or goes on in the main branch itself,
    /// which has each of its commits at once.
    pub(super) fn goes_on_in(&self, ticket: &Ticket, stands: &Stands) -> Option<&WorkPlace> {
        if stands.state.is_open() {
            return self.worktree_of(ticket);
        }
        let place = self.own_worktree_of(ticket)?;
        let is_at_its_commit = ticket.commit.is_some() && place.start == ticket.commit;
        (ticket.closed.is_none() && is_at_its_commit).then_some(place)
    }

    pub(super) fn stands(&self, ticket: &Ticket, talks: &[TalkNow]) -> Stands {
        let says = self.git_says(ticket);
        let folder = self.own_worktree_of(ticket);
        let folder = folder.map(|place| place.folder.as_path());
        let mut at_work = self.agents.at_work(folder, talks);
        if self.git.is_none() {
            at_work.now = AgentNow::NotKnown;
        }
        let mut state = work_tickets::state(ticket, says, at_work.now.into());
        // Its agent is done, so all that is left to say is whether it waits for its merge.
        if state == work_tickets::TicketState::AtRest
            && ticket.closed.is_some()
            && self.landing_unknown.contains(&ticket.number)
        {
            state = work_tickets::TicketState::NotKnown;
        }
        let commit = ticket.commit.as_ref();
        let committed_at = commit.and_then(|commit| *self.committed_at.get(commit)?);
        // What an agent does there after its report is no work on this ticket.
        let worked_at = at_work.worked_at.filter(|_| ticket.closed.is_none());
        Stands {
            state: state.into(),
            seen_work: committed_at.max(worked_at),
            at_work,
        }
    }
}

/// Every ticket without a landing on record, and the newest one of each of their branches, which says whether
/// the branch still follows them.
fn asked_of_git<'a>(tickets: &[&'a Ticket]) -> Vec<&'a Ticket> {
    let mut newest: HashMap<&str, &Ticket> = HashMap::new();
    for ticket in tickets {
        if let Some(branch) = ticket.branch.as_deref() {
            let one = newest.entry(branch).or_insert(ticket);
            if (ticket.began, ticket.number) > (one.began, one.number) {
                *one = ticket;
            }
        }
    }
    let is_asked = |ticket: &&Ticket| {
        let follows = ticket.branch.as_deref().and_then(|name| newest.get(name));
        ticket.landed.is_none() || follows.is_some_and(|one| one.number == ticket.number)
    };
    let taken = tickets.iter().copied().filter(|ticket| ticket.is_taken());
    taken.filter(is_asked).collect()
}

impl Repository {
    pub(super) fn stamp(
        &self,
        store: &TicketStore,
        talks: &[TalkNow],
    ) -> std::io::Result<(TicketsStamp, u64)> {
        let marks = locked(&self.held).marks(store)?;
        Ok(self.stamp_of(&marks, git_mark(store.shared()), talks))
    }

    /// The stamp, and the part of it that says whether a look finds something new.
    fn stamp_of(&self, marks: &TicketMarks, git: u64, talks: &[TalkNow]) -> (TicketsStamp, u64) {
        let mut hasher = DefaultHasher::new();
        marks.add_to(&mut hasher);
        git.hash(&mut hasher);
        let of_files = hasher.finish();
        locked(&self.seen).answers.hash(&mut hasher);
        talks.hash(&mut hasher);
        (TicketsStamp(format!("{:016x}", hasher.finish())), of_files)
    }

    pub(super) fn present(
        &self,
        store: &TicketStore,
        talks: &[TalkNow],
    ) -> std::io::Result<Present> {
        // Before the reads: what changes during them gives another stamp.
        let git_mark = git_mark(store.shared());
        let (marks, (stamp, of_files), read, left_older, is_still_reading) = {
            let mut held = locked(&self.held);
            let marks = held.marks(store)?;
            let stamp = self.stamp_of(&marks, git_mark, talks);
            held.follow(store, &marks, now_ms());
            let is_still_reading = held.is_still_reading(&marks.numbers);
            (marks, stamp, held.all(), held.left(), is_still_reading)
        };
        let git = self.git_at(store, git_mark);
        let (agents, landing_unknown) = {
            let seen = locked(&self.seen);
            (Arc::clone(&seen.agents), seen.landing_unknown())
        };
        let mut present = Present {
            numbers: marks.numbers,
            read,
            left_older,
            git,
            agents,
            stamp,
            of_files,
            is_still_reading,
            says: Says::default(),
            committed_at: CommittedAt::default(),
            landing_unknown,
        };
        if let Some(git) = &present.git {
            let tickets = present.tickets();
            let says = self.says_of(&git.now, &tickets, of_files);
            let committed_at = self.committed_at_of(store.top(), &tickets);
            (present.says, present.committed_at) = (says, committed_at);
        }
        Ok(present)
    }

    fn says_of(&self, now: &GitNow, tickets: &[&Ticket], of_files: u64) -> Says {
        let mut held = locked(&self.says);
        if let Some((_, says)) = held.as_ref().filter(|(at, _)| *at == of_files) {
            return Arc::clone(says);
        }
        let asked = asked_of_git(tickets);
        let says = now.says(&asked);
        let is_whole = !says.contains(&GitSays::NotKnown);
        let says = asked.iter().map(|ticket| ticket.number).zip(says);
        let says: Says = Arc::new(says.collect());
        // Git that gave no answer in time is asked again.
        *held = is_whole.then(|| (of_files, Arc::clone(&says)));
        says
    }

    /// When the newest commit of each of `tickets` was made. Git is asked of all at once, and once of each.
    fn committed_at_of(&self, top: &Path, tickets: &[&Ticket]) -> CommittedAt {
        let commits = tickets.iter().filter_map(|ticket| ticket.commit.as_deref());
        let commits: HashSet<&str> = commits.collect();
        let mut held = locked(&self.committed_at);
        let new = commits.iter().copied().filter(|it| !held.contains_key(*it));
        let new: Vec<&str> = new.collect();
        if !new.is_empty()
            && let Some(read) = git_reads::all_committed_at(top, &new)
        {
            let known = held.iter().filter(|(it, _)| commits.contains(it.as_str()));
            let known = known.map(|(it, at)| (it.clone(), *at));
            let new = new
                .iter()
                .map(|it| ((*it).to_string(), read.get(*it).copied()));
            *held = Arc::new(known.chain(new).collect());
        }
        Arc::clone(&held)
    }

    /// What Git said while its files stood as they do. Held for the read, so that two questions make one.
    fn git_at(&self, store: &TicketStore, mark: u64) -> Option<Arc<GitRead>> {
        let mut held = locked(&self.git);
        if let Some(read) = held.as_ref().filter(|read| read.mark == mark) {
            return Some(Arc::clone(read));
        }
        *held = None;
        let now = GitNow::of(store).ok()?;
        let read = Arc::new(GitRead {
            mark,
            not_in_main: git_reads::not_in_main(store.top(), now.main_tips()),
            now,
        });
        *held = Some(Arc::clone(&read));
        Some(read)
    }

    /// What the work changed as far as that was read. It asks nothing of Git.
    pub(super) fn committed_of(&self, ticket: &Ticket) -> Option<Arc<Vec<Changed>>> {
        let between = (ticket.base.clone()?, ticket.commit.clone()?);
        locked(&self.committed).get(&between).map(Arc::clone)
    }

    pub(super) fn committed_between(
        &self,
        top: &Path,
        base: &str,
        commit: &str,
    ) -> Option<Arc<Vec<Changed>>> {
        let between = (base.to_string(), commit.to_string());
        if let Some(known) = locked(&self.committed).get(&between) {
            return Some(Arc::clone(known));
        }
        let read = Arc::new(git_reads::committed(top, base, commit)?);
        locked(&self.committed).insert(between, Arc::clone(&read));
        Some(read)
    }

    /// Those of `landed` that main took back again since `since`, in seconds; none where Git does not tell.
    pub(super) fn taken_back(
        &self,
        top: &Path,
        tips: &[String],
        since: i64,
        landed: Vec<String>,
    ) -> Arc<HashSet<String>> {
        let at = (tips.to_vec(), since, landed);
        if let Some((of, known)) = locked(&self.taken_back).as_ref()
            && *of == at
        {
            return Arc::clone(known);
        }
        let Some(read) = git_reads::taken_back(top, tips, since, &at.2) else {
            return Arc::default();
        };
        let read = Arc::new(read);
        *locked(&self.taken_back) = Some((at, Arc::clone(&read)));
        read
    }

    /// The commits between the two, read again only for another two.
    pub(super) fn made_between(
        &self,
        top: &Path,
        base: &str,
        commit: &str,
    ) -> Option<Arc<Vec<Made>>> {
        let between = (base.to_string(), commit.to_string());
        if let Some((of, known)) = locked(&self.made).as_ref()
            && *of == between
        {
            return Some(Arc::clone(known));
        }
        let read = Arc::new(git_reads::made_between(top, base, commit, MOST_COMMITS)?);
        *locked(&self.made) = Some((between, Arc::clone(&read)));
        Some(read)
    }

    /// What a ticket that is not held says of the parts it is about, read from its file only once while that
    /// stands as it does. `None` for one that is not there.
    pub(super) fn places_of(&self, store: &TicketStore, number: TicketNumber) -> Option<KeptOne> {
        let mark = mark_of(store, number)?;
        if let Some(kept) = locked(&self.places).get(number, mark) {
            return Some(kept);
        }
        let one = KeptOne::of(mark, &Read::of(store, number)?);
        locked(&self.places).keep(number, one.clone());
        Some(one)
    }

    /// Lets go of what is kept of tickets that are gone.
    pub(super) fn keeps_places_of(&self, numbers: &[TicketNumber]) {
        locked(&self.places).follow(numbers);
    }

    /// Whether a look is due: something moved since the last one, or its agents may have.
    pub(super) fn is_due(&self, of_files: u64) -> bool {
        let last = locked(&self.seen).last;
        last.is_none_or(|(at, before)| before != of_files || at.elapsed() >= LOOKS_AGAIN)
    }

    /// `None` while another look goes on.
    pub(super) fn begins_to_look(self: &Arc<Self>) -> Option<Looking> {
        let is_first = !self.is_looking.swap(true, Ordering::SeqCst);
        is_first.then(|| Looking(Arc::clone(self)))
    }
}

/// One look goes on, and it is over when this is dropped.
pub(super) struct Looking(Arc<Repository>);

impl Drop for Looking {
    fn drop(&mut self) {
        self.0.is_looking.store(false, Ordering::SeqCst);
    }
}

impl Looking {
    /// Asks Git and the computer what is not known yet, writes into each ticket what Git said of it, and
    /// reads what each work changed.
    pub(super) fn look(&self, store: &TicketStore, needs: &Needs) {
        let repository = &*self.0;
        let until = Instant::now() + LONGEST_LOOK;
        ending_by(Some(until), || {
            let Ok((_, of_files)) = repository.stamp(store, &[]) else {
                return;
            };
            let is_moved = {
                let mut seen = locked(&repository.seen);
                let before = seen.last.replace((Instant::now(), of_files));
                before.is_none_or(|(_, before)| before != of_files)
            };
            if is_moved && let Ok(present) = repository.present(store, &[]) {
                self.see_work(store, &present, until);
                self.read_older(store, &present);
            }
            self.see_agents(store, needs, is_moved);
            if Instant::now() >= until {
                locked(&repository.seen).last = None;
            }
        });
    }

    fn answered(&self) {
        locked(&self.0.seen).answers += 1;
    }

    fn read_older(&self, store: &TicketStore, present: &Present) {
        if !present.is_still_reading {
            return;
        }
        // From the lowest on: a search that reads them meanwhile comes from the other end.
        let now_ms = now_ms();
        let older = present.numbers.iter().skip(NEWEST).rev();
        let held = older.filter_map(|number| {
            let is_held = self.0.places_of(store, *number)?.is_held(now_ms);
            is_held.then(|| Some((*number, Read::of(store, *number)?)))?
        });
        let read = held.collect();
        locked(&self.0.held).read_older(&present.numbers, read);
        self.answered();
    }

    fn see_agents(&self, store: &TicketStore, needs: &Needs, is_moved: bool) {
        let sessions = (needs.sessions)(store.top());
        let tasks = is_moved.then(|| (needs.tasks)(store.top()));
        let mut seen = locked(&self.0.seen);
        let mut now = AgentsSeen::clone(&seen.agents);
        if let Some(tasks) = tasks {
            now.tasks = tasks;
        }
        if let Some(sessions) = sessions {
            seen.sessions_at = Some(Instant::now());
            now.follow(in_one_order(sessions), Moment::at_epoch_ms(now_ms()));
        } else if seen
            .sessions_at
            .is_none_or(|at| at.elapsed() >= SESSIONS_HOLD)
        {
            now.sessions = None;
        }
        if now != *seen.agents {
            seen.agents = Arc::new(now);
            seen.answers += 1;
        }
    }

    fn see_work(&self, store: &TicketStore, present: &Present, until: Instant) {
        let Some(git) = &present.git else {
            return;
        };
        let now_ms = now_ms();
        let mut tickets: Vec<&Ticket> = present.tickets();
        tickets.retain(|ticket| ticket.is_taken());
        let mut looked = locked(&self.0.seen).looked.clone();
        looked.retain(|number, _| tickets.iter().any(|ticket| ticket.number == *number));
        // Those never come to are first.
        tickets.sort_by_key(|ticket| looked.contains_key(&ticket.number));
        let mut between: Vec<Between> = Vec::new();
        for ticket in tickets {
            // The next look follows the branch it went to. A folder that stands as it did has the same
            // answer, which takes several runs of Git where the ticket's own branch stands in none.
            let here = stands_in_its_folder(&git.now, ticket);
            let before = looked.get(&ticket.number).and_then(|it| it.here.as_ref());
            if before != Some(&here)
                && Instant::now() < until
                && let Some(place) = store.moved_to(&git.now, ticket)
            {
                write(store, ticket, Addition::Place(place));
                looked.remove(&ticket.number);
                continue;
            }
            let mut known = ticket.clone();
            // On a branch main has already, the main branch too, the work goes on until its agent closes it:
            // what is made there later is no work of this ticket.
            let may_go_on = ticket.landed.is_none()
                || (ticket.closed.is_none() && present.own_worktree_of(ticket).is_some());
            if may_go_on && Instant::now() < until {
                let before = looked.remove(&ticket.number).unwrap_or_default();
                let (facts, now) = work_of(store, present, &git.now, ticket, before, now_ms);
                if facts != GitFacts::default() {
                    known.base = facts.base.clone().or(known.base);
                    if facts.commit.is_some() {
                        known.commit.clone_from(&facts.commit);
                        known.landed = None;
                    }
                    known.landed = facts.landed.clone().or(known.landed);
                    write(store, ticket, Addition::Git(facts));
                }
                let here = Some(here);
                looked.insert(ticket.number, Looked { here, ..now });
            }
            let landed_at = known.landed.as_ref().and_then(|landed| landed.at);
            let ended_long_ago = landed_at.is_some_and(|at| at.epoch_ms() < now_ms - ENDED_LISTED);
            if let (Some(base), Some(commit), false) = (known.base, known.commit, ended_long_ago) {
                between.push((base, commit));
            }
        }
        let is_told_otherwise = {
            let mut seen = locked(&self.0.seen);
            let before = seen.landing_unknown();
            seen.looked = looked;
            before != seen.landing_unknown()
        };
        if is_told_otherwise {
            self.answered();
        }
        locked(&self.0.committed).retain(|one, _| between.contains(one));
        for (base, commit) in between {
            let is_known = locked(&self.0.committed).contains_key(&(base.clone(), commit.clone()));
            if !is_known
                && self
                    .0
                    .committed_between(store.top(), &base, &commit)
                    .is_some()
            {
                self.answered();
            }
        }
    }
}

/// The branch that is checked out in the folder of `ticket`, and where it stands.
fn stands_in_its_folder(now: &GitNow, ticket: &Ticket) -> Here {
    let place = ticket.folder.as_deref().and_then(|folder| {
        let mut worktrees = now.worktrees().iter();
        worktrees.find(|place| confined_files::is_same_folder(&place.folder, folder))
    });
    Here {
        branch: place.and_then(|place| place.branch.clone()),
        start: place.and_then(|place| place.start.clone()),
        has_its_own: now.worktree_of(ticket).is_some(),
    }
}

fn write(store: &TicketStore, ticket: &Ticket, seen: Addition) {
    if let Err(error) = store.add(ticket.number, &[seen]) {
        log::warn!("what Git said of a ticket was not written: {error}");
    }
}

/// The list of sessions has no order of its own, and another one is no change.
fn in_one_order(mut sessions: Vec<AgentSeen>) -> Vec<AgentSeen> {
    let how = |stands: AgentStands| match stands {
        AgentStands::WaitsForThePerson => 0,
        AgentStands::Works => 1,
        AgentStands::Rests => 2,
        AgentStands::NotTold => 3,
    };
    sessions.sort_by(|one, other| {
        let order = |it: &AgentSeen| (how(it.stands), it.worked_at);
        let by_place = one.worktree.cmp(&other.worktree);
        by_place.then_with(|| order(one).cmp(&order(other)))
    });
    sessions
}

/// What Git says of one ticket that is not written in it yet, and what was asked for that.
fn work_of(
    store: &TicketStore,
    present: &Present,
    now: &GitNow,
    ticket: &Ticket,
    before: Looked,
    now_ms: i64,
) -> (GitFacts, Looked) {
    let mut facts = GitFacts::default();
    let mut known = ticket.clone();
    let says = present.git_says(ticket);
    let is_its_own = matches!(
        says,
        GitSays::Known {
            is_followed: true,
            ..
        }
    );
    let tip = now
        .worktree_of(ticket)
        .and_then(|place| place.start.clone());
    // On a branch another ticket follows, the newest commits are that one's.
    if is_its_own && (tip.is_none() || tip != before.tip) {
        let made = now.newest_made(ticket).ok().flatten();
        if made.is_some() && made != ticket.commit {
            facts.commit.clone_from(&made);
            known.commit = made;
        }
    }
    let is_as_written = ticket.landed.is_some() && facts.commit.is_none();
    let Some(commit) = known.commit.clone().filter(|_| !is_as_written) else {
        let looked = Looked { tip, ..before };
        return (facts, looked);
    };
    let is_new = before.commit.as_ref() != Some(&commit);
    let is_there = matches!(says, GitSays::Known { is_there: true, .. });
    let is_looked_for = is_there || ticket.last_word().epoch_ms() >= now_ms - LOOKED_FOR;
    let mut is_landing_unknown = before.is_landing_unknown && !is_new;
    if is_looked_for && (is_new || before.main_tips != now.main_tips()) {
        // The tips of before say nothing of another commit, nor where Git could not tell.
        let seen = if is_new || is_landing_unknown {
            &[][..]
        } else {
            &before.main_tips[..]
        };
        match now.landed(&known, seen) {
            Ok(landing) => {
                is_landing_unknown = landing == Landing::NotKnown;
                facts.landed = landing.known();
            }
            // Asked again.
            Err(_) => return (facts, before),
        }
    }
    if ticket.base.is_none() || facts.commit.is_some() {
        facts.base = base_of(store.top(), &known, facts.landed.as_ref(), now);
        if facts.base == ticket.base {
            facts.base = None;
        }
    }
    let looked = Looked {
        here: None,
        tip,
        main_tips: now.main_tips().to_vec(),
        commit: Some(commit),
        is_landing_unknown,
    };
    (facts, looked)
}

pub(super) fn base_of(
    top: &Path,
    ticket: &Ticket,
    landed: Option<&work_tickets::Landed>,
    now: &GitNow,
) -> Option<String> {
    match landed {
        Some(landed) => git_reads::base_before(top, ticket, landed),
        None => base_at(top, ticket, ticket.commit.as_deref()?, now),
    }
}

/// Where what the work of `ticket` changed up to `commit` is counted from, as long as main has it not.
pub(super) fn base_at(top: &Path, ticket: &Ticket, commit: &str, now: &GitNow) -> Option<String> {
    git_reads::base_of(top, ticket.start.as_deref(), commit, now.main_tips())
}

impl From<AgentNow> for work_tickets::AgentNow {
    fn from(now: AgentNow) -> Self {
        match now {
            AgentNow::Works => Self::Works,
            AgentNow::WaitsForYou => Self::WaitsForYou,
            AgentNow::NobodySeen => Self::NobodySeen,
            AgentNow::NotKnown => Self::NotKnown,
        }
    }
}

impl From<work_tickets::TicketState> for TicketState {
    fn from(state: work_tickets::TicketState) -> Self {
        use work_tickets::TicketState as Of;
        match state {
            Of::NotTaken => Self::NotTaken,
            Of::NotBegun => Self::NotBegun,
            Of::Working => Self::Working,
            Of::WaitsForYou => Self::WaitsForYou,
            Of::AtRest => Self::AtRest,
            Of::Merged => Self::Merged,
            Of::Gone => Self::Gone,
            Of::NotKnown => Self::NotKnown,
        }
    }
}
