//! The conversation of each agent, in memory as long as its terminal is held, and those of a panel a little
//! longer: never on the disk, in a log or in a notice.

mod of_panels;
mod of_tasks;
mod shown;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
use act_door::Follower;
use act_door::{Attached, Record, StreamOwner};
use agent_talk::{Answers, Can, Heard, ItemKey, TurnLimit, Wanted};
use atlas_contract::Moment;
use started_work::{KeptConversation, Talks};
use terminal_host::FileState;
use turn_engine::{Answerable, EarlierLines, Hears, OpenAsk, Talk, TalkChange, TalkStanding};
use uuid::Uuid;

pub(crate) use of_panels::{Ceiling, Ends, OfPanel};
use of_panels::{IDLE_ENDS_AFTER, OfOnePanel, Pause};
pub(crate) use of_tasks::OfTasks;
use shown::ShownWords;

use super::operations::{
    AgentStanding, AskingTerminal, TaskAsk, TaskAsks, TaskAsksItem, TaskAsksSnapshot, TaskTalk,
    newest_of,
};
use super::program_of_talk::ProgramOfTalk;

/// Any question of Claude Code can be answered in its terminal too.
const CAN: Can = Can {
    answers: Answers::HereOrElsewhere,
};

/// A file that an agent asks to write whole.
pub(crate) struct AskedFile {
    /// Of its task.
    pub(crate) folder: PathBuf,
    /// As the request names it: from the folder, or its whole path where it lies outside.
    pub(crate) file: String,
    /// All that would stand in it.
    pub(crate) text: String,
}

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
    /// How long the agent of a panel may have nothing to do.
    idle_ends_after: Duration,
}

struct HeldTalk {
    talk: Talk,
    /// `None` for one of a task.
    panel: Option<OfOnePanel>,
    /// Where the agent of a task works.
    task_folder: Option<PathBuf>,
    /// `None` also for an agent whose files nothing here can read.
    program: Option<ProgramOfTalk>,
    /// When its terminal was held no more, or it was read from its file and never had one.
    let_go_at: Option<Instant>,
    /// Of a task's, which was read from its file before an agent goes on with it.
    read_from: Option<FileState>,
    pause: Pause,
    told: StreamOwner<TaskTalk>,
    shown: ShownWords,
    /// Those on the list of every task's questions.
    listed: Vec<ItemKey>,
    /// As it was told last. `None` for one of a panel, which is on no list.
    standing: Option<AgentStanding>,
}

fn standing_of(of: &OfTalk, talk: &Talk) -> Option<AgentStanding> {
    Some(AgentStanding::of(of.task()?, &of.terminal, talk.view()))
}

impl HeldTalk {
    fn new(of: &OfTalk, talk: Talk, panel: Option<OfOnePanel>) -> Self {
        let mut shown = ShownWords::default();
        let newest = newest_of(talk.view()).shown(|lines| shown.lines(lines));
        let told = StreamOwner::new(newest);
        let standing = standing_of(of, &talk);
        Self {
            standing,
            panel,
            task_folder: None,
            program: None,
            let_go_at: None,
            read_from: None,
            pause: Pause::default(),
            talk,
            told,
            shown,
            listed: Vec::new(),
        }
    }
}

impl HeldTalks {
    pub(crate) fn new() -> Self {
        Self::ending_idle_after(IDLE_ENDS_AFTER)
    }

    pub(crate) fn ending_idle_after(idle_ends_after: Duration) -> Self {
        Self {
            held: Mutex::default(),
            asks: StreamOwner::new(TaskAsksSnapshot::default()),
            idle_ends_after,
        }
    }

    fn held(&self) -> MutexGuard<'_, BTreeMap<OfTalk, HeldTalk>> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn attach_asks(&self) -> Attached<TaskAsks> {
        self.asks.attach()
    }

    /// The same for a reader in this process.
    #[cfg(target_os = "macos")]
    pub(crate) fn follow_asks(&self) -> Follower<TaskAsks> {
        self.asks.follow()
    }

    /// `None` where no such conversation is held.
    pub(crate) fn attach(&self, of: &OfTalk) -> Option<Attached<TaskTalk>> {
        Some(self.held().get(of)?.told.attach())
    }

    /// How the agent of each task stands that can be heard, and since when its oldest question waits. One that
    /// tells nothing is left out.
    pub(crate) fn of_tasks_now(&self) -> Vec<(Uuid, TalkStanding, Option<Moment>)> {
        let held = self.held();
        let now = held.iter().filter_map(|(of, one)| {
            let view = one.talk.view();
            let task = of.task().filter(|_| view.hears == Hears::Yes)?;
            let asked_at = view.asks.iter().filter_map(|ask| ask.asked_at).min();
            Some((task, view.stands, asked_at))
        });
        now.collect()
    }

    /// A name for each turn that an agent works on now, those of panels too.
    #[cfg(target_os = "macos")]
    pub(crate) fn turns_at_work(&self) -> Vec<String> {
        let held = self.held();
        let at_work = held.iter().filter_map(|(of, one)| {
            let view = one.talk.view();
            let works = view.stands == TalkStanding::Works && view.hears == Hears::Yes;
            let turn = view.turns.last().map_or("", |turn| turn.id.as_str());
            works.then(|| format!("turn {} {turn}", of.terminal))
        });
        at_work.collect()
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

    /// The lines before that of `id`, as the page shows them.
    pub(crate) fn before(&self, of: &OfTalk, id: &str) -> Option<EarlierLines> {
        let mut held = self.held();
        let one = held.get_mut(of)?;
        let mut earlier = one.talk.view().before(id)?;
        one.shown.lines(&mut earlier.lines);
        Some(earlier)
    }

    /// Whose conversation goes on in this terminal. `None` where none does.
    pub(crate) fn whose(&self, terminal: &str) -> Option<Whose> {
        let held = self.held();
        let mut talks = held.keys();
        talks.find(|of| of.terminal == terminal).map(|of| of.whose)
    }

    /// `None` where no panel's conversation is there.
    pub(crate) fn of_a_panel(&self, terminal: &str) -> Option<Whose> {
        self.whose(terminal).filter(|whose| *whose == Whose::Panel)
    }

    /// What the conversation is held to where another agent goes on with it.
    pub(crate) fn hold(&self, terminal: &str, limit: TurnLimit, keeps_asking: bool) {
        let talk = {
            let held = self.held();
            let panel = held.get(&OfTalk::new(Whose::Panel, terminal));
            panel.and_then(|one| Some(Arc::clone(&one.panel.as_ref()?.talk)))
        };
        if let Some(talk) = talk {
            talk.is_held_to(limit);
            talk.keeps_asking(keeps_asking);
        }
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

    /// The file that this request would write whole.
    pub(crate) fn file_asked_for(&self, ask: &str) -> Option<AskedFile> {
        let held = self.held();
        let one = held.values().find(|held| held.talk.waits_here(ask))?;
        let mut asks = one.talk.view().asks.iter();
        let open = asks.find(|open| open.id.as_str() == ask)?;
        match &*open.what {
            Wanted::Write { file, text, .. } => Some(AskedFile {
                folder: one.task_folder.clone()?,
                file: file.clone(),
                text: text.clone(),
            }),
            _ => None,
        }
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

    fn begin(&self, of: OfTalk, program: Option<ProgramOfTalk>, folder: &Path) {
        let mut one = HeldTalk::new(&of, Talk::new(CAN), None);
        one.task_folder = Some(folder.to_path_buf());
        one.program = program;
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
        let ends_at = one.pause_ends_at(now);
        one.talk.waits_until().into_iter().chain(ends_at).min()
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
        let changes = held.talk.changes();
        for change in held.shown.changes(changes, held.talk.view()) {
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

impl Talks for HeldTalks {
    fn opened(&self, task: Uuid, terminal: &str, agent: &str, folder: &Path) {
        let program = ProgramOfTalk::called(agent);
        self.begin(OfTalk::new(Whose::Task(task), terminal), program, folder);
    }

    fn hear(&self, task: Uuid, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        self.hear_of(&OfTalk::new(Whose::Task(task), terminal), said, now)
    }

    /// No file is read here.
    fn said_until_now(&self, _: KeptConversation<'_>) -> Vec<Heard> {
        Vec::new()
    }

    fn forgotten(&self, task: Uuid, terminal: &str) {
        self.forget(|of| of.whose == Whose::Task(task) && of.terminal == terminal);
    }

    fn left_the_list(&self, task: Uuid) {
        self.forget(|of| of.whose == Whose::Task(task));
    }
}
