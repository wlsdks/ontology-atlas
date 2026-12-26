//! The conversation of each task, in memory while Atlas runs: never on the disk, in a log or in a notice.

use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use act_door::{Attached, StreamOwner};
use agent_talk::{Answers, Can, Heard, ItemKey};
use started_work::Talks;
use turn_engine::talk::{Answerable, OpenAsk, Talk, TalkChange, TalkStanding};
use uuid::Uuid;

use super::operations::{TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot, TaskTalk, newest_of};

/// Of tasks whose agent is gone. Those heard longest ago go first.
const MOST_ENDED: usize = 12; // not a budget: as many as terminals may run at once

/// Any question of Claude Code can be answered in its terminal too.
const CAN: Can = Can {
    answers: Answers::HereOrElsewhere,
};

pub(crate) struct HeldTalks {
    held: Mutex<BTreeMap<Uuid, HeldTalk>>,
    /// The questions of every task, for whoever shows them all.
    asks: StreamOwner<TaskAsks>,
}

struct HeldTalk {
    talk: Talk,
    told: StreamOwner<TaskTalk>,
    /// Where its agent runs, or ran last.
    terminal: String,
    /// Those on the list of every task's questions.
    listed: Vec<ItemKey>,
    heard_at: Option<Instant>,
}

impl HeldTalk {
    fn new() -> Self {
        let talk = Talk::new(CAN);
        let told = StreamOwner::new(newest_of(talk.view()));
        Self {
            talk,
            told,
            terminal: String::new(),
            listed: Vec::new(),
            heard_at: None,
        }
    }

    fn has_ended(&self) -> bool {
        self.talk.view().stands == TalkStanding::Ended
    }
}

impl HeldTalks {
    pub(crate) fn new() -> Self {
        Self {
            held: Mutex::default(),
            asks: StreamOwner::new(TaskAsksSnapshot::default()),
        }
    }

    fn held(&self) -> MutexGuard<'_, BTreeMap<Uuid, HeldTalk>> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn attach_asks(&self) -> Attached<TaskAsks> {
        self.asks.attach()
    }

    /// Of a task nobody was heard of yet, it is empty and goes on as one is.
    pub(crate) fn attach(&self, task: Uuid) -> Attached<TaskTalk> {
        let mut held = self.held();
        held.entry(task).or_insert_with(HeldTalk::new).told.attach()
    }

    #[cfg(all(test, target_os = "macos"))]
    pub(crate) fn asks(&self) -> Vec<TaskAsk> {
        let held = self.held();
        let asks = held.iter().flat_map(|(task, one)| {
            let open = one.talk.view().asks.iter();
            let here = open.filter(|ask| one.talk.waits_here(ask.id.as_str()));
            here.map(|ask| TaskAsk::of(*task, &one.terminal, ask))
        });
        asks.collect()
    }

    pub(crate) fn of<T>(&self, task: Uuid, read: impl FnOnce(&Talk) -> Option<T>) -> Option<T> {
        read(&self.held().get(&task)?.talk)
    }

    /// The question that waits here under this id, and whose it is.
    pub(crate) fn waiting<T>(
        &self,
        ask: &str,
        read: impl FnOnce(Uuid, &OpenAsk) -> T,
    ) -> Option<T> {
        let held = self.held();
        let mut talks = held.iter();
        let (task, held) = talks.find(|(_, held)| held.talk.waits_here(ask))?;
        let mut asks = held.talk.view().asks.iter();
        asks.find(|open| open.id.as_str() == ask)
            .map(|open| read(*task, open))
    }

    /// Has the conversation that asked take the answer, which it does once.
    pub(crate) fn take<T>(&self, ask: &str, answer: impl FnOnce(&mut Talk) -> T) -> Option<T> {
        let mut held = self.held();
        let mut talks = held.iter_mut();
        let (task, held) = talks.find(|(_, held)| held.talk.waits_here(ask))?;
        let taken = answer(&mut held.talk);
        self.tell_changes(*task, held);
        Some(taken)
    }

    /// Under the lock, so two changes are told in their order.
    fn tell_changes(&self, task: Uuid, held: &mut HeldTalk) {
        for change in held.talk.changes() {
            match &change {
                TalkChange::Asked { ask } if ask.answerable == Answerable::Here => {
                    held.listed.push(ask.id.clone());
                    let ask = TaskAsk::of(task, &held.terminal, ask);
                    let _ = self.asks.publish(TaskAsksItem::Came { ask });
                }
                TalkChange::AskOver { id } if held.listed.contains(id) => {
                    held.listed.retain(|listed| listed != id);
                    let _ = self.asks.publish(TaskAsksItem::Went { id: id.clone() });
                }
                _ => {}
            }
            let _ = held.told.publish(change.into());
        }
    }
}

impl Talks for HeldTalks {
    fn hear(&self, task: Uuid, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut held = self.held();
        if !held.contains_key(&task) {
            forget_the_oldest_ended(&mut held);
        }
        let one = held.entry(task).or_insert_with(HeldTalk::new);
        one.heard_at = Some(now);
        if one.terminal != terminal {
            terminal.clone_into(&mut one.terminal);
        }
        one.talk.pass_time(now);
        for heard in said {
            one.talk.hear(heard, now);
        }
        self.tell_changes(task, one);
        one.talk.waits_until()
    }

    fn forget(&self, task: Uuid) {
        self.held().remove(&task);
    }
}

fn forget_the_oldest_ended(held: &mut BTreeMap<Uuid, HeldTalk>) {
    let ended = held.iter().filter(|(_, talk)| talk.has_ended());
    let mut ended: Vec<_> = ended.map(|(task, talk)| (talk.heard_at, *task)).collect();
    ended.sort_unstable();
    let too_many = (ended.len() + 1).saturating_sub(MOST_ENDED);
    for (_, task) in ended.into_iter().take(too_many) {
        held.remove(&task);
    }
}
