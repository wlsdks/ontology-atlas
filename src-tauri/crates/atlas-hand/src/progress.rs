use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// Which act is under way, and whether it has gone out. The hand works on one thread while a stop
/// arrives on another.
#[derive(Default)]
pub(crate) struct Progress {
    state: Mutex<State>,
    flags: Flags,
}

/// The two flags every hand shares with this. The hand sets `sent` right before anything goes to the app
/// and asks for `halt` after that, so whoever sets `halt` and then finds `sent` unset knows that nothing
/// of the act goes out any more.
#[derive(Clone, Default)]
pub(crate) struct Flags {
    pub(crate) halt: Arc<AtomicBool>,
    pub(crate) sent: Arc<AtomicBool>,
}

#[derive(Default)]
struct State {
    /// Acts numbered below this do not start.
    stopped_below: u64,
    /// Acts that do not start, of those that have not come to their turn.
    called_back: Vec<u64>,
    /// The act whose turn came last. Numbers only grow.
    came_last: u64,
    at_work: Option<u64>,
    is_over: bool,
}

/// Whether an act starts as its turn has come.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Begins {
    Now,
    /// A stop or the end has come before it.
    Not,
    /// It was called back, and answered as that came.
    NotAndIsAnswered,
}

/// What an act was as it was called back.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum CalledBack {
    /// Its turn had not come. It is answered now: what is before it may take long.
    Waited,
    IsHalted,
    HasGoneOut,
    IsOver,
}

impl Progress {
    pub(crate) fn flags(&self) -> Flags {
        self.flags.clone()
    }

    pub(crate) fn begins(&self, act: u64) -> Begins {
        let mut state = self.state();
        state.came_last = act;
        let is_called_back = state.called_back.contains(&act);
        state.called_back.retain(|one| *one > act);
        if is_called_back {
            return Begins::NotAndIsAnswered;
        }
        if state.is_over || act < state.stopped_below {
            return Begins::Not;
        }
        self.flags.halt.store(false, Ordering::SeqCst);
        // Of the act before: the hand itself comes to it only later.
        self.flags.sent.store(false, Ordering::SeqCst);
        state.at_work = Some(act);
        Begins::Now
    }

    /// Whether anything of the act under way may have gone to the app.
    pub(crate) fn has_gone_out(&self) -> bool {
        self.flags.sent.load(Ordering::SeqCst)
    }

    /// Atlas has the answer of the act: until then a stop still names it.
    pub(crate) fn ends(&self) {
        self.state().at_work = None;
    }

    /// Lets no act below `stop` start, and answers which one may have gone out already. Nothing goes out
    /// any more of one it does not name.
    pub(crate) fn stop(&self, stop: u64) -> Option<u64> {
        let mut state = self.state();
        state.stopped_below = state.stopped_below.max(stop);
        let act = state.at_work?;
        self.flags.halt.store(true, Ordering::SeqCst);
        self.has_gone_out().then_some(act)
    }

    /// As [`Self::stop`] of one act: another conversation's, before it or behind it, goes on.
    pub(crate) fn calls_back(&self, act: u64) -> CalledBack {
        let mut state = self.state();
        if act > state.came_last {
            state.called_back.push(act);
            return CalledBack::Waited;
        }
        if state.at_work != Some(act) {
            return CalledBack::IsOver;
        }
        self.flags.halt.store(true, Ordering::SeqCst);
        if self.has_gone_out() {
            CalledBack::HasGoneOut
        } else {
            CalledBack::IsHalted
        }
    }

    /// Nobody asks any more: no act starts.
    pub(crate) fn closes(&self) {
        self.state().is_over = true;
        self.flags.halt.store(true, Ordering::SeqCst);
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
