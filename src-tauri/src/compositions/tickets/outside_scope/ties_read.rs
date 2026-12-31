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

#[derive(Default)]
pub(crate) struct TiesRead {
    now: Mutex<Now>,
    ended: Condvar,
}

#[derive(Default)]
struct Now {
    going_on: Option<Progress>,
    last: Option<(Instant, Ended)>,
    waiting: usize,
}

/// Why no ties are told.
pub(crate) enum NotYet {
    Reading(Progress),
    Unread(TicketsUnread),
}

impl TiesRead {
    /// Joins who waits. `None` where a read goes on, or has just ended.
    fn joins(self: &Arc<Self>) -> Option<OneRead> {
        let mut now = locked(&self.now);
        now.waiting += 1;
        now.last = now.last.take().filter(|(at, _)| at.elapsed() < HOLDS);
        if now.going_on.is_some() || now.last.is_some() {
            return None;
        }
        now.going_on = Some(Progress { read: 0, of: 0 });
        Some(OneRead(Arc::clone(self)))
    }

    fn waits(&self) -> Result<Arc<Ties>, NotYet> {
        let is_going_on = |now: &mut Now| now.going_on.is_some();
        let waited = self
            .ended
            .wait_timeout_while(locked(&self.now), WAITS, is_going_on);
        let (mut now, _) = waited.unwrap_or_else(PoisonError::into_inner);
        now.waiting -= 1;
        if let Some(progress) = now.going_on {
            return Err(NotYet::Reading(progress));
        }
        let told = match &now.last {
            Some((_, ended)) => ended.clone(),
            None => Err(TicketsUnread::Unreadable),
        };
        // Tens of thousands of tickets stay in memory for nobody.
        if now.waiting == 0 {
            now.last = None;
        }
        told.map_err(NotYet::Unread)
    }
}

/// A read goes on, and it is over when this is dropped.
struct OneRead(Arc<TiesRead>);

impl OneRead {
    fn reads(&self, store: &TicketStore, cache: &std::path::Path) {
        let progress = |progress| locked(&self.0.now).going_on = Some(progress);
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
        locked(&self.0.now).last = Some((Instant::now(), ended));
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
    ) -> Result<Arc<Ties>, NotYet> {
        let Some(cache) = (self.needs.cache)() else {
            return Err(NotYet::Unread(TicketsUnread::Unreadable));
        };
        let ties = &asked.repository.ties;
        if let Some(read) = ties.joins() {
            let (store, is_granted) = (asked.store.clone(), self.needs.is_granted);
            (self.needs.later)(Box::new(move || {
                read.reads(&store, &cache);
                // It may have been taken off the list meanwhile, with what was kept of it.
                if !is_granted(store.top())
                    && let Err(error) = ticket_ties::forget(&cache, store.shared())
                {
                    log::warn!("what was read of the tickets was not deleted: {error}");
                }
            }));
        }
        ties.waits()
    }
}

#[cfg(test)]
#[path = "ties_read_tests.rs"]
mod tests;
