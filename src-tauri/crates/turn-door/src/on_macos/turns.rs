//! What a door knows at a moment: whose it is, the open turn, and the calls that wait for an answer.

use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use machine_calls::process_key::ProcessKey;

use crate::on_macos::protocol::Called;
use crate::{AllowedCall, AnswersTurn, Cancelled, ConversationKey, Reach, Turn};

/// More than an agent asks at once, and few enough that a wild one takes no more threads.
const MOST_CALLS: usize = 16;

#[derive(Default)]
struct Known {
    root: Option<ProcessKey>,
    turn: Option<Turn>,
    /// Stays after its turn: another caller may come between two requests.
    conversation: Option<ConversationKey>,
    calls: HashMap<CallKey, Waiting>,
    /// Of the open turn, each until its call has come.
    allowed: Vec<AllowedCall>,
    is_closed: bool,
}

impl Known {
    fn cancel_calls(&self) {
        for waiting in self.calls.values() {
            waiting.cancelled.cancel();
        }
    }

    /// How far the call may go. Uses the allow up.
    fn takes_the_allow_of(&mut self, called: &Called) -> Option<Reach> {
        let is_its = |allowed: &AllowedCall| {
            Some(&allowed.id) == called.id.as_ref() && allowed.call == called.call
        };
        let at = self.allowed.iter().position(is_its);
        at.map(|at| self.allowed.swap_remove(at).may)
    }
}

/// The connection a call came by, and the id the agent gave it there, as JSON.
pub(crate) type CallKey = (u64, String);

struct Waiting {
    cancelled: Cancelled,
    /// The agent took the call back, and is owed no answer.
    is_given_up: bool,
}

/// What becomes of a call that has just come.
pub(crate) enum Entered {
    Of(Turn, Cancelled),
    OutsideATurn,
    NotAllowed,
    TooMany,
    /// The agent uses an id that still waits.
    Twice,
}

pub(crate) struct Turns {
    known: Mutex<Known>,
    root_told: Condvar,
    /// Held while the desk hears of a turn, so it hears of each in the order it happened.
    moments: Mutex<()>,
    pub(crate) desk: Arc<dyn AnswersTurn>,
}

impl Turns {
    pub(crate) fn new(desk: Arc<dyn AnswersTurn>) -> Self {
        Self {
            known: Mutex::default(),
            root_told: Condvar::new(),
            moments: Mutex::default(),
            desk,
        }
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn belongs_to(&self, root: ProcessKey) {
        self.known().root = Some(root);
        self.root_told.notify_all();
    }

    /// Whose door this is, once that is told within `patience`.
    pub(crate) fn root_within(&self, patience: Duration) -> Option<ProcessKey> {
        let until = Instant::now() + patience;
        let mut known = self.known();
        while known.root.is_none() && !known.is_closed {
            let left = until.checked_duration_since(Instant::now())?;
            known = self
                .root_told
                .wait_timeout(known, left)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        known.root.filter(|_| !known.is_closed)
    }

    /// The desk knows the turn before a call of it can come.
    pub(crate) fn begins(&self, turn: Turn) {
        let _moment = self.moments.lock().unwrap_or_else(PoisonError::into_inner);
        self.end_open_turn();
        self.desk.turn_begins(&turn);
        let mut known = self.known();
        known.conversation = Some(turn.of);
        known.turn = Some(turn);
    }

    pub(crate) fn over(&self) {
        let _moment = self.moments.lock().unwrap_or_else(PoisonError::into_inner);
        self.end_open_turn();
    }

    fn end_open_turn(&self) {
        let ended = {
            let mut known = self.known();
            known.cancel_calls();
            known.allowed.clear();
            known.turn.take()
        };
        if let Some(turn) = ended {
            self.desk.turn_over(&turn);
        }
    }

    pub(crate) fn allow_once(&self, allowed: AllowedCall) {
        let mut known = self.known();
        if known.turn.is_some() {
            known.allowed.push(allowed);
        }
    }

    pub(crate) fn narrows(&self, may: Reach) {
        if let Some(turn) = &mut self.known().turn {
            turn.may = turn.may.stricter(may);
        }
    }

    pub(crate) fn enter(&self, call: &CallKey, called: &Called) -> Entered {
        let mut known = self.known();
        let Some(turn) = known.turn else {
            return Entered::OutsideATurn;
        };
        if known.calls.contains_key(call) {
            return Entered::Twice;
        }
        if known.calls.len() >= MOST_CALLS {
            return Entered::TooMany;
        }
        let Some(may) = known.takes_the_allow_of(called) else {
            return Entered::NotAllowed;
        };
        let turn = Turn {
            may: turn.may.stricter(may),
            ..turn
        };
        let cancelled = Cancelled::default();
        let waiting = Waiting {
            cancelled: cancelled.clone(),
            is_given_up: false,
        };
        known.calls.insert(call.clone(), waiting);
        drop(known);
        Entered::Of(turn, cancelled)
    }

    /// Whether the agent still waits for the answer.
    pub(crate) fn leave(&self, call: &CallKey) -> bool {
        let left = self.known().calls.remove(call);
        left.is_some_and(|waiting| !waiting.is_given_up)
    }

    pub(crate) fn give_up(&self, call: &CallKey) {
        if let Some(waiting) = self.known().calls.get_mut(call) {
            waiting.is_given_up = true;
            waiting.cancelled.cancel();
        }
    }

    /// The agent's end of the connection is gone, and nobody waits for an answer.
    pub(crate) fn cancel_all(&self) {
        self.known().cancel_calls();
    }

    pub(crate) fn refused_another(&self) {
        let conversation = self.known().conversation;
        self.desk.refused_another(conversation.as_ref());
    }

    pub(crate) fn is_closed(&self) -> bool {
        self.known().is_closed
    }

    /// Runs `open` unless the door is closed, and holds the closing back meanwhile.
    pub(crate) fn unless_closed<T>(&self, open: impl FnOnce() -> T) -> Option<T> {
        let known = self.known();
        (!known.is_closed).then(open)
    }

    pub(crate) fn close(&self) {
        let conversation = {
            let mut known = self.known();
            known.is_closed = true;
            known.conversation
        };
        self.root_told.notify_all();
        let _moment = self.moments.lock().unwrap_or_else(PoisonError::into_inner);
        self.end_open_turn();
        if let Some(conversation) = conversation {
            self.desk.run_ended(&conversation);
        }
    }
}
