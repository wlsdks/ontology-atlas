use std::sync::Arc;
use std::time::Duration;

use atlas_contract::Why;
use tokio::runtime::Handle;
use tokio::sync::watch;
use tokio::task::{JoinError, spawn_blocking};
use tokio::time::{Instant, timeout, timeout_at};

use crate::known::{Held, Known};

#[cfg(test)]
mod tests;

/// Something outside Atlas that is asked for its whole state each time.
pub trait Source: Send + 'static {
    type Reading: Send + Sync + 'static;
    /// What another owner tells that a read begins with; `()` for a source that needs nothing.
    type Needs: Send + 'static;

    /// Waited for before each read, within its deadline. Without it nothing is read, and the lane
    /// tells why without a rest: whoever did not tell it rests.
    fn needs(&mut self) -> impl Future<Output = Result<Self::Needs, Why>> + Send;

    /// `earlier` is the last reading while the lane holds one, for what only two readings tell, such
    /// as a rate.
    fn read(
        &mut self,
        needs: Self::Needs,
        earlier: Option<Earlier<'_, Self::Reading>>,
    ) -> Result<Self::Reading, Why>;
}

/// The reading before one.
#[derive(Debug)]
pub struct Earlier<'a, T> {
    pub reading: &'a T,
    /// From the beginning of its read to the beginning of this one, each after what it needs came.
    pub ago: Duration,
}

impl<T> Clone for Earlier<'_, T> {
    fn clone(&self) -> Self {
        *self
    }
}

impl<T> Copy for Earlier<'_, T> {}

/// How often a lane reads and how long what it read is good for.
#[derive(Debug, Clone, Copy)]
pub struct Pace {
    /// A reading that began this lately answers an ask without another.
    pub shared_for: Duration,
    /// A read that takes longer, with the wait for what it needs, is a miss.
    pub deadline: Duration,
    /// The rest after one miss; each further miss in a row doubles it.
    pub first_rest: Duration,
    pub longest_rest: Duration,
    /// Past this age a reading is not told, and this long after the last ask it is not held.
    pub kept_for: Duration,
}

impl Pace {
    fn rest_after(&self, misses_in_a_row: u32) -> Duration {
        let doubled = 2_u32.saturating_pow(misses_in_a_row.saturating_sub(1));
        self.first_rest
            .saturating_mul(doubled)
            .min(self.longest_rest)
    }
}

/// The one reader of a source, for everyone who asks. It reads only when asked, on the blocking
/// pool, and moves its source into each read, so two reads at once cannot be written.
///
/// A read that is refused, late or panics is a miss: the lane rests, longer after each in a row,
/// and never gives up. Meanwhile an ask is answered at once with the last reading and the reason.
#[derive(Debug)]
pub struct Lane<T> {
    asks: watch::Sender<Asked>,
    told: watch::Receiver<Told<T>>,
    pace: Pace,
}

/// The age below which only a reading that began at the ask or since stays.
const BEGAN_SINCE: Duration = Duration::from_nanos(1);

#[derive(Debug, Clone, Copy)]
struct Asked {
    last: Instant,
    /// The last time somebody asked who takes no reading that began before.
    anew: Option<Instant>,
}

impl<T: Send + Sync + 'static> Lane<T> {
    /// `make` builds the source, and builds it again when a panic lost it.
    pub fn start<S: Source<Reading = T>>(
        on: &Handle,
        pace: Pace,
        make: impl Fn() -> S + Send + 'static,
    ) -> Self {
        let (asks, asked) = watch::channel(Asked {
            last: Instant::now(),
            anew: None,
        });
        let (tells, told) = watch::channel(Told::default());
        on.spawn(run(pace, make, asked, tells));
        Self { asks, told, pace }
    }

    /// A reading that began less than `shared_for` before this ask or after it, waited for no longer
    /// than `limit`; otherwise the last one there is and why.
    pub async fn ask(&self, limit: Duration) -> Known<Arc<T>> {
        let asked = Instant::now();
        self.note(asked);
        self.heard(asked, self.pace.shared_for, limit).await
    }

    /// A reading that began after this ask, for whoever is about to act on it. Otherwise as [`Self::ask`].
    pub async fn ask_anew(&self, limit: Duration) -> Known<Arc<T>> {
        let asked = Instant::now();
        self.asks.send_modify(|last| {
            last.last = asked.max(last.last);
            last.anew = last.anew.max(Some(asked));
        });
        self.heard(asked, BEGAN_SINCE, limit).await
    }

    async fn heard(&self, asked: Instant, takes: Duration, limit: Duration) -> Known<Arc<T>> {
        let mut told = self.told.clone();
        let unheard = if self.asks.is_closed() {
            Some(Why::Stopped)
        } else {
            let answered = told.wait_for(|told| told.answers(asked, takes));
            match timeout_at(asked + limit, answered).await {
                Ok(Ok(_)) => None,
                Ok(Err(_)) => Some(Why::Stopped),
                Err(_) => Some(Why::Late),
            }
        };
        let last = self.told.borrow();
        last.held.at(Instant::now(), self.pace.kept_for, unheard)
    }

    /// Wakes the lane even for an ask older than the last: it may rest with nothing held.
    fn note(&self, asked: Instant) {
        self.asks
            .send_modify(|last| last.last = asked.max(last.last));
    }
}

#[derive(Debug)]
struct Told<T> {
    held: Held<Arc<T>>,
    rest: Rest,
}

#[derive(Debug, Clone, Copy, Default)]
enum Rest {
    #[default]
    No,
    /// A late read still holds the source.
    UntilItReturns,
    Until(Instant),
    /// What the read needs did not come. Only an ask from before that is answered by it.
    NeededMore(Instant),
}

impl<T> Default for Told<T> {
    fn default() -> Self {
        Self {
            held: Held::default(),
            rest: Rest::No,
        }
    }
}

impl<T> Told<T> {
    /// Whether an ask made at `asked` has nothing newer to wait for.
    fn answers(&self, asked: Instant, shared_for: Duration) -> bool {
        match self.rest {
            Rest::No => self.held.is_younger_than(shared_for, asked),
            Rest::UntilItReturns => true,
            Rest::Until(end) => asked < end,
            Rest::NeededMore(at) => asked <= at,
        }
    }
}

/// Ends when its [`Lane`] is dropped.
async fn run<S: Source>(
    pace: Pace,
    make: impl Fn() -> S,
    mut asks: watch::Receiver<Asked>,
    tells: watch::Sender<Told<S::Reading>>,
) {
    let mut source = make();
    let mut misses_in_a_row = 0;
    while asks.changed().await.is_ok() {
        loop {
            // An ask that comes during the read is seen by the next turn.
            let asked = *asks.borrow_and_update();
            let is_answered = {
                let told = tells.borrow();
                let is_new_enough = |anew| told.answers(anew, BEGAN_SINCE);
                told.answers(asked.last, pace.shared_for) && asked.anew.is_none_or(is_new_enough)
            };
            if !is_answered {
                let back = read_once(source, pace, &mut misses_in_a_row, &tells).await;
                source = back.unwrap_or_else(&make);
            }
            match timeout_at(asked.last + pace.kept_for, asks.changed()).await {
                Ok(Ok(())) => {}
                Ok(Err(_)) => return,
                Err(_) => {
                    tells.send_modify(|told| told.held.forget_the_value());
                    break;
                }
            }
        }
    }
}

/// One read and what it tells. The source comes back unless the read panicked.
async fn read_once<S: Source>(
    mut source: S,
    pace: Pace,
    misses_in_a_row: &mut u32,
    tells: &watch::Sender<Told<S::Reading>>,
) -> Option<S> {
    let deadline = Instant::now() + pace.deadline;
    let needs = timeout_at(deadline, source.needs()).await;
    let needs = match needs.unwrap_or(Err(Why::Late)) {
        Ok(needs) => needs,
        Err(why) => {
            tells.send_modify(|told| {
                told.held.miss(why);
                told.rest = Rest::NeededMore(Instant::now());
            });
            return Some(source);
        }
    };
    let last = tells.borrow().held.last();
    let mut reading = spawn_blocking(move || {
        let began = Instant::now();
        let earlier = last.as_ref().map(|(reading, at)| Earlier {
            reading: reading.as_ref(),
            ago: began.saturating_duration_since(*at),
        });
        let read = source.read(needs, earlier);
        (source, read.map(|reading| (Arc::new(reading), began)))
    });
    let (ended, is_late) = match timeout_at(deadline, &mut reading).await {
        Ok(ended) => (ended, false),
        Err(_) => (returned_late(reading, pace, tells).await, true),
    };
    let (back, read) = match ended {
        Ok((back, read)) => (Some(back), read),
        Err(_) => (None, Err(Why::Failed)),
    };
    *misses_in_a_row = match &read {
        Ok(_) if !is_late => 0,
        _ => misses_in_a_row.saturating_add(1),
    };
    let rest = match *misses_in_a_row {
        0 => Rest::No,
        misses => Rest::Until(Instant::now() + pace.rest_after(misses)),
    };
    tells.send_modify(|told| {
        match read {
            Ok((value, began)) => told.held = Held::read(value, began),
            Err(why) => told.held.miss(why),
        }
        if is_late && back.is_some() {
            told.held.miss(Why::Late);
        }
        told.rest = rest;
    });
    back
}

/// Says that the read is late, then waits for it: until it returns there is nothing to read with.
async fn returned_late<R, T>(
    mut reading: tokio::task::JoinHandle<R>,
    pace: Pace,
    tells: &watch::Sender<Told<T>>,
) -> Result<R, JoinError> {
    tells.send_modify(|told| {
        told.held.miss(Why::Late);
        told.rest = Rest::UntilItReturns;
    });
    if let Ok(ended) = timeout(pace.kept_for, &mut reading).await {
        return ended;
    }
    tells.send_modify(|told| told.held.forget_the_value());
    reading.await
}
