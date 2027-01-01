//! One read of a repository's tickets for all who ask meanwhile. The first one of many takes seconds, so it
//! runs in the background and nobody waits for its end.

use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

use ticket_ties::{GitFailed, NotRead, Progress, Ties, Watch};
use work_tickets::TicketStore;

use crate::compositions::tickets::reads::{Asked, Reads};
use crate::compositions::tickets::repository::locked;
use crate::compositions::tickets::row::TicketsUnread;

/// A read of tens of thousands of kept tickets ends within it, on a busy computer too.
const WAITS: Duration = Duration::from_secs(1);
/// A read that ended with nobody there is of use to the page that asks again, and to no later one.
const HOLDS: Duration = Duration::from_secs(10);

type Ended = Result<Arc<Ties>, TicketsUnread>;

/// The tickets and Git as they stood when a question was asked.
type Mark = u64;

#[derive(Default)]
pub(crate) struct TiesRead {
    now: Mutex<Now>,
    ended: Condvar,
}

#[derive(Default)]
struct Now {
    going_on: Option<(Progress, Began)>,
    last: Option<Last>,
    waiting: usize,
    /// The read that ended last began before the tickets moved, so the next one begins again.
    is_behind: bool,
    /// The app's list has the repository no more: nothing that is read of it is kept.
    has_left: bool,
}

#[derive(Debug, Clone, Copy)]
struct Began {
    at: Mark,
    /// In place of one that the tickets had moved on from. What moved during this one too waits for the next
    /// stamp, else a repository in which something always moves would never be told.
    is_again: bool,
}

struct Last {
    ended_at: Instant,
    began: Began,
    ended: Ended,
}

impl Began {
    fn is_of(self, now: Mark) -> bool {
        self.at == now || self.is_again
    }
}

/// Why no ties are told.
pub(crate) enum NotYet {
    Reading(Progress),
    Unread(TicketsUnread),
}

const NOTHING_YET: Progress = Progress { read: 0, of: 0 };

impl TiesRead {
    /// From now on, and for a read that goes on, nothing of it is kept.
    pub(in crate::compositions::tickets) fn leaves(&self) {
        locked(&self.now).has_left = true;
    }

    pub(in crate::compositions::tickets) fn has_left(&self) -> bool {
        locked(&self.now).has_left
    }

    /// Joins who waits. `None` where a read goes on, or has just ended.
    fn joins(self: &Arc<Self>, now_at: Mark) -> Option<OneRead> {
        let mut now = locked(&self.now);
        now.waiting += 1;
        let last = now.last.take();
        let last = last.filter(|last| last.ended_at.elapsed() < HOLDS);
        let is_behind = now.is_behind || last.as_ref().is_some_and(|it| !it.began.is_of(now_at));
        now.last = last.filter(|last| last.began.is_of(now_at));
        if now.going_on.is_some() || now.last.is_some() {
            return None;
        }
        now.is_behind = false;
        let began = Began {
            at: now_at,
            is_again: is_behind,
        };
        now.going_on = Some((NOTHING_YET, began));
        Some(OneRead(Arc::clone(self)))
    }

    fn waits(&self, now_at: Mark) -> Result<Arc<Ties>, NotYet> {
        let is_going_on = |now: &mut Now| now.going_on.is_some();
        let waited = self
            .ended
            .wait_timeout_while(locked(&self.now), WAITS, is_going_on);
        let (mut now, _) = waited.unwrap_or_else(PoisonError::into_inner);
        now.waiting -= 1;
        if let Some((progress, _)) = now.going_on {
            return Err(NotYet::Reading(progress));
        }
        let told = match &now.last {
            Some(last) if !last.began.is_of(now_at) => {
                now.is_behind = true;
                Err(NotYet::Reading(NOTHING_YET))
            }
            Some(last) => last.ended.clone().map_err(NotYet::Unread),
            None if now.is_behind => Err(NotYet::Reading(NOTHING_YET)),
            None => Err(NotYet::Unread(TicketsUnread::Unreadable)),
        };
        // Tens of thousands of tickets stay in memory for nobody.
        if now.waiting == 0 {
            now.last = None;
        }
        told
    }
}

/// A read goes on, and it is over when this is dropped.
struct OneRead(Arc<TiesRead>);

impl OneRead {
    fn reads(&self, store: &TicketStore, cache: &std::path::Path) {
        let progress = |progress| {
            if let Some((now, _)) = &mut locked(&self.0.now).going_on {
                *now = progress;
            }
        };
        let watch = Watch {
            // Leaving the page does not stop it, and the end of the app does.
            stop: &|| false,
            progress: &progress,
        };
        let ended = ticket_ties::read(store, cache, &watch);
        let ended = ended.map(Arc::new).map_err(|error| {
            log::warn!("the changes of the tickets were not read: {error}");
            match error {
                NotRead::Stopped | NotRead::NotListed(_) => TicketsUnread::Unreadable,
            }
        });
        let ended = ended.and_then(|ties| match &ties.git_failed {
            // These alone are untold, and the answer says of how many.
            Some(error @ GitFailed::Compare(_)) => {
                log::warn!("{error}");
                Ok(ties)
            }
            // Git told nothing at all, and that is no news of the tickets.
            Some(error) => {
                log::warn!("Git did not tell what the tickets changed: {error}");
                Err(TicketsUnread::Unreadable)
            }
            None => Ok(ties),
        });
        if let Ok(ties) = &ended
            && let Some(error) = &ties.not_kept
        {
            log::warn!("the changes of the tickets were not kept: {error}");
        }
        let mut now = locked(&self.0.now);
        now.last = now.going_on.map(|(_, began)| Last {
            ended_at: Instant::now(),
            began,
            ended,
        });
    }
}

impl Drop for OneRead {
    fn drop(&mut self) {
        locked(&self.0.now).going_on = None;
        self.0.ended.notify_all();
    }
}

impl Reads {
    pub(in crate::compositions::tickets) fn ties(
        &self,
        asked: &Asked,
        now_at: Mark,
    ) -> Result<Arc<Ties>, NotYet> {
        let Some(cache) = (self.needs.cache)() else {
            return Err(NotYet::Unread(TicketsUnread::Unreadable));
        };
        let ties = &asked.repository.ties;
        if locked(&ties.now).has_left {
            // A page that still shows a folder off the list has nothing kept anew.
            if !(self.needs.is_listed)(asked.store.top()) {
                return Err(NotYet::Unread(TicketsUnread::NotGranted));
            }
            let mut now = locked(&ties.now);
            // Its file is gone, so the next read makes one again.
            (now.has_left, now.last) = (false, None);
        }
        if let Some(read) = ties.joins(now_at) {
            let store = asked.store.clone();
            (self.needs.later)(Box::new(move || {
                read.reads(&store, &cache);
                if locked(&read.0.now).has_left
                    && let Err(error) = ticket_ties::forget(&cache, store.shared())
                {
                    log::warn!("what was read of the tickets was not deleted: {error}");
                }
            }));
        }
        ties.waits(now_at)
    }
}

#[cfg(test)]
#[path = "ties_read_tests.rs"]
mod tests;
