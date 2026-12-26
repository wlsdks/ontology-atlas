//! The conversation of each agent of a task, in memory as long as its terminal is held: never on the disk, in a log or in a notice.

use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use act_door::{Attached, StreamOwner};
use agent_talk::{Answers, Can, Heard, ItemKey};
use started_work::Talks;
use turn_engine::{Answerable, OpenAsk, Talk, TalkChange};
use uuid::Uuid;

use super::operations::{
    AgentStanding, AskingTerminal, TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot, TaskTalk,
    newest_of,
};

/// Any question of Claude Code can be answered in its terminal too.
const CAN: Can = Can {
    answers: Answers::HereOrElsewhere,
};

/// Each agent of a task has a terminal, and a conversation, of its own.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct InTask {
    pub(crate) task: Uuid,
    pub(crate) terminal: String,
}

impl InTask {
    pub(crate) fn new(task: Uuid, terminal: &str) -> Self {
        let terminal = terminal.to_owned();
        Self { task, terminal }
    }
}

pub(crate) struct HeldTalks {
    held: Mutex<BTreeMap<InTask, HeldTalk>>,
    /// The questions of every task, for whoever shows them all.
    asks: StreamOwner<TaskAsks>,
}

struct HeldTalk {
    talk: Talk,
    told: StreamOwner<TaskTalk>,
    /// Those on the list of every task's questions.
    listed: Vec<ItemKey>,
    /// As it was told last.
    standing: AgentStanding,
}

impl HeldTalk {
    fn new(of: &InTask) -> Self {
        let talk = Talk::new(CAN);
        let told = StreamOwner::new(newest_of(talk.view()));
        let standing = AgentStanding::of(of, talk.view());
        Self {
            standing,
            talk,
            told,
            listed: Vec::new(),
        }
    }
}

impl HeldTalks {
    pub(crate) fn new() -> Self {
        Self {
            held: Mutex::default(),
            asks: StreamOwner::new(TaskAsksSnapshot::default()),
        }
    }

    fn held(&self) -> MutexGuard<'_, BTreeMap<InTask, HeldTalk>> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn attach_asks(&self) -> Attached<TaskAsks> {
        self.asks.attach()
    }

    /// `None` where no such conversation is held.
    pub(crate) fn attach(&self, of: &InTask) -> Option<Attached<TaskTalk>> {
        Some(self.held().get(of)?.told.attach())
    }

    #[cfg(all(test, target_os = "macos"))]
    pub(crate) fn asks(&self) -> Vec<TaskAsk> {
        let held = self.held();
        let asks = held.iter().flat_map(|(of, one)| {
            let open = one.talk.view().asks.iter();
            let here = open.filter(|ask| one.talk.waits_here(ask.id.as_str()));
            here.map(|ask| TaskAsk::of(of, ask))
        });
        asks.collect()
    }

    pub(crate) fn of<T>(&self, of: &InTask, read: impl FnOnce(&Talk) -> Option<T>) -> Option<T> {
        read(&self.held().get(of)?.talk)
    }

    /// Whose conversation goes on in this terminal. `None` where none does.
    pub(crate) fn task_of(&self, terminal: &str) -> Option<Uuid> {
        let held = self.held();
        let mut talks = held.keys();
        talks.find(|of| of.terminal == terminal).map(|of| of.task)
    }

    /// The question that waits here under this id, and whose it is.
    pub(crate) fn waiting<T>(
        &self,
        ask: &str,
        read: impl FnOnce(&InTask, &OpenAsk) -> T,
    ) -> Option<T> {
        let held = self.held();
        let mut talks = held.iter();
        let (of, held) = talks.find(|(_, held)| held.talk.waits_here(ask))?;
        let mut asks = held.talk.view().asks.iter();
        asks.find(|open| open.id.as_str() == ask)
            .map(|open| read(of, open))
    }

    /// Has the conversation that asked take the answer, which it does once.
    pub(crate) fn take<T>(&self, ask: &str, answer: impl FnOnce(&mut Talk) -> T) -> Option<T> {
        let mut held = self.held();
        let mut talks = held.iter_mut();
        let (of, held) = talks.find(|(_, held)| held.talk.waits_here(ask))?;
        let taken = answer(&mut held.talk);
        self.tell_changes(of, held);
        Some(taken)
    }

    fn forget(&self, is_over: impl Fn(&InTask) -> bool) {
        let mut held = self.held();
        for (of, one) in held.extract_if(.., |of, _| is_over(of)) {
            let terminal = AskingTerminal::of(&of.terminal);
            let _ = self.asks.publish(TaskAsksItem::Left { terminal });
            for id in one.listed {
                let _ = self.asks.publish_and_forget(TaskAsksItem::Went { id });
            }
        }
    }

    /// Under the lock, so two changes are told in their order.
    fn tell_changes(&self, of: &InTask, held: &mut HeldTalk) {
        for change in held.talk.changes() {
            match &change {
                TalkChange::Asked { ask } if ask.answerable == Answerable::Here => {
                    held.listed.push(ask.id.clone());
                    let ask = TaskAsk::of(of, ask);
                    let _ = self.asks.publish(TaskAsksItem::Came { ask });
                }
                TalkChange::AskOver { id } if held.listed.contains(id) => {
                    held.listed.retain(|listed| listed != id);
                    let went = TaskAsksItem::Went { id: id.clone() };
                    let _ = self.asks.publish_and_forget(went);
                }
                _ => {}
            }
            let _ = held.told.publish(change.into());
        }
        let standing = AgentStanding::of(of, held.talk.view());
        if standing != held.standing {
            held.standing = standing.clone();
            let _ = self.asks.publish(TaskAsksItem::Stands { standing });
        }
    }
}

impl Talks for HeldTalks {
    fn opened(&self, task: Uuid, terminal: &str) {
        let of = InTask::new(task, terminal);
        let one = HeldTalk::new(&of);
        let standing = one.standing.clone();
        // Told under the lock, as every change after it is.
        let mut held = self.held();
        held.insert(of, one);
        let _ = self.asks.publish(TaskAsksItem::Stands { standing });
    }

    fn hear(&self, task: Uuid, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        let of = InTask::new(task, terminal);
        let mut held = self.held();
        let one = held.get_mut(&of)?;
        one.talk.pass_time(now);
        for heard in said {
            one.talk.hear(heard, now);
        }
        self.tell_changes(&of, one);
        one.talk.waits_until()
    }

    fn forgotten(&self, task: Uuid, terminal: &str) {
        self.forget(|of| of.task == task && of.terminal == terminal);
    }

    fn left_the_list(&self, task: Uuid) {
        self.forget(|of| of.task == task);
    }
}
