//! Has what a turn changes kept, on a thread of the terminal's own: a copy of a large folder takes a while,
//! and neither the thread that hears every terminal nor the agent may wait for it for long.

use std::collections::{BTreeMap, BTreeSet};
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::program::ToolCall;
use agent_talk::{RunsOn, SaidAt, TurnUndo, WhyNoUndo};

use super::{Tells, Told};
use crate::judging::{CallEnd, KeepsTurns, MayWrite};

/// So long a call waits for the copy that is made before it writes.
const WAITS_FOR: Duration = Duration::from_secs(2);

/// Dropped, it has what is open ended.
#[derive(Clone)]
pub(super) struct Keeper {
    moments: Sender<Moment>,
    turn: Arc<Mutex<Turn>>,
    tells: Tells,
}

#[derive(Default)]
struct Turn {
    number: u64,
    copy: Copy,
    works: bool,
    /// The calls that the person is asked about, and how many keys that may answer they pressed since, two at
    /// the most.
    asked: BTreeMap<String, u8>,
}

/// One key may be the answer. Of two nobody knows which.
const KEYS_THAT_COUNT: u8 = 2;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
enum Copy {
    #[default]
    NotBegun,
    Begins,
    Stands,
    /// It could not be made, or something was written before it was.
    None,
}

enum Moment {
    Begins {
        turn: u64,
        at: SaidAt,
    },
    Writes {
        turn: u64,
        at: SaidAt,
        call: String,
        of: CallOf,
        writes: MayWrite,
        waits: Waits,
    },
    WritesNothing(String),
    /// The person is asked about one, or about one that nobody can name.
    Asks(Option<String>),
    /// The call waits until this is done.
    GoesOn {
        call: String,
        done: Sender<()>,
    },
    MayGoOn {
        call: String,
        at: SystemTime,
    },
    NeverRan(String),
    Ended {
        call: Box<ToolCall>,
        how: CallEnd,
        heard: SystemTime,
    },
    Rests {
        turn: u64,
        left_running: RunsOn,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CallOf {
    TheTalk,
    /// It may go on after the turn.
    AHelper,
}

struct Waits {
    until: Instant,
    heard: SystemTime,
    done: Sender<()>,
}

impl Waits {
    fn begin() -> (Self, Receiver<()>) {
        let (done, is_done) = channel();
        let waits = Self {
            until: Instant::now() + WAITS_FOR,
            heard: SystemTime::now(),
            done,
        };
        (waits, is_done)
    }

    fn goes_on(&self) -> bool {
        Instant::now() < self.until
    }
}

fn locked(turn: &Mutex<Turn>) -> MutexGuard<'_, Turn> {
    turn.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Keeper {
    pub(super) fn start(turns: Box<dyn KeepsTurns>, tells: Tells) -> io::Result<Self> {
        let (moments, told) = channel();
        let turn = Arc::<Mutex<Turn>>::default();
        let keeps = Keeps {
            turns,
            turn: Arc::clone(&turn),
            is_open: false,
            works: false,
            told: None,
            writing: BTreeMap::new(),
            left_running: RunsOn::Nothing,
            writes_nothing: BTreeSet::new(),
            tells: tells.clone(),
        };
        thread::Builder::new()
            .name("agent undo".into())
            .spawn(move || keeps.until_told_nothing(&told))?;
        Ok(Self {
            moments,
            turn,
            tells,
        })
    }

    fn tell(&self, moment: Moment) {
        // Its thread ends only with this.
        let _ = self.moments.send(moment);
    }

    pub(super) fn prompt(&self, at: SaidAt) {
        let mut now = locked(&self.turn);
        if now.works {
            return;
        }
        now.works = true;
        now.number += 1;
        now.copy = Copy::Begins;
        let turn = now.number;
        self.tell(Moment::Begins { turn, at });
    }

    /// Of a call that may have gone on while nobody knew that it would.
    pub(super) fn may_have_written(&self, at: SaidAt, call: String, of: CallOf, writes: MayWrite) {
        let turn = locked(&self.turn).number;
        let waits = Waits {
            until: Instant::now(),
            heard: SystemTime::now(),
            done: channel().0,
        };
        self.tell(Moment::Writes {
            turn,
            at,
            call,
            of,
            writes,
            waits,
        });
    }

    /// Returns once what stands is kept, or it takes too long: then the turn has no undo.
    pub(super) fn before_a_write(&self, at: SaidAt, call: String, of: CallOf, writes: MayWrite) {
        let turn = {
            let mut now = locked(&self.turn);
            match now.copy {
                Copy::None => return,
                Copy::NotBegun => now.copy = Copy::Begins,
                Copy::Begins | Copy::Stands => {}
            }
            now.number
        };
        let (waits, is_done) = Waits::begin();
        self.tell(Moment::Writes {
            turn,
            at,
            call,
            of,
            writes,
            waits,
        });
        if is_done.recv_timeout(WAITS_FOR).is_ok() {
            return;
        }
        let mut now = locked(&self.turn);
        if now.number == turn && now.copy == Copy::Begins {
            now.copy = Copy::None;
            drop(now);
            let why = WhyNoUndo::TooSlow;
            self.tells.tell(at, Told::Undo(TurnUndo::NotReady { why }));
        }
    }

    /// The person is asked whether `call` may run; `None` where the question cannot be read or is of no
    /// call that is known.
    pub(super) fn asks(&self, call: Option<String>) {
        if let Some(call) = &call {
            locked(&self.turn).asked.insert(call.clone(), 0);
        }
        self.tell(Moment::Asks(call));
    }

    /// The person let it go here. Returns once what they wrote until now is told from what the call will
    /// write, or that takes too long.
    pub(super) fn is_let_go(&self, call: &str) {
        if self.is_asked_no_more(call) {
            let (done, is_done) = channel();
            self.tell(Moment::GoesOn {
                call: call.to_owned(),
                done,
            });
            let _ = is_done.recv_timeout(WAITS_FOR);
        }
    }

    /// They pressed so many keys in the terminal that may answer a question there. Which of them did, and
    /// whether with a yes, is told of by nothing until the call ends.
    pub(super) fn may_be_answered(&self, keys: u8) {
        let at = SystemTime::now();
        let mut now = locked(&self.turn);
        for (call, pressed) in &mut now.asked {
            let counted = pressed.saturating_add(keys).min(KEYS_THAT_COUNT);
            for _ in *pressed..counted {
                let call = call.clone();
                self.tell(Moment::MayGoOn { call, at });
            }
            *pressed = counted;
        }
    }

    fn is_asked_no_more(&self, call: &str) -> bool {
        locked(&self.turn).asked.remove(call).is_some()
    }

    pub(super) fn never_ran(&self, call: String) {
        self.is_asked_no_more(&call);
        self.tell(Moment::NeverRan(call));
    }

    /// So its end proves nothing.
    pub(super) fn writes_nothing(&self, call: String) {
        self.tell(Moment::WritesNothing(call));
    }

    pub(super) fn ended(&self, call: Box<ToolCall>, how: CallEnd) {
        self.is_asked_no_more(&call.id);
        let heard = SystemTime::now();
        self.tell(Moment::Ended { call, how, heard });
    }

    pub(super) fn rests(&self, left_running: RunsOn) {
        let mut now = locked(&self.turn);
        now.works = false;
        now.asked.clear();
        let turn = now.number;
        self.tell(Moment::Rests { turn, left_running });
    }
}

struct Keeps {
    turns: Box<dyn KeepsTurns>,
    turn: Arc<Mutex<Turn>>,
    is_open: bool,
    works: bool,
    /// The turn whose undo was told: what a helper writes after it has one of its own.
    told: Option<u64>,
    writing: BTreeMap<String, CallOf>,
    /// Whether the last turn may have left a program behind.
    left_running: RunsOn,
    /// The calls of the turn that were told to change no file.
    writes_nothing: BTreeSet<String>,
    tells: Tells,
}

impl Keeps {
    fn until_told_nothing(mut self, told: &Receiver<Moment>) {
        for moment in told {
            // One that faults costs the turn its undo, never the run its thread.
            if catch_unwind(AssertUnwindSafe(|| self.hear(moment))).is_err() {
                locked(&self.turn).copy = Copy::None;
            }
        }
        let _ = catch_unwind(AssertUnwindSafe(|| self.end()));
    }

    fn hear(&mut self, moment: Moment) {
        match moment {
            Moment::Begins { turn, at } => {
                self.writing.retain(|_, of| *of == CallOf::AHelper);
                let still_running = std::mem::take(&mut self.writing);
                self.end();
                self.works = true;
                self.writing = still_running;
                self.begin(turn, at);
            }
            Moment::Writes {
                turn,
                at,
                call,
                of,
                writes,
                waits,
            } => {
                if !self.is_open {
                    self.begin(turn, at);
                }
                if self.is_open {
                    self.turns.hears(waits.heard);
                    if waits.goes_on() {
                        self.turns.before_a_write(&call, &writes);
                        if !waits.goes_on() {
                            self.turns.went_meanwhile(&call);
                        }
                    } else {
                        self.turns.may_have_written(&call, &writes);
                    }
                    self.writing.insert(call, of);
                }
                let _ = waits.done.send(());
            }
            Moment::NeverRan(call) => {
                self.writes_nothing.remove(&call);
                if self.writing.remove(&call).is_some() && self.is_open {
                    self.turns.never_ran(&call);
                    self.end_at_rest();
                }
            }
            Moment::Asks(call) => {
                let is_writing = call
                    .as_ref()
                    .is_none_or(|call| self.writing.contains_key(call));
                if self.is_open && is_writing {
                    self.turns.asks(call.as_deref());
                }
            }
            Moment::GoesOn { call, done } => {
                if self.is_open && self.writing.contains_key(&call) {
                    self.turns.goes_on(&call);
                }
                let _ = done.send(());
            }
            Moment::MayGoOn { call, at } => {
                if self.is_open && self.writing.contains_key(&call) {
                    self.turns.may_go_on(&call, at);
                }
            }
            Moment::WritesNothing(call) => {
                self.writes_nothing.insert(call);
            }
            Moment::Ended { call, how, heard } => {
                let is_heard_of = self.writing.remove(&call.id).is_some();
                let writes_nothing = self.writes_nothing.remove(&call.id);
                if self.is_open && !writes_nothing {
                    self.turns.hears(heard);
                    if is_heard_of {
                        self.turns.ended(&call, how);
                    } else {
                        self.turns.ended_unheard();
                    }
                    self.end_at_rest();
                }
            }
            Moment::Rests { turn, left_running } => {
                self.works = false;
                self.left_running = left_running;
                // One of the conversation that was refused is told of by nothing.
                self.writing
                    .retain(|_, of| *of == CallOf::AHelper && left_running == RunsOn::MayBe);
                self.end_at_rest();
                let mut now = locked(&self.turn);
                if now.number == turn {
                    now.copy = Copy::NotBegun;
                }
            }
        }
    }

    fn begin(&mut self, turn: u64, at: SaidAt) {
        let is_wanted = |now: &Turn| now.number == turn && now.copy == Copy::Begins;
        if !is_wanted(&locked(&self.turn)) {
            return;
        }
        let still_running: Vec<String> = self.writing.keys().cloned().collect();
        let begun = self.turns.begin(&still_running, self.left_running);
        let mut now = locked(&self.turn);
        let is_in_time = is_wanted(&now);
        if is_in_time {
            now.copy = if begun.is_ok() {
                Copy::Stands
            } else {
                Copy::None
            };
        }
        drop(now);
        let undo = match begun {
            Ok(_) if !is_in_time => return self.turns.end(),
            Ok(turn) => {
                self.is_open = true;
                TurnUndo::Ready { turn }
            }
            Err(why) => TurnUndo::NotReady { why },
        };
        if is_in_time && self.told.replace(turn) != Some(turn) {
            self.tells.tell(at, Told::Undo(undo));
        }
    }

    /// Nobody can undo while one is open, so it is open no longer than something may write.
    fn end_at_rest(&mut self) {
        if !self.works && self.writing.is_empty() {
            self.end();
        }
    }

    fn end(&mut self) {
        self.writing.clear();
        if std::mem::take(&mut self.is_open) {
            self.turns.end();
        }
    }
}
