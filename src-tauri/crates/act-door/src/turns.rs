//! Who may change what, now. A turn holds every claim it asked for, and whoever asks for one of them
//! waits behind it, first come first served. An act holds one from before its line to its end; a
//! command that keeps what it changes, and so needs no offer, holds one with a line of its own.

use std::marker::PhantomData;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard, PoisonError};
use std::thread::{self, ThreadId};
use std::time::{Duration, Instant, SystemTime};

use atlas_contract::DoorCode;
use hardened_git::MayChange;

use crate::Claim;

/// A change made long after its press would surprise whoever pressed.
const LONGEST_WAIT: Duration = Duration::from_secs(30);

/// Of no place: the first has 1.
const HOLDS_NOTHING: u64 = 0;

/// Whether the changes under way ended in time.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[must_use]
pub enum Drained {
    All,
    SomeStillRun,
}

#[derive(Clone)]
pub struct Turns(Arc<Table>);

struct Table {
    line: Mutex<Line>,
    moved: Condvar,
    longest_wait: Duration,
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

/// The right to change what it claimed, until it is dropped. Whoever changes something takes `&Turn`,
/// which can be lent to the threads of a scope; the turn itself stays on its thread, by which a
/// change that waits for itself is known.
#[must_use = "the turn ends as this is dropped"]
pub struct Turn {
    turns: Turns,
    /// Another one once it stepped aside.
    number: AtomicU64,
    /// `Sync` and not `Send`.
    stays: PhantomData<MutexGuard<'static, ()>>,
}

impl MayChange for Turn {}

impl Drop for Turn {
    fn drop(&mut self) {
        self.turns.leave(self.number());
    }
}

impl Turn {
    fn number(&self) -> u64 {
        self.number.load(Ordering::Relaxed)
    }

    /// Lets others change what it claimed while `work` runs, then waits for it again as
    /// [`Turns::wait`] does. Refused, it holds nothing any more. A quit still waits for `work`.
    pub(crate) fn step_aside<T>(&self, work: impl FnOnce() -> T) -> (T, Result<(), DoorCode>) {
        let claims = self.turns.lay_down(self.number());
        let answer = work();
        self.turns.leave(self.number());
        let until = Instant::now() + self.turns.0.longest_wait;
        let again = self
            .turns
            .place_until(claims, until, SystemTime::now(), &|| false)
            .and_then(|number| number.ok_or(DoorCode::AtlasDefect));
        self.number
            .store(*again.as_ref().unwrap_or(&HOLDS_NOTHING), Ordering::Relaxed);
        (answer, again.map(drop))
    }

    /// Keeps, of what it claimed, only what meets `kept`, so that others change the rest while a long
    /// change goes on with what it made itself. It waits for nobody, and a turn that was lent stays as
    /// it is.
    pub fn keeping_only(self, kept: &Claim) -> Self {
        self.turns.keep_only(self.number(), kept);
        self
    }

    /// Whether somebody waits for what it claimed: work nobody asked for ends then.
    pub fn is_awaited(&self) -> bool {
        let line = self.turns.line();
        let mine = line.places.iter().find(|it| it.number == self.number());
        mine.is_some_and(|mine| {
            let mut waiting = line.places.iter().filter(|it| it.held_by.is_none());
            waiting.any(|it| it.meets(&mine.claims))
        })
    }

    pub(crate) fn is_held(&self) -> bool {
        self.number() != HOLDS_NOTHING
    }
}

impl Turns {
    /// The one table of this program: two changes of one repository meet wherever they were asked.
    pub fn of_the_app() -> Self {
        static THE_APP: LazyLock<Turns> = LazyLock::new(Turns::shared_with_nobody);
        THE_APP.clone()
    }

    /// A table of its own: what takes a turn here never meets a change of the app. For tests, and for
    /// a door that changes nothing.
    pub fn shared_with_nobody() -> Self {
        Self::waiting_at_most(LONGEST_WAIT)
    }

    /// A table of its own whose waits end sooner, for a test of what comes after one.
    pub fn waiting_at_most(longest_wait: Duration) -> Self {
        Self(Arc::new(Table {
            line: Mutex::default(),
            moved: Condvar::new(),
            longest_wait,
        }))
    }

    /// Never on the main thread or an async worker, which would stop everything else there.
    ///
    /// Waits until nobody who came before holds or awaits any of `claims`, for 30 seconds at most:
    /// then it is `act-busy`. O(those in line) at each turn that ends.
    ///
    /// Whoever holds a turn takes all it needs at once: a thread that asks again is refused with
    /// `atlas-defect`, and so is one that claims nothing. A thread it started is a stranger here, since nothing in Rust says who started
    /// a thread, and waits out the 30 seconds if its starter waits for it.
    pub fn wait(&self, claims: impl Into<Arc<[Claim]>>) -> Result<Turn, DoorCode> {
        let until = Instant::now() + self.0.longest_wait;
        self.unstopped(claims.into(), until)
    }

    /// [`Self::wait`] for a change its person may stop: `None`, and its place in the line is free, once
    /// `is_stopped` is true. Whoever makes it true calls [`Self::look_again`].
    pub fn wait_unless(
        &self,
        claims: impl Into<Arc<[Claim]>>,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Option<Turn>, DoorCode> {
        let until = Instant::now() + self.0.longest_wait;
        self.wait_until(claims.into(), until, SystemTime::now(), is_stopped)
    }

    /// Has everyone who waits ask whether they were stopped.
    pub fn look_again(&self) {
        // Under the lock, so that nobody asks before the stop and sleeps after this.
        drop(self.line());
        self.0.moved.notify_all();
    }

    /// For what is only done while nothing else runs: `act-busy` at once where [`Self::wait`] waits.
    pub fn now(&self, claims: impl Into<Arc<[Claim]>>) -> Result<Turn, DoorCode> {
        self.unstopped(claims.into(), Instant::now())
    }

    fn unstopped(&self, claims: Arc<[Claim]>, until: Instant) -> Result<Turn, DoorCode> {
        let turn = self.wait_until(claims, until, SystemTime::now(), &|| false)?;
        turn.ok_or(DoorCode::AtlasDefect)
    }

    /// `Instant` stands still while a computer sleeps, so `asked_at` tells the wait that lasted
    /// over a night.
    fn wait_until(
        &self,
        claims: Arc<[Claim]>,
        until: Instant,
        asked_at: SystemTime,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Option<Turn>, DoorCode> {
        let number = self.place_until(claims, until, asked_at, is_stopped)?;
        Ok(number.map(|number| Turn {
            turns: self.clone(),
            number: number.into(),
            stays: PhantomData,
        }))
    }

    /// The number of the place that holds `claims` now, `None` for one who was stopped.
    fn place_until(
        &self,
        claims: Arc<[Claim]>,
        until: Instant,
        asked_at: SystemTime,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Option<u64>, DoorCode> {
        if claims.is_empty() {
            return Err(DoorCode::AtlasDefect);
        }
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
        let ended = loop {
            if is_stopped() {
                break Ok(None);
            }
            if line.is_closed {
                break Err(DoorCode::AppClosing);
            }
            let waited = asked_at.elapsed().unwrap_or_default();
            if waited > self.0.longest_wait {
                break Err(DoorCode::Busy);
            }
            if line.is_next(number) {
                line.hold(number, me);
                return Ok(Some(number));
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                break Err(DoorCode::Busy);
            }
            let woken = self.0.moved.wait_timeout(line, left);
            line = woken.unwrap_or_else(PoisonError::into_inner).0;
        };
        // Under the lock it ended in, so nobody finds the place of one who is gone.
        line.leave(number);
        drop(line);
        self.0.moved.notify_all();
        ended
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
        self.line().leave(number);
        self.0.moved.notify_all();
    }

    /// The place stays and claims nothing. Answers what it claimed.
    fn lay_down(&self, number: u64) -> Arc<[Claim]> {
        let mut line = self.line();
        let mine = line.places.iter_mut().find(|it| it.number == number);
        let claims = mine.map_or_default(|mine| std::mem::take(&mut mine.claims));
        drop(line);
        self.0.moved.notify_all();
        claims
    }

    fn keep_only(&self, number: u64, kept: &Claim) {
        let mut line = self.line();
        if let Some(mine) = line.places.iter_mut().find(|it| it.number == number) {
            let claims = mine.claims.iter().filter(|claim| claim.meets(kept));
            mine.claims = claims.cloned().collect();
        }
        drop(line);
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

    fn leave(&mut self, number: u64) {
        self.places.retain(|place| place.number != number);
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
