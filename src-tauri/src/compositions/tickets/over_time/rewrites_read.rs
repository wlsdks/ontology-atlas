//! Which ticket replaced whose lines, as far as that is kept. Git takes seconds for what is not, so one read for
//! all who ask runs in the background, and ends once nobody asks any more.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use ticket_ties::{NotRead, Rewrite, Rewrites, Tie, Ties, Watch, Work};
use work_tickets::{TicketNumber, TicketStore};

use crate::compositions::tickets::reads::{Asked, Reads};
use crate::compositions::tickets::repository::{Repository, locked};

/// A page that waits asks again well within it.
const GOES_ON_FOR: Duration = Duration::from_secs(10);
/// What Git did not tell is not asked for again sooner.
const RESTS_FOR: Duration = Duration::from_secs(10);

/// So few that a page somebody turns to meanwhile is read soon.
const READS_AT_ONCE: usize = 100;

/// The tickets and Git as they stood when a question was asked.
type Mark = u64;

#[derive(Default)]
pub(crate) struct RewritesRead(Mutex<Now>);

#[derive(Default)]
struct Now {
    is_going_on: bool,
    asked_at: Option<Instant>,
    /// What no read has begun with yet, in the order it is read.
    wanted: Vec<TicketNumber>,
    failed_at: Option<Instant>,
    /// The tickets of which Git lacked a commit when it was asked last.
    gone: HashMap<TicketNumber, Gone>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Gone {
    named: Named,
    /// A fetch may bring the commits, so Git is asked again once something moved.
    looked_at: Mark,
}

/// The commits a ticket names: its base, its newest one and the one it landed as.
type Named = [Option<String>; 3];

fn named(tie: &Tie) -> Named {
    let landed = tie.landed.as_ref().map(|landed| landed.commit.clone());
    [tie.base.clone(), tie.commit.clone(), landed]
}

/// The tickets a page needs, in the order it needs them.
pub(crate) struct AskedAbout<'a> {
    pub(crate) page: &'a [TicketNumber],
    /// Later ones, which may have rewritten those of the page.
    pub(crate) later: &'a [TicketNumber],
}

/// What is known by now.
pub(crate) struct KnownRewrites {
    /// Of every ticket that was read for its ties.
    pub(crate) work: HashMap<TicketNumber, Work>,
    /// What each ticket is known to have replaced, of any other one.
    pub(crate) rewrites: Vec<Rewrite>,
    pub(crate) missing: Missing,
}

impl KnownRewrites {
    /// Whether it is not known yet whose lines the ticket rewrote.
    pub(crate) fn lacks(&self, number: TicketNumber) -> bool {
        self.work.get(&number) == Some(&Work::NotReadYet)
    }
}

/// What becomes of what is not known yet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Missing {
    /// The next question may be told more.
    IsRead,
    /// Git just failed to tell it, and is left alone for a while.
    Rests,
}

impl Now {
    /// The kept file does not say that Git lacks a commit.
    fn tells_of_the_gone(&mut self, ties: &Ties, work: &mut HashMap<TicketNumber, Work>) {
        self.gone.retain(|number, gone| {
            let is_as_it_was = ties
                .tie(*number)
                .is_some_and(|tie| named(tie) == gone.named);
            is_as_it_was && work.get(number) == Some(&Work::NotReadYet)
        });
        work.extend(self.gone.keys().map(|number| (*number, Work::NotInGit)));
    }

    fn is_resting(&self) -> bool {
        self.failed_at.is_some_and(|at| at.elapsed() < RESTS_FOR)
    }

    fn fails(&mut self) {
        self.failed_at = Some(Instant::now());
        self.wanted.clear();
    }

    /// Before all that others want, as somebody waits for it now.
    fn wants(&mut self, mut first: Vec<TicketNumber>) {
        let named: HashSet<TicketNumber> = first.iter().copied().collect();
        self.wanted.retain(|number| !named.contains(number));
        first.append(&mut self.wanted);
        self.wanted = first;
    }

    fn next_to_read(&mut self) -> Vec<TicketNumber> {
        let most = self.wanted.len().min(READS_AT_ONCE);
        self.wanted.drain(..most).collect()
    }
}

impl RewritesRead {
    fn is_asked_for(&self) -> bool {
        let asked_at = locked(&self.0).asked_at;
        asked_at.is_some_and(|at| at.elapsed() < GOES_ON_FOR)
    }
}

/// A read goes on, and it is over when this is dropped.
struct OneRead {
    repository: Arc<Repository>,
    began_at: Mark,
}

impl OneRead {
    /// What is asked for meanwhile is read after it.
    fn reads(&self, store: &TicketStore, ties: &Ties, cache: &Path) {
        let (now, tickets) = (&self.repository.rewrites.0, &self.repository.ties);
        let watch = Watch {
            stop: &|| tickets.has_left() || !self.repository.rewrites.is_asked_for(),
            progress: &|_| {},
        };
        loop {
            let asked = locked(now).next_to_read();
            if asked.is_empty() {
                return;
            }
            match ticket_ties::read_rewrites(store, ties, cache, &asked, &watch) {
                Ok(told) => self.learns(&told, ties),
                Err(NotRead::Stopped) => return,
                Err(error @ NotRead::NotListed(_)) => {
                    log::warn!("the rewritten lines of the tickets were not read: {error}");
                    return locked(now).fails();
                }
            }
        }
    }

    fn learns(&self, told: &Rewrites, ties: &Ties) {
        let mut now = locked(&self.repository.rewrites.0);
        let gone = told.tickets.iter().filter(|one| one.work == Work::NotInGit);
        for one in gone {
            if let Some(tie) = ties.tie(one.number) {
                let gone = Gone {
                    named: named(tie),
                    looked_at: self.began_at,
                };
                now.gone.insert(one.number, gone);
            }
        }
        if let Some(error) = &told.git_failed {
            log::warn!("Git did not tell which lines the tickets replaced: {error}");
        }
        if let Some(error) = &told.not_kept {
            log::warn!("the rewritten lines of the tickets were not kept: {error}");
        }
        if told.not_read_yet() > 0 || told.not_kept.is_some() {
            now.fails();
        }
    }
}

impl Drop for OneRead {
    fn drop(&mut self) {
        locked(&self.repository.rewrites.0).is_going_on = false;
    }
}

impl Reads {
    /// What is kept of all tickets, which never waits for Git. What is missing of those `asked_about` is read in the
    /// background, and a later question tells it.
    pub(in crate::compositions::tickets) fn rewrites(
        &self,
        asked: &Asked,
        ties: &Arc<Ties>,
        now_at: Mark,
        asked_about: &AskedAbout<'_>,
    ) -> KnownRewrites {
        let Some(cache) = (self.needs.cache)() else {
            return KnownRewrites {
                work: HashMap::new(),
                rewrites: Vec::new(),
                missing: Missing::Rests,
            };
        };
        let all: Vec<TicketNumber> = ties.tickets.iter().map(|tie| tie.number).collect();
        let kept = ticket_ties::kept_rewrites(&asked.store, ties, &cache, &all);
        let work = kept.tickets.iter().map(|told| (told.number, told.work));
        let mut known = KnownRewrites {
            work: work.collect(),
            rewrites: kept.rewrites,
            missing: Missing::IsRead,
        };
        {
            let mut now = locked(&asked.repository.rewrites.0);
            now.tells_of_the_gone(ties, &mut known.work);
            now.asked_at = Some(Instant::now());
            if now.is_resting() {
                known.missing = Missing::Rests;
                return known;
            }
            let is_wanted = |number: &&TicketNumber| match now.gone.get(number) {
                Some(gone) => gone.looked_at != now_at,
                None => known.lacks(**number),
            };
            let needed = asked_about.page.iter().chain(asked_about.later);
            let wanted = needed.filter(is_wanted).copied().collect();
            now.wants(wanted);
            if now.wanted.is_empty() || now.is_going_on {
                return known;
            }
            now.is_going_on = true;
        }
        let read = OneRead {
            repository: Arc::clone(&asked.repository),
            began_at: now_at,
        };
        let (store, ties) = (asked.store.clone(), Arc::clone(ties));
        (self.needs.later)(Box::new(move || {
            read.reads(&store, &ties, &cache);
            if read.repository.ties.has_left()
                && let Err(error) = ticket_ties::forget(&cache, store.shared())
            {
                log::warn!("what was read of the tickets was not deleted: {error}");
            }
        }));
        known
    }
}

#[cfg(test)]
#[path = "rewrites_read_tests.rs"]
mod tests;
