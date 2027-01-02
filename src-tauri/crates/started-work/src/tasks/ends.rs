//! What came of each task, and what it was asked, heard from its agent's hooks on their way to whoever shows
//! the talk.

use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::time::Instant;

use agent_talk::report_request::request_in;
use agent_talk::{Ended, Heard, ItemKey, KeptSession, Said, SaidAt};
use atlas_contract::wire;
use serde::{Deserialize, Serialize};
use terminal_host::HearsTalk;
use uuid::Uuid;

use super::coming_back::IsSaved;
use super::{Shared, StartedWork, Talks, Task, title_of};
use crate::answers::Refusal;
use crate::branch_name::kept_words;
use crate::checks_seen::{ChecksSeen, HearsChecks, KeptChecks, ReadsCommands};
use crate::kept_lines::NamedByAgent;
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
    /// What Atlas saw of the checks. `None` where it did not look, as in an older build.
    pub checks: Option<ChecksSeen>,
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
    /// The command of its agent, and the folder that works in.
    works: (&'static str, PathBuf),
    talks: Arc<dyn Talks>,
    commands: Option<Arc<dyn ReadsCommands>>,
    /// The terminals, which it goes with, hold it.
    work: Weak<Shared>,
    hearing: Mutex<Hearing>,
    /// What was said before, for whoever shows the talk.
    tells_first: Mutex<Vec<Heard>>,
}

/// The conversation that the agent of a task said it goes on with.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum AgentTalksIn {
    #[default]
    NotHeard,
    One(Uuid),
    /// As after `/clear`.
    OneThatHoldsNothing,
}

#[derive(Default)]
struct Hearing {
    turn: Option<Turn>,
    /// The person went on with another conversation in this terminal, as by `/resume` or `/clear`. What is
    /// said there is not of the task, and Continue does not open it.
    is_elsewhere: bool,
    /// The task's own conversation this terminal said it goes on with.
    conversation: Option<Uuid>,
    /// A conversation was named in this terminal before.
    has_named: bool,
    checks: HearsChecks,
}

struct Turn {
    of: ItemKey,
    /// None where the task is off the list.
    number: Option<u64>,
    is_over: bool,
}

const fn milliseconds(at: SaidAt) -> i64 {
    (at.as_epoch_micros() / 1_000).cast_signed()
}

impl OfTask {
    pub(super) fn new(
        task: Uuid,
        works: (&'static str, PathBuf),
        talks: Arc<dyn Talks>,
        commands: Option<Arc<dyn ReadsCommands>>,
        work: Weak<Shared>,
    ) -> Self {
        Self {
            task,
            works,
            talks,
            commands,
            work,
            hearing: Mutex::default(),
            tells_first: Mutex::default(),
        }
    }

    /// Goes on with the agent of an earlier Atlas as it was heard last, in `turn` if it was in one, and notes what
    /// it said `since`.
    #[cfg(unix)]
    pub(super) fn hears_since<'a>(
        &self,
        talks_in: AgentTalksIn,
        turn: Option<(ItemKey, KeptTurn)>,
        since: impl Iterator<Item = &'a Heard>,
    ) {
        {
            let conversation = match talks_in {
                AgentTalksIn::One(id) => self.as_own_conversation(id),
                AgentTalksIn::NotHeard | AgentTalksIn::OneThatHoldsNothing => None,
            };
            let mut hearing = self.hearing.lock().unwrap_or_else(PoisonError::into_inner);
            hearing.is_elsewhere = talks_in != AgentTalksIn::NotHeard && conversation.is_none();
            hearing.conversation = conversation;
            hearing.has_named = matches!(talks_in, AgentTalksIn::One(_));
            hearing.turn = turn.map(|(of, kept)| Turn {
                of,
                number: Some(kept.number),
                is_over: !kept.is_open(),
            });
        }
        for heard in since {
            self.note(heard);
        }
    }

    #[cfg(unix)]
    pub(super) fn tells_first(self, said: Vec<Heard>) -> Self {
        Self {
            tells_first: Mutex::new(said),
            ..self
        }
    }

    fn note(&self, heard: &Heard) {
        let at = milliseconds(heard.at);
        let mut hearing = self.hearing.lock().unwrap_or_else(PoisonError::into_inner);
        let Hearing {
            turn,
            is_elsewhere,
            conversation,
            has_named,
            checks,
        } = &mut *hearing;
        if let Some(commands) = self.commands.as_deref().filter(|_| !*is_elsewhere) {
            let has_ended = checks.note(&heard.said, at, commands);
            // A helper, or what was left running, may end behind the turn.
            if has_ended && turn.as_ref().is_some_and(|turn| turn.is_over) {
                self.keeps_checks(turn.as_ref(), checks);
            }
        }
        let is_of =
            |turn: &Option<Turn>, of: &ItemKey| turn.as_ref().is_some_and(|turn| turn.of == *of);
        match &heard.said {
            Said::GoesOnAs { session } => {
                self.talks_in(session.as_ref().and_then(id_of));
                *conversation = self.own_conversation(session.as_ref(), !*has_named);
                *has_named |= session.is_some();
                *is_elsewhere = conversation.is_none();
                if *is_elsewhere {
                    self.rests(open(turn), &Rest::NotTold, at);
                }
            }
            Said::Works { turn: of } if !*is_elsewhere && !is_of(turn, of) => {
                *turn = Some(self.begins(of, at));
            }
            // The end of a turn of the task may be heard after the terminal went on elsewhere.
            Said::Rests {
                turn: of,
                how,
                last,
                left_running,
            } if !*is_elsewhere || is_of(turn, of) => {
                if !is_of(turn, of) {
                    *turn = Some(self.begins(of, at));
                }
                let rest = Rest::Told {
                    how: *how,
                    last: last.clone(),
                    left_running: *left_running,
                };
                self.rests(turn.as_mut(), &rest, at);
                if *how == Ended::Whole && !*is_elsewhere {
                    self.answered_in(*conversation);
                }
            }
            Said::Person {
                text: Some(text), ..
            } if !*is_elsewhere => self.asked(text),
            // Atlas itself ends the agents as it ends. Their turns were cut off, and the next run says so.
            Said::Gone if self.ends_with_atlas() => {
                return self.keeps_checks(turn.as_ref(), checks);
            }
            Said::Gone => self.rests(open(turn), &Rest::AgentLeft, at),
            _ => return,
        }
        if turn.as_ref().is_some_and(|turn| turn.is_over) {
            self.keeps_checks(turn.as_ref(), checks);
        }
    }

    /// Writes down what was heard of the checks since the last time.
    fn keeps_checks(&self, turn: Option<&Turn>, checks: &mut HearsChecks) {
        let number = turn.and_then(|turn| turn.number);
        let (Some(number), Some(work)) = (number, self.work.upgrade()) else {
            return;
        };
        if self.commands.is_none() {
            return;
        }
        let heard = checks.taken();
        work.change(self.task, |task, _| {
            let is_told = |checks: &KeptChecks| checks.tells_up_to(number);
            if heard.is_nothing() && task.checks.as_ref().is_some_and(is_told) {
                return;
            }
            let had_turns_before = number > 1 || task.goes_on_only;
            let checks = task
                .checks
                .get_or_insert_with(|| KeptChecks::new(had_turns_before));
            checks.take_in(heard, number);
        });
    }

    /// A work begun with a greeting, or with nothing, is called by the first request that is heard after it.
    fn asked(&self, text: &str) {
        let Some(work) = self.work.upgrade() else {
            return;
        };
        let is_unnamed = |task: &mut Task| task.work.is_empty();
        if !work.held().find(self.task).is_some_and(is_unnamed) {
            return;
        }
        let own = request_in(text).map_or(text, |request| {
            text.trim_end().strip_suffix(request).unwrap_or(text)
        });
        let words = kept_words(own);
        if words.is_empty() {
            return;
        }
        work.change(self.task, |task, _| {
            if task.work.is_empty() {
                task.title = title_of(&words, &task.branch);
                task.work = words;
            }
        });
    }

    fn ends_with_atlas(&self) -> bool {
        let work = self.work.upgrade();
        work.is_none_or(|work| work.held().is_over)
    }

    fn talks_in(&self, conversation: Option<Uuid>) {
        let Some(work) = self.work.upgrade() else {
            return;
        };
        if let Some(task) = work.held().find(self.task) {
            task.agent_talks_in =
                conversation.map_or(AgentTalksIn::OneThatHoldsNothing, AgentTalksIn::One);
        }
    }

    /// The first one that an agent names by itself in the terminal it was opened in is the task's: the one it was
    /// to go on with, or the one it began as it did not find that.
    fn own_conversation(&self, session: Option<&KeptSession>, is_first: bool) -> Option<Uuid> {
        let named = NamedByAgent::of(session?)?;
        let id = named.id;
        let work = self.work.upgrade()?;
        let tells_more = |task: &mut Task| {
            task.program.names_its_conversations() && named.tells_more_than(task.named.as_ref())
        };
        if is_first && work.held().find(self.task).is_some_and(tells_more) {
            work.change(self.task, |task, _| task.named = Some(named));
        }
        self.as_own_conversation(id)
    }

    fn as_own_conversation(&self, id: Uuid) -> Option<Uuid> {
        let work = self.work.upgrade()?;
        let mut held = work.held();
        held.find(self.task)?.conversations().find(|own| *own == id)
    }

    /// An answer that was heard shows its conversation, also where Claude Code's own list is not read.
    fn answered_in(&self, told: Option<Uuid>) {
        let Some(work) = self.work.upgrade() else {
            return;
        };
        work.change(self.task, |task, _| {
            let only = task.spare.is_none().then(|| task.first_conversation());
            if let Some(conversation) = told.or(only) {
                task.began_in([conversation]);
            }
        });
    }

    fn begins(&self, of: &ItemKey, at: i64) -> Turn {
        let work = self.work.upgrade();
        let number = work.and_then(|work| {
            work.change(self.task, |task, turns| task.began_a_turn(turns + 1, at))
        });
        Turn {
            of: of.clone(),
            number: number.map(|(number, _)| number),
            is_over: false,
        }
    }

    fn rests(&self, turn: Option<&mut Turn>, rest: &Rest, at: i64) {
        let Some(turn) = turn else { return };
        turn.is_over = true;
        let (Some(number), Some(work)) = (turn.number, self.work.upgrade()) else {
            return;
        };
        let end = KeptEnd::of(rest, number, at);
        work.change(self.task, |task, _| task.came_to_rest(end, number, at));
    }
}

fn id_of(session: &KeptSession) -> Option<Uuid> {
    session.name.as_str().parse().ok()
}

fn open(turn: &mut Option<Turn>) -> Option<&mut Turn> {
    turn.as_mut().filter(|turn| !turn.is_over)
}

/// The end is noted first: whoever is told by the talk that the agent rests finds what came of it.
impl HearsTalk for OfTask {
    fn opened(&self, terminal: &str) {
        let (agent, folder) = &self.works;
        self.talks.opened(self.task, terminal, agent, folder);
        let first = self.tells_first.lock();
        let first = std::mem::take(&mut *first.unwrap_or_else(PoisonError::into_inner));
        if !first.is_empty() {
            self.talks.hear(self.task, terminal, first, Instant::now());
        }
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
    fn began_a_turn(&mut self, number: u64, at: i64) -> u64 {
        self.last_turn = Some(KeptTurn::began(number, at));
        number
    }

    fn came_to_rest(&mut self, end: Option<KeptEnd>, number: u64, at: i64) {
        let newest = self.last_turn.take();
        self.last_turn = newest.map(|turn| {
            if turn.number == number {
                turn.ended(at, end.as_ref())
            } else {
                turn
            }
        });
        self.came = match (self.came.take(), end) {
            (Some(before), Some(end)) => Some(before.followed_by(end)),
            (before, end) => end.or(before),
        };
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
                checks: task.checks.as_ref().map(KeptChecks::told),
            })
        });
        Ok(ends.collect())
    }

    /// Notes what the person did with one end of a task. It is no end of a later turn that is settled so,
    /// which nobody saw yet.
    pub fn settle(&self, id: Uuid, end: Uuid, settled: Settled) -> Result<(), NotSettled> {
        let settle = |task: &mut Task, _| {
            let came = task.came.as_mut().filter(|came| came.id() == end)?;
            let before = came.clone();
            came.settle(settled);
            Some(before)
        };
        let (before, is_saved) = self.held.change(id, settle).ok_or(NotSettled::NoSuchEnd)?;
        let before = before.ok_or(NotSettled::NoSuchEnd)?;
        if is_saved == IsSaved::No {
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
