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
    at_work: Option<u64>,
    is_over: bool,
}

impl Progress {
    pub(crate) fn flags(&self) -> Flags {
        self.flags.clone()
    }

    /// False when a stop or the end has come before it.
    pub(crate) fn begins(&self, act: u64) -> bool {
        let mut state = self.state();
        if state.is_over || act < state.stopped_below {
            return false;
        }
        self.flags.halt.store(false, Ordering::SeqCst);
        // Of the act before: the hand itself comes to it only later.
        self.flags.sent.store(false, Ordering::SeqCst);
        state.at_work = Some(act);
        true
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

    /// Nobody asks any more: no act starts.
    pub(crate) fn closes(&self) {
        self.state().is_over = true;
        self.flags.halt.store(true, Ordering::SeqCst);
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
