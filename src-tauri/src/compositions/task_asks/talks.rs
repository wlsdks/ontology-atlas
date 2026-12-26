//! The conversation of each agent of a task, in memory as long as its terminal is held: never on the disk, in a log or in a notice.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use act_door::{Attached, Record, StreamOwner};
use agent_talk::{Answers, Can, Heard, ItemKey};
use started_work::Talks;
use terminal_host::HearsTalk;
use turn_engine::{Answerable, OpenAsk, Talk, TalkChange};
use uuid::Uuid;

use crate::acp::session::hosted_agents::{AskedInTalk, AsksOfTalks, PlaceOfTalk};

use super::operations::{
    AgentStanding, AskingTerminal, TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot, TaskTalk,
    newest_of,
};

/// Any question of Claude Code can be answered in its terminal too.
const CAN: Can = Can {
    answers: Answers::HereOrElsewhere,
};

/// Each agent has a terminal, and a conversation, of its own.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct OfTalk {
    pub(crate) whose: Whose,
    pub(crate) terminal: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Whose {
    Task(Uuid),
    /// Of the panel that opened it, which shows its questions itself.
    Panel,
}

impl Whose {
    /// For the act log.
    pub(crate) fn recorded(self) -> Record {
        match self {
            Self::Task(task) => Record::default().name("task", &task.to_string()),
            Self::Panel => Record::default().name("of", "panel"),
        }
    }
}

impl OfTalk {
    pub(crate) fn new(whose: Whose, terminal: &str) -> Self {
        let terminal = terminal.to_owned();
        Self { whose, terminal }
    }

    const fn task(&self) -> Option<Uuid> {
        match self.whose {
            Whose::Task(task) => Some(task),
            Whose::Panel => None,
        }
    }
}

pub(crate) struct HeldTalks {
    held: Mutex<BTreeMap<OfTalk, HeldTalk>>,
    /// The questions of every task, for whoever shows them all.
    asks: StreamOwner<TaskAsks>,
}

struct HeldTalk {
    talk: Talk,
    /// Where a panel's agent was started, and with which server of Atlas. `None` for one of a task.
    started: Option<StartedByPanel>,
    told: StreamOwner<TaskTalk>,
    /// Those on the list of every task's questions.
    listed: Vec<ItemKey>,
    /// As it was told last. `None` for one of a panel, which is on no list.
    standing: Option<AgentStanding>,
}

fn standing_of(of: &OfTalk, talk: &Talk) -> Option<AgentStanding> {
    Some(AgentStanding::of(of.task()?, &of.terminal, talk.view()))
}

impl HeldTalk {
    fn new(of: &OfTalk, started: Option<StartedByPanel>) -> Self {
        let talk = Talk::new(CAN);
        let told = StreamOwner::new(newest_of(talk.view()));
        let standing = standing_of(of, &talk);
        Self {
            standing,
            started,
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

    fn held(&self) -> MutexGuard<'_, BTreeMap<OfTalk, HeldTalk>> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn attach_asks(&self) -> Attached<TaskAsks> {
        self.asks.attach()
    }

    /// `None` where no such conversation is held.
    pub(crate) fn attach(&self, of: &OfTalk) -> Option<Attached<TaskTalk>> {
        Some(self.held().get(of)?.told.attach())
    }

    #[cfg(all(test, target_os = "macos"))]
    pub(crate) fn asks(&self) -> Vec<TaskAsk> {
        let held = self.held();
        let asks = held.iter().flat_map(|(of, one)| {
            let open = one.talk.view().asks.iter();
            let here = open.filter(|ask| one.talk.waits_here(ask.id.as_str()));
            here.filter_map(|ask| Some(TaskAsk::of(of.task()?, &of.terminal, ask)))
        });
        asks.collect()
    }

    pub(crate) fn of<T>(&self, of: &OfTalk, read: impl FnOnce(&Talk) -> Option<T>) -> Option<T> {
        read(&self.held().get(of)?.talk)
    }

    /// Whose conversation goes on in this terminal. `None` where none does.
    pub(crate) fn whose(&self, terminal: &str) -> Option<Whose> {
        let held = self.held();
        let mut talks = held.keys();
        talks.find(|of| of.terminal == terminal).map(|of| of.whose)
    }

    /// The question that waits here under this id, and whose it is.
    pub(crate) fn waiting<T>(
        &self,
        ask: &str,
        read: impl FnOnce(&OfTalk, &OpenAsk) -> T,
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

    fn begin(&self, of: OfTalk, started: Option<StartedByPanel>) {
        let one = HeldTalk::new(&of, started);
        let standing = one.standing.clone();
        // Told under the lock, as every change after it is.
        let mut held = self.held();
        held.insert(of, one);
        self.tell_standing(standing);
    }

    fn hear_of(&self, of: &OfTalk, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        let mut held = self.held();
        let one = held.get_mut(of)?;
        one.talk.pass_time(now);
        for heard in said {
            one.talk.hear(heard, now);
        }
        self.tell_changes(of, one);
        one.talk.waits_until()
    }

    fn tell_standing(&self, standing: Option<AgentStanding>) {
        if let Some(standing) = standing {
            let _ = self.asks.publish(TaskAsksItem::Stands { standing });
        }
    }

    fn forget(&self, is_over: impl Fn(&OfTalk) -> bool) {
        let mut held = self.held();
        for (of, one) in held.extract_if(.., |of, _| is_over(of)) {
            if of.task().is_some() {
                let terminal = AskingTerminal::of(&of.terminal);
                let _ = self.asks.publish(TaskAsksItem::Left { terminal });
            }
            for id in one.listed {
                let _ = self.asks.publish_and_forget(TaskAsksItem::Went { id });
            }
        }
    }

    /// Under the lock, so two changes are told in their order.
    fn tell_changes(&self, of: &OfTalk, held: &mut HeldTalk) {
        for change in held.talk.changes() {
            match &change {
                TalkChange::Asked { ask } if ask.answerable == Answerable::Here => {
                    if let Some(task) = of.task() {
                        held.listed.push(ask.id.clone());
                        let ask = TaskAsk::of(task, &of.terminal, ask);
                        let _ = self.asks.publish(TaskAsksItem::Came { ask });
                    }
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
        let standing = standing_of(of, &held.talk);
        if standing != held.standing {
            held.standing.clone_from(&standing);
            self.tell_standing(standing);
        }
    }
}

/// How a panel had its agent started.
#[derive(Clone)]
pub(crate) struct StartedByPanel {
    pub(crate) place: Arc<PlaceOfTalk>,
    pub(crate) atlas_server: Option<String>,
}

impl AsksOfTalks for HeldTalks {
    fn asked(&self, terminal: &str, ask: &str) -> Option<AskedInTalk> {
        let held = self.held();
        let held = held.get(&OfTalk::new(Whose::Panel, terminal))?;
        let StartedByPanel {
            place,
            atlas_server,
        } = held.started.clone()?;
        let mut asks = held.talk.view().asks.iter();
        let ask = asks.find(|open| open.id.as_str() == ask && held.talk.waits_here(ask))?;
        let given = Some(&ask.arguments).filter(|given| !given.is_cut);
        Some(AskedInTalk {
            place,
            atlas_server,
            tool: ask.tool.clone(),
            arguments: given.and_then(|given| serde_json::from_str(&given.json).ok()),
        })
    }
}

impl Talks for HeldTalks {
    fn opened(&self, task: Uuid, terminal: &str) {
        self.begin(OfTalk::new(Whose::Task(task), terminal), None);
    }

    fn hear(&self, task: Uuid, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        self.hear_of(&OfTalk::new(Whose::Task(task), terminal), said, now)
    }

    fn forgotten(&self, task: Uuid, terminal: &str) {
        self.forget(|of| of.whose == Whose::Task(task) && of.terminal == terminal);
    }

    fn left_the_list(&self, task: Uuid) {
        self.forget(|of| of.whose == Whose::Task(task));
    }
}

/// Hears the agent of a panel, whichever terminal it gets.
#[cfg_attr(
    not(test),
    expect(dead_code, reason = "the opening of a panel's conversation makes it")
)]
pub(crate) struct OfPanel {
    pub(crate) talks: Arc<HeldTalks>,
    pub(crate) started: StartedByPanel,
}

impl HearsTalk for OfPanel {
    fn opened(&self, terminal: &str) {
        let of = OfTalk::new(Whose::Panel, terminal);
        self.talks.begin(of, Some(self.started.clone()));
    }

    fn hear(&self, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        let of = OfTalk::new(Whose::Panel, terminal);
        self.talks.hear_of(&of, said, now)
    }

    fn forgotten(&self, terminal: &str) {
        self.talks
            .forget(|of| *of == OfTalk::new(Whose::Panel, terminal));
    }
}
