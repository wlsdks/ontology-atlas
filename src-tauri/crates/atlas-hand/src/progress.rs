use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// Longer than the hand takes from its last look at the switch until it touches the app.
const SETTLES_WITHIN: Duration = Duration::from_millis(150);

/// Which act is under way, and whether it has gone out. The hand works on one thread while a stop
/// arrives on another.
#[derive(Default)]
pub(crate) struct Progress {
    state: Mutex<State>,
    moved: Condvar,
    /// The switch of the hand: while it is set no act goes out.
    halt: Arc<AtomicBool>,
}

#[derive(Default)]
struct State {
    /// Acts numbered below this do not start.
    stopped_below: u64,
    at_work: Option<u64>,
    /// The last act that went out.
    sent: Option<u64>,
    is_over: bool,
}

impl Progress {
    pub(crate) fn halt(&self) -> Arc<AtomicBool> {
        Arc::clone(&self.halt)
    }

    /// False when a stop or the end has come before it.
    pub(crate) fn begins(&self, act: u64) -> bool {
        let mut state = self.state();
        if state.is_over || act < state.stopped_below {
            return false;
        }
        self.halt.store(false, Ordering::SeqCst);
        state.at_work = Some(act);
        true
    }

    /// The act under way is about to touch the app.
    pub(crate) fn goes_out(&self) {
        let mut state = self.state();
        state.sent = state.at_work;
        self.moved.notify_all();
    }

    pub(crate) fn has_gone_out(&self, act: u64) -> bool {
        self.state().sent == Some(act)
    }

    /// Atlas has the answer of the act: until then a stop still names it.
    pub(crate) fn ends(&self) {
        self.state().at_work = None;
        self.moved.notify_all();
    }

    /// Lets no act below `stop` start, and answers which one had gone out already. An act that is caught
    /// between the two says by its own answer, `refused` or `act`, what became of it.
    pub(crate) fn stop(&self, stop: u64) -> Option<u64> {
        let mut state = self.state();
        state.stopped_below = state.stopped_below.max(stop);
        let act = state.at_work?;
        self.halt.store(true, Ordering::SeqCst);
        let undecided = |state: &mut State| state.at_work == Some(act) && state.sent != Some(act);
        let (state, _) = self
            .moved
            .wait_timeout_while(state, SETTLES_WITHIN, undecided)
            .unwrap_or_else(PoisonError::into_inner);
        state.sent.filter(|sent| *sent == act)
    }

    /// Nobody asks any more: no act starts.
    pub(crate) fn closes(&self) {
        self.state().is_over = true;
        self.halt.store(true, Ordering::SeqCst);
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
