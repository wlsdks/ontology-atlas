//! Who may change what, now. A turn holds every claim it asked for, and whoever asks for one of them
//! waits behind it, first come first served. An act holds one from before its line to its end; a
//! command that keeps what it changes, and so needs no offer, holds one with a line of its own.

use std::marker::PhantomData;
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, PoisonError};
use std::thread::{self, ThreadId};
use std::time::{Duration, Instant};

use atlas_contract::DoorCode;

use crate::Claim;

/// A change made long after its press would surprise whoever pressed.
const LONGEST_WAIT: Duration = Duration::from_secs(30);

/// Whether the changes under way ended in time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub enum Drained {
    All,
    SomeStillRun,
}

#[derive(Clone, Default)]
pub struct Turns(Arc<Table>);

#[derive(Default)]
struct Table {
    line: Mutex<Line>,
    moved: Condvar,
}

/// Everyone who holds or waits, in the order they came.
#[derive(Default)]
struct Line {
    is_closed: bool,
    came: u64,
    places: Vec<InLine>,
}

struct InLine {
    number: u64,
    claims: Arc<[Claim]>,
    /// Whose turn it is; `None` waits.
    held_by: Option<ThreadId>,
}

/// The right to change what it claimed, until it is dropped.
#[must_use = "the turn ends as this is dropped"]
pub struct Turn {
    turns: Turns,
    number: u64,
    /// It stays on its thread, by which a change that waits for itself is known.
    not_send: PhantomData<*const ()>,
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.turns.leave(self.number);
    }
}

impl Turns {
    /// The one table of this program: two changes of one repository meet wherever they were asked.
    pub fn of_the_app() -> Self {
        static THE_APP: LazyLock<Turns> = LazyLock::new(Turns::default);
        THE_APP.clone()
    }

    /// Waits until nobody who came before holds or awaits any of `claims`, for 30 seconds at most:
    /// then it is `act-busy`. O(those in line) at each turn that ends.
    ///
    /// Whoever holds a turn takes all it needs at once: a thread that asks again is refused with
    /// `atlas-defect`. A thread it started is a stranger here, since nothing in Rust says who started
    /// a thread, and waits out the 30 seconds if its starter waits for it.
    pub fn wait(&self, claims: impl Into<Arc<[Claim]>>) -> Result<Turn, DoorCode> {
        self.wait_until(claims.into(), Instant::now() + LONGEST_WAIT)
    }

    /// For what is only done while nothing else runs: `act-busy` at once where [`Self::wait`] waits.
    pub fn now(&self, claims: impl Into<Arc<[Claim]>>) -> Result<Turn, DoorCode> {
        self.wait_until(claims.into(), Instant::now())
    }

    fn wait_until(&self, claims: Arc<[Claim]>, until: Instant) -> Result<Turn, DoorCode> {
        let me = thread::current().id();
        let mut line = self.line();
        // It would wait for itself.
        if line.places.iter().any(|place| place.held_by == Some(me)) {
            return Err(DoorCode::AtlasDefect);
        }
        line.came += 1;
        let number = line.came;
        line.places.push(InLine {
            number,
            claims,
            held_by: None,
        });
        let turn = Turn {
            turns: self.clone(),
            number,
            not_send: PhantomData,
        };
        loop {
            // The line is let go before `turn`, whose drop takes it.
            if line.is_closed {
                drop(line);
                return Err(DoorCode::AppClosing);
            }
            if line.is_next(number) {
                line.hold(number, me);
                return Ok(turn);
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                drop(line);
                return Err(DoorCode::Busy);
            }
            let woken = self.0.moved.wait_timeout(line, left);
            line = woken.unwrap_or_else(PoisonError::into_inner).0;
        }
    }

    /// Whoever waits is told that Atlas closes; whoever changes something goes on.
    pub(crate) fn close(&self) {
        self.line().is_closed = true;
        self.0.moved.notify_all();
    }

    pub(crate) fn drain(&self, until: Instant) -> Drained {
        let mut line = self.line();
        while line.places.iter().any(|place| place.held_by.is_some()) {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Drained::SomeStillRun;
            }
            let woken = self.0.moved.wait_timeout(line, left);
            line = woken.unwrap_or_else(PoisonError::into_inner).0;
        }
        Drained::All
    }

    pub(crate) fn is_closed(&self) -> bool {
        self.line().is_closed
    }

    #[cfg(test)]
    fn waiting(&self) -> usize {
        let line = self.line();
        line.places.iter().filter(|it| it.held_by.is_none()).count()
    }

    fn leave(&self, number: u64) {
        self.line().places.retain(|place| place.number != number);
        self.0.moved.notify_all();
    }

    fn line(&self) -> MutexGuard<'_, Line> {
        self.0.line.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Line {
    /// Nobody who came before, holding or waiting, claims the same.
    fn is_next(&self, number: u64) -> bool {
        let mut before = self.places.iter().take_while(|it| it.number != number);
        let mine = self.places.iter().find(|it| it.number == number);
        mine.is_some_and(|mine| !before.any(|it| it.meets(&mine.claims)))
    }

    fn hold(&mut self, number: u64, by: ThreadId) {
        if let Some(mine) = self.places.iter_mut().find(|it| it.number == number) {
            mine.held_by = Some(by);
        }
    }
}

impl InLine {
    fn meets(&self, claims: &[Claim]) -> bool {
        let meets_one = |held: &Claim| claims.iter().any(|claim| held.meets(claim));
        self.claims.iter().any(meets_one)
    }
}

#[cfg(test)]
mod tests;
