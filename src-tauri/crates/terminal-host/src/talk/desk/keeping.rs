//! Has what a turn changes kept, on a thread of the terminal's own: a copy of a large folder takes a while,
//! and neither the thread that hears every terminal nor Claude Code may wait for it for long.

use std::collections::BTreeMap;
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::{ItemKey, RunsOn, SaidAt, TurnUndo, WhyNoUndo};

use super::{Tells, Told};
use crate::judging::{AskedOf, KeepsTurns, MayWrite};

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
}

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
    IsAsked {
        question: ItemKey,
        of: AskedOf,
    },
    AreLetGo {
        questions: Vec<ItemKey>,
        waits: Waits,
    },
    IsRefused(ItemKey),
    NeverRan(String),
    Ended {
        call: String,
        at: SaidAt,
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
    since: SystemTime,
    until: Instant,
    done: Sender<()>,
}

impl Waits {
    fn begin() -> (Self, Receiver<()>) {
        let (done, is_done) = channel();
        let waits = Self {
            since: SystemTime::now(),
            until: Instant::now() + WAITS_FOR,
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
    pub(super) fn may_have_written_since(
        &self,
        at: SaidAt,
        call: String,
        of: CallOf,
        writes: MayWrite,
        since: SystemTime,
    ) {
        let turn = locked(&self.turn).number;
        let waits = Waits {
            since,
            until: Instant::now(),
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

    /// The person answers calls that waited for them: what others changed meanwhile is not their own.
    pub(super) fn before_they_are_let_go(&self, questions: Vec<ItemKey>) {
        if questions.is_empty() {
            return;
        }
        let stands = locked(&self.turn).copy == Copy::Stands;
        let (waits, is_done) = Waits::begin();
        self.tell(Moment::AreLetGo { questions, waits });
        if stands {
            let _ = is_done.recv_timeout(WAITS_FOR);
        }
    }

    pub(super) fn is_asked(&self, question: ItemKey, of: AskedOf) {
        self.tell(Moment::IsAsked { question, of });
    }

    pub(super) fn is_refused(&self, question: ItemKey) {
        self.tell(Moment::IsRefused(question));
    }

    pub(super) fn never_ran(&self, call: String) {
        self.tell(Moment::NeverRan(call));
    }

    pub(super) fn ended(&self, call: String, at: SaidAt) {
        self.tell(Moment::Ended { call, at });
    }

    pub(super) fn rests(&self, left_running: RunsOn) {
        let mut now = locked(&self.turn);
        now.works = false;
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
                    if waits.goes_on() {
                        self.turns.before_a_write(&call, &writes);
                    } else {
                        self.turns.writes_since(&call, &writes, waits.since);
                    }
                    self.writing.insert(call, of);
                }
                let _ = waits.done.send(());
            }
            Moment::IsAsked { question, of } => self.turns.is_asked(question.as_str(), of),
            Moment::AreLetGo { questions, waits } => {
                for question in &questions {
                    if waits.goes_on() {
                        self.turns.before_it_is_let_go(question.as_str());
                    } else {
                        (self.turns).is_let_go_since(question.as_str(), waits.since);
                    }
                }
                let _ = waits.done.send(());
            }
            Moment::IsRefused(question) => self.turns.is_refused(question.as_str()),
            Moment::NeverRan(call) => {
                if self.writing.remove(&call).is_some() && self.is_open {
                    self.turns.never_ran(&call);
                    self.end_at_rest();
                }
            }
            Moment::Ended { call, at } => {
                self.writing.remove(&call);
                if self.is_open {
                    self.turns.ended(&call, at.into());
                    self.end_at_rest();
                }
            }
            Moment::Rests { turn, left_running } => {
                self.works = false;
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
        let begun = self.turns.begin(&still_running);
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
