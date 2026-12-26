//! What came of each task, heard from its agent's hooks on their way to whoever shows the talk.

use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::time::Instant;

use agent_talk::{Heard, ItemKey, Said, SaidAt};
use atlas_contract::wire;
use terminal_host::HearsTalk;
use uuid::Uuid;

use super::{Shared, StartedWork, Talks, Task};
use crate::answers::Refusal;
use crate::terminals;
use crate::what_came::{KeptEnd, KeptTurn, ReportAsked, Rest, Settled, WhatCame};

/// The id a task has in the list of started work.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EndedTask(pub String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskEnd {
    pub task: EndedTask,
    pub report: ReportAsked,
    pub came: WhatCame,
}

/// Why a task's end was not settled.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotSettled {
    /// The task is on the list no more, or something later came of it.
    NoSuchEnd,
    /// The disk did not take it, so nothing changed.
    NotSaved,
}

/// One agent of a task.
pub(super) struct OfTask {
    task: Uuid,
    talks: Arc<dyn Talks>,
    /// The terminals, which it goes with, hold it.
    work: Weak<Shared>,
    turn: Mutex<Option<Turn>>,
}

struct Turn {
    of: ItemKey,
    began_at: i64,
    is_over: bool,
}

const fn milliseconds(at: SaidAt) -> i64 {
    (at.as_epoch_micros() / 1_000).cast_signed()
}

impl OfTask {
    pub(super) fn new(task: Uuid, talks: Arc<dyn Talks>, work: Weak<Shared>) -> Self {
        Self {
            task,
            talks,
            work,
            turn: Mutex::default(),
        }
    }

    fn note(&self, heard: &Heard) {
        let at = milliseconds(heard.at);
        let mut turn = self.turn.lock().unwrap_or_else(PoisonError::into_inner);
        let is_of = |of: &ItemKey| turn.as_ref().is_some_and(|turn| turn.of == *of);
        match &heard.said {
            Said::Works { turn: of } if !is_of(of) => {
                *turn = Some(Turn::began(of, at));
                self.change(|task| task.began_a_turn(at));
            }
            Said::Rests {
                turn: of,
                how,
                last,
                left_running,
            } => {
                if !is_of(of) {
                    *turn = Some(Turn::began(of, at));
                }
                let rest = Rest::Told {
                    how: *how,
                    last: last.clone(),
                    left_running: *left_running,
                };
                self.rests(turn.as_mut(), &rest, at);
            }
            Said::Gone => {
                let open = turn.as_mut().filter(|turn| !turn.is_over);
                self.rests(open, &Rest::AgentLeft, at);
            }
            _ => {}
        }
    }

    fn rests(&self, turn: Option<&mut Turn>, rest: &Rest, at: i64) {
        let Some(turn) = turn else { return };
        turn.is_over = true;
        let began_at = turn.began_at;
        if let Some(end) = KeptEnd::of(rest, began_at, at) {
            self.change(|task| task.came_to_rest(end, began_at, at));
        }
    }

    /// Changes the task and has its line say so, unless somebody took the line away.
    fn change(&self, change: impl FnOnce(&mut Task)) {
        let Some(work) = self.work.upgrade() else {
            return;
        };
        let is_kept = {
            let mut held = work.held();
            let Some(task) = held.find(self.task) else {
                return;
            };
            change(task);
            task.is_kept
        };
        if is_kept {
            work.save(self.task);
        }
    }
}

impl Turn {
    fn began(of: &ItemKey, began_at: i64) -> Self {
        Self {
            of: of.clone(),
            began_at,
            is_over: false,
        }
    }
}

/// The end is noted first: whoever is told by the talk that the agent rests finds what came of it.
impl HearsTalk for OfTask {
    fn opened(&self, terminal: &str) {
        self.talks.opened(self.task, terminal);
    }

    fn hear(&self, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        for heard in &said {
            self.note(heard);
        }
        self.talks.hear(self.task, terminal, said, now)
    }

    fn forgotten(&self, terminal: &str) {
        self.talks.forgotten(self.task, terminal);
    }
}

impl Task {
    fn began_a_turn(&mut self, at: i64) {
        self.last_turn = Some(KeptTurn::began(at));
    }

    fn came_to_rest(&mut self, end: KeptEnd, began_at: i64, at: i64) {
        let is_newest = |turn: &KeptTurn| turn.began_at <= began_at;
        if self.last_turn.as_ref().is_none_or(is_newest) {
            let mut turn = KeptTurn::began(began_at);
            turn.ended_at = Some(at);
            self.last_turn = Some(turn);
        }
        self.came = Some(match self.came.take() {
            Some(before) => before.followed_by(end),
            None => end,
        });
    }
}

impl StartedWork {
    /// What came of each task whose agent came to rest at least once, the first started first.
    pub fn ends(&self) -> Result<Vec<TaskEnd>, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.bring_back();
        let held = self.held();
        let ends = held.tasks.iter().filter_map(|task| {
            Some(TaskEnd {
                task: EndedTask(task.id.to_string()),
                report: task.report_asked,
                came: task.came.as_ref()?.told(task.last_turn.as_ref())?,
            })
        });
        Ok(ends.collect())
    }

    /// Notes what the person did with one end of a task. It is no end of a later turn that is settled so,
    /// which nobody saw yet.
    pub fn settle(&self, id: Uuid, end: Uuid, settled: Settled) -> Result<(), NotSettled> {
        let (before, is_kept) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(NotSettled::NoSuchEnd)?;
            let is_kept = task.is_kept;
            let came = task.came.as_mut().filter(|came| came.id() == end);
            let came = came.ok_or(NotSettled::NoSuchEnd)?;
            let before = came.clone();
            came.settle(settled);
            (before, is_kept)
        };
        if is_kept && !self.save(id) {
            let mut held = self.held();
            let came = held.find(id).and_then(|task| task.came.as_mut());
            if let Some(came) = came.filter(|came| came.id() == end) {
                *came = before;
            }
            return Err(NotSettled::NotSaved);
        }
        Ok(())
    }

    /// What stands for the task now.
    pub fn standing_end(&self, id: Uuid) -> Option<Uuid> {
        let mut held = self.held();
        held.find(id)?.came.as_ref().map(KeptEnd::id)
    }
}
