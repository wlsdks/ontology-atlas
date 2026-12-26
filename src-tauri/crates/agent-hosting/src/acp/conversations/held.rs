//! Which conversations the app holds, and what each is reached by.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use act_door::{Door, Record, StreamOwner};
use atlas_contract::Millis;
use tauri::{AppHandle, Manager, Runtime};
use turn_engine::{AskId, Asking, Card, ConversationHandle, Standing, TurnId};

use super::facts::CheckDocument;
use super::operations::{AgentConversation, ConversationItem};
use super::switch::Switch;
use super::undo::UndoOfTurns;
use crate::acp::session::held_program::{End, Programs};
use crate::acp::session::hosted_agents::HostedAgents;
use agent_setup::agent_process::Tree;

/// What holding a conversation needs of the app.
pub struct NeedsOfConversations {
    pub programs: Arc<dyn Programs>,
    pub agents: HostedAgents,
    pub door: Door,
    /// Another module of the app knows which documents Atlas checks, and how.
    pub check: CheckDocument,
    /// Where the app keeps its own files; `None` where it has no such folder.
    pub data_folder: Option<PathBuf>,
}

/// The conversations with agents that the app holds, whichever page shows them.
#[derive(Clone)]
pub struct Conversations(Arc<Shared>);

struct Shared {
    /// `None` where no app stands behind it, and no conversation can be begun.
    needs: Option<NeedsOfConversations>,
    held: Mutex<HashMap<String, Arc<HeldConversation>>>,
    /// Programs asked for that no conversation speaks to yet.
    starting: AtomicUsize,
    asking: Mutex<Asking>,
    /// How often a window of each label was closed.
    closings: Mutex<HashMap<String, u32>>,
    /// How many pages of each window are gone, its last one too.
    pages: Mutex<HashMap<String, u32>>,
}

/// One conversation. It ends once nobody holds this any more.
pub(super) struct HeldConversation {
    pub(super) id: String,
    /// The label of the window it was begun in, and ends with.
    pub(super) window: String,
    /// The page of that window it was shown to last, as [`Conversations::pages_of`] counts them.
    pub(super) page: AtomicU32,
    pub(super) runtime_id: String,
    /// The vault as it was opened.
    pub(super) vault: String,
    /// The fix it works on.
    pub(super) fix_id: Option<String>,
    pub(super) handle: ConversationHandle,
    pub(super) shown: Arc<StreamOwner<AgentConversation>>,
    pub(super) undo: UndoOfTurns,
    pub(super) program: Arc<ProgramNow>,
    pub(super) known: Arc<Mutex<Known>>,
}

/// What is known of a conversation without asking its task.
pub(super) struct Known {
    pub(super) standing: Standing,
    pub(super) open_turn: Option<OpenTurn>,
    /// The agent's own name for it, by which its undo is kept.
    pub(super) session: Option<String>,
    /// Those open now.
    pub(super) cards: Vec<Arc<Card>>,
}

impl Known {
    pub(super) const NOTHING_YET: Self = Self {
        standing: Standing::NoProgram,
        open_turn: None,
        session: None,
        cards: Vec::new(),
    };

    pub(super) fn stand(&mut self, standing: Standing) {
        let turn = match standing {
            Standing::Works(turn) => Some(turn),
            Standing::WaitsForPerson { turn, .. } => turn,
            Standing::NoProgram | Standing::Starting | Standing::Rests => None,
        };
        let same = self.open_turn.take().filter(|open| Some(open.turn) == turn);
        self.open_turn = same.or_else(|| {
            turn.map(|turn| OpenTurn {
                turn,
                began: Instant::now(),
            })
        });
        self.standing = standing;
    }
}

pub(super) struct OpenTurn {
    turn: TurnId,
    pub(super) began: Instant,
}

impl OpenTurn {
    pub(super) fn lasted(&self) -> Millis {
        Millis::of(u64::try_from(self.began.elapsed().as_millis()).unwrap_or(u64::MAX))
    }
}

/// The program a conversation speaks to now, or spoke to last.
#[derive(Default)]
pub(super) struct ProgramNow(Mutex<Option<RunningProgram>>);

#[derive(Clone)]
pub(super) struct RunningProgram {
    pub(super) session: String,
    /// The setting it was started under.
    pub(super) asking: Asking,
    /// It was looked at while every write was to ask, and nothing it keeps let one go.
    pub(super) was_seen_to_ask: Arc<AtomicBool>,
    /// Set before Atlas ends it, so its end is told as asked for.
    pub(super) was_asked: Arc<AtomicBool>,
    /// Set before the first request to end it, and for good: whatever becomes of that, nobody goes on with it.
    pub(super) is_ending: Arc<AtomicBool>,
    /// It was asked to end, and was not seen to.
    pub(super) went_on: Arc<AtomicBool>,
    /// Its end was seen, whoever asked for it and however late.
    pub(super) has_ended: Arc<AtomicBool>,
}

pub(super) fn locked<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(PoisonError::into_inner)
}

impl ProgramNow {
    pub(super) fn get(&self) -> Option<RunningProgram> {
        locked(&self.0).clone()
    }

    pub(super) fn set(&self, program: RunningProgram) {
        *locked(&self.0) = Some(program);
    }
}

impl RunningProgram {
    pub(super) fn new(session: String, asking: Asking) -> Self {
        Self {
            session,
            asking,
            was_seen_to_ask: Arc::default(),
            was_asked: Arc::default(),
            is_ending: Arc::default(),
            went_on: Arc::default(),
            has_ended: Arc::default(),
        }
    }

    pub(super) fn end(&self, programs: &dyn Programs, how: End) -> Result<Tree, String> {
        self.was_asked.store(true, Ordering::Release);
        self.is_ending.store(true, Ordering::Release);
        let became = programs.end(&self.session, how);
        let went_on = became
            .as_ref()
            .map_or(true, |tree| *tree == Tree::StillRuns);
        self.went_on.store(went_on, Ordering::Release);
        became
    }
}

/// Which program would hear it. Another start would have replaced the one a press was made for.
#[derive(PartialEq, Eq)]
pub(crate) struct ProgramSeen {
    program: Option<String>,
    runtime_id: String,
    vault: String,
}

impl ProgramSeen {
    pub(super) fn recorded(&self, conversation: &str) -> Record {
        recorded(conversation, &self.runtime_id, &self.vault)
    }
}

/// What a line of the act log says of a conversation, by which a later Atlas can tell which agent it was
/// and in which project.
pub(super) fn recorded(conversation: &str, runtime_id: &str, vault: &str) -> Record {
    Record::default()
        .name("name", runtime_id)
        .name("conversation", conversation)
        .in_repository(Path::new(vault))
}

impl HeldConversation {
    /// It takes no new turn, no allow without a person, and no page that was loaded again.
    pub(super) fn is_ending(&self) -> bool {
        let program = self.program.get();
        program.is_some_and(|program| program.is_ending.load(Ordering::Acquire))
    }

    pub(super) fn went_on(&self) -> bool {
        let program = self.program.get();
        program.is_some_and(|program| program.went_on.load(Ordering::Acquire))
    }

    /// It was asked to end, and nobody has seen its end yet.
    pub(super) fn may_still_run(&self) -> bool {
        let has_ended = |program: RunningProgram| program.has_ended.load(Ordering::Acquire);
        self.went_on() && !self.program.get().is_some_and(has_ended)
    }

    pub(super) fn program_seen(&self) -> ProgramSeen {
        ProgramSeen {
            program: self.program.get().map(|program| program.session),
            runtime_id: self.runtime_id.clone(),
            vault: self.vault.clone(),
        }
    }

    pub(super) fn card(&self, id: AskId) -> Option<Arc<Card>> {
        let known = locked(&self.known);
        known.cards.iter().find(|card| card.id == id).cloned()
    }

    pub(super) fn show(&self, item: ConversationItem) {
        show(&self.shown, item);
    }
}

pub(super) fn show(shown: &StreamOwner<AgentConversation>, item: ConversationItem) {
    if let Err(error) = shown.publish(item) {
        log::warn!("a change of a conversation was not shown: {error}");
    }
}

/// How many agents may run in conversations the app holds, each a few programs of some hundred megabytes.
pub(super) const MOST_AGENTS: usize = 40;

/// The place of a program that starts, until a conversation speaks to it.
pub(super) struct TakenPlace(Conversations);

impl Drop for TakenPlace {
    fn drop(&mut self) {
        self.0.0.starting.fetch_sub(1, Ordering::Release);
    }
}

impl Conversations {
    /// `None` where as many run as may.
    pub(super) fn take_a_place(&self) -> Option<TakenPlace> {
        // One lock, or two starts would take the last place. The starting are read first: one that runs
        // meanwhile is then counted twice, and never missed.
        let held = locked(&self.0.held);
        let starting = self.0.starting.load(Ordering::Acquire);
        let may_run = |held: &&Arc<HeldConversation>| {
            locked(&held.known).standing != Standing::NoProgram || held.may_still_run()
        };
        let running = held.values().filter(may_run).count();
        if starting + running >= MOST_AGENTS {
            return None;
        }
        self.0.starting.fetch_add(1, Ordering::Relaxed);
        Some(TakenPlace(self.clone()))
    }

    pub fn begun_with(needs: NeedsOfConversations) -> Self {
        Self::of_needs(Some(needs))
    }

    fn of_needs(needs: Option<NeedsOfConversations>) -> Self {
        Self(Arc::new(Shared {
            needs,
            held: Mutex::default(),
            starting: AtomicUsize::new(0),
            // Until the page tells the person's setting, every write asks.
            asking: Mutex::new(Asking::EveryWrite),
            closings: Mutex::default(),
            pages: Mutex::default(),
        }))
    }

    /// The conversations of `app`, or none that can be begun where the app has not set them up.
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let held = app.try_state::<Self>();
        held.map_or_else(|| Self::of_needs(None), |held| held.inner().clone())
    }

    pub(super) fn needs(&self) -> Option<&NeedsOfConversations> {
        self.0.needs.as_ref()
    }

    pub(super) fn get(&self, id: &str) -> Option<Arc<HeldConversation>> {
        locked(&self.0.held).get(id).cloned()
    }

    pub(super) fn all(&self) -> Vec<Arc<HeldConversation>> {
        locked(&self.0.held).values().cloned().collect()
    }

    pub(super) fn keep(&self, conversation: Arc<HeldConversation>) {
        let id = conversation.id.clone();
        locked(&self.0.held).insert(id, conversation);
    }

    /// Lets it go: its program ends, and its turn with it.
    pub(super) fn let_go(&self, id: &str) -> Option<Arc<HeldConversation>> {
        locked(&self.0.held).remove(id)
    }

    /// The page of `window` is gone. What it was ending ends for good: it alone would have asked again.
    pub fn page_gone(&self, window: &str) {
        *locked(&self.0.pages).entry(window.to_string()).or_default() += 1;
        let gone: Vec<_> = {
            let mut held = locked(&self.0.held);
            let is_left = |conversation: &HeldConversation| {
                conversation.window == window && conversation.is_ending()
            };
            held.extract_if(|_, conversation| is_left(conversation))
                .collect()
        };
        drop(gone);
    }

    /// Whether the page its window shows now was told of it, and so hears what it does.
    pub(super) fn has_a_page(&self, conversation: &HeldConversation) -> bool {
        conversation.page.load(Ordering::Acquire) == self.pages_of(&conversation.window)
    }

    /// Tells a page of a window apart from the one loaded after it.
    pub(super) fn pages_of(&self, window: &str) -> u32 {
        let pages = locked(&self.0.pages);
        pages.get(window).copied().unwrap_or_default()
    }

    /// No page comes back for the conversations of a closed window.
    pub fn window_closed(&self, window: &str) {
        self.page_gone(window);
        *locked(&self.0.closings)
            .entry(window.to_string())
            .or_default() += 1;
        let gone: Vec<_> = {
            let mut held = locked(&self.0.held);
            held.extract_if(|_, conversation| conversation.window == window)
                .collect()
        };
        drop(gone);
    }

    pub(super) fn programs_in_app(&self) -> Vec<String> {
        let needs = self.0.needs.as_ref();
        Switch::ConversationsInApp.programs(needs.and_then(|needs| needs.data_folder.as_deref()))
    }

    /// Tells a window apart from one of the same label that was closed before.
    pub(super) fn closings_of(&self, window: &str) -> u32 {
        let closings = locked(&self.0.closings);
        closings.get(window).copied().unwrap_or_default()
    }

    /// Whether the undo of a turn of this agent's conversation goes on, whatever page comes and goes.
    pub fn hold(&self, session: &str) -> bool {
        let is_it =
            |held: &Arc<HeldConversation>| locked(&held.known).session.as_deref() == Some(session);
        locked(&self.0.held).values().any(is_it)
    }

    pub(super) fn asking(&self) -> Asking {
        *locked(&self.0.asking)
    }

    /// Takes the person's setting for every conversation, those begun later too.
    pub(super) fn ask(&self, asking: Asking) {
        // Under the lock, so one that begins meanwhile takes the old setting and is told the new one, or
        // takes the new one.
        let mut setting = locked(&self.0.asking);
        *setting = asking;
        for conversation in self.all() {
            conversation.handle.ask(asking);
        }
    }

    /// Keeps `conversation` under the setting as it stands at that moment.
    pub(super) fn keep_asking(&self, conversation: Arc<HeldConversation>) {
        let setting = locked(&self.0.asking);
        conversation.handle.ask(*setting);
        self.keep(conversation);
    }
}
