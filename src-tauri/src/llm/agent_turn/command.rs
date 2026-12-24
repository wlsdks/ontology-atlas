//! The agent turn in the app: `agent_turn` runs one turn on the blocking pool and streams its
//! events over a channel; `agent_turn_gate` answers whether Ask before every write is on, which a
//! write waits for.
//!
//! A turn belongs to the window that started it. Its ticket is one `llm_chat_prepare` made, so
//! Stop (`llm_chat_cancel`), a reloaded or closed window and quitting reach it the way they reach
//! every other model request (`end_requests_of`). Stopped, a turn sends nothing more: a send in flight
//! is dropped and its end recorded, a waiting gate answers nothing, and a tool call in flight
//! finishes and its reply goes nowhere.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use agent_writes::Asking;
use futures_util::future::{Either, select};
use tauri::ipc::Channel;
use tokio::sync::oneshot;

use super::ordered_json;
use super::outbound::{Keychain, Keys, LoggedOutbound};
use super::protocol::{
    AgentTurnEvent, AgentTurnEventBody, AgentTurnRequest, ProviderName, TurnErrorCode,
};
use super::rounds::{Ports, Sink, StopFlag, run_turn};
use super::server_tools::BridgeServer;
use super::write_gate::{ANSWER_WITHIN, AskedPage, WriteGate};
use crate::coded_error::coded;
use crate::llm::folder_side::{Conversation, FolderSide, InstalledFolderSide, WriteToHold};
use crate::llm::logged::{Network, Transport};
use crate::llm::requests;
use crate::llm::verify::wrong_target;

/// The panel's system prompt, the question and the screen block together. The longest prompt
/// the panel writes, Build from code's, is a few tens of kilobytes.
const MAX_REQUEST_BYTES: usize = 256 * 1024;
/// A conversation id and a vault path are keys and paths, never prose.
const MAX_NAME_BYTES: usize = 4 * 1024;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Nothing guarded here can be left half-written by a panic.
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The question a write waits on and the answer it got.
#[derive(Default)]
struct GateSlot {
    waiting: Option<u32>,
    answer: Option<Asking>,
}

/// One running turn: who owns it, and every way it is stopped or answered.
pub(super) struct TurnControl {
    window: String,
    request_id: String,
    conversation: String,
    /// What the runner checks between steps.
    stop: StopFlag,
    halted: AtomicBool,
    /// Ends the send in flight at once.
    send_stop: Mutex<Option<oneshot::Sender<()>>>,
    gate: Mutex<GateSlot>,
    gate_changed: Condvar,
}

impl TurnControl {
    pub(super) fn new(window: &str, request_id: &str, conversation: &str) -> Self {
        Self {
            window: window.to_string(),
            request_id: request_id.to_string(),
            conversation: conversation.to_string(),
            stop: StopFlag::default(),
            halted: AtomicBool::new(false),
            send_stop: Mutex::new(None),
            gate: Mutex::new(GateSlot::default()),
            gate_changed: Condvar::new(),
        }
    }

    /// Stop, a reload or a closed window: the send in flight ends, a waiting gate gives up, and
    /// a turn waiting to start gives up too.
    pub(super) fn halt(&self) {
        self.halted.store(true, Ordering::SeqCst);
        self.stop.request();
        if let Some(sender) = lock(&self.send_stop).take() {
            let _ = sender.send(());
        }
        drop(lock(&self.gate));
        self.gate_changed.notify_all();
        drop(lock(&TURNS.lists));
        TURNS.ended.notify_all();
    }

    fn conversation(&self) -> Conversation<'_> {
        Conversation {
            window: &self.window,
            id: &self.conversation,
        }
    }

    pub(super) fn is_halted(&self) -> bool {
        self.halted.load(Ordering::SeqCst)
    }

    /// The signal the next send stops on; already fired when the turn is halted.
    pub(super) fn arm_send(&self) -> oneshot::Receiver<()> {
        let (sender, receiver) = oneshot::channel();
        *lock(&self.send_stop) = Some(sender);
        // `halt` sets the flag before it takes the sender, so one of the two fires it.
        if self.is_halted()
            && let Some(sender) = lock(&self.send_stop).take()
        {
            let _ = sender.send(());
        }
        receiver
    }

    /// Takes the answer only for the question that waits, and only once.
    fn answer(&self, question: u32, asking: Asking) -> bool {
        let mut slot = lock(&self.gate);
        if slot.waiting != Some(question) || slot.answer.is_some() {
            return false;
        }
        slot.answer = Some(asking);
        self.gate_changed.notify_all();
        true
    }
}

impl AskedPage for TurnControl {
    fn expect_answer(&self, question: u32) {
        *lock(&self.gate) = GateSlot {
            waiting: Some(question),
            answer: None,
        };
    }

    /// Silence is never an answer that lets a write pass, and an answer that comes late finds no
    /// question.
    fn wait_answer(&self, question: u32, within: Duration) -> Option<Asking> {
        let until = Instant::now() + within;
        let mut slot = lock(&self.gate);
        loop {
            if self.is_halted() {
                *slot = GateSlot::default();
                return None;
            }
            if slot.waiting == Some(question)
                && let Some(asking) = slot.answer.take()
            {
                slot.waiting = None;
                return Some(asking);
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                log::warn!("the page never said whether every write is asked about: this one is");
                *slot = GateSlot::default();
                return Some(Asking::EveryWrite);
            }
            slot = self
                .gate_changed
                .wait_timeout(slot, left)
                .unwrap_or_else(std::sync::PoisonError::into_inner)
                .0;
        }
    }
}

/// Every turn from its claimed ticket on: waiting to start, then running.
#[derive(Default)]
struct Lists {
    starting: Vec<Arc<TurnControl>>,
    running: Vec<Arc<TurnControl>>,
}

impl Lists {
    fn all(&self) -> impl Iterator<Item = &Arc<TurnControl>> {
        self.starting.iter().chain(&self.running)
    }
}

#[derive(Default)]
struct Turns {
    lists: Mutex<Lists>,
    /// A turn left the running list, or one was halted.
    ended: Condvar,
}

static TURNS: LazyLock<Turns> = LazyLock::new(Turns::default);

fn forget(list: &mut Vec<Arc<TurnControl>>, control: &Arc<TurnControl>) {
    list.retain(|turn| !Arc::ptr_eq(turn, control));
}

/// A turn's place in the starting list, so Stop and a reload reach it before it runs.
pub(super) struct Starting(Arc<TurnControl>);

impl Starting {
    pub(super) fn track(control: &Arc<TurnControl>) -> Self {
        lock(&TURNS.lists).starting.push(Arc::clone(control));
        Self(Arc::clone(control))
    }
}

impl Drop for Starting {
    fn drop(&mut self) {
        forget(&mut lock(&TURNS.lists).starting, &self.0);
    }
}

/// A turn's place in the running list, given back on every exit.
struct Running(Arc<TurnControl>);

impl Drop for Running {
    fn drop(&mut self) {
        forget(&mut lock(&TURNS.lists).running, &self.0);
        TURNS.ended.notify_all();
    }
}

/// One turn per conversation. A turn that was stopped is waited for, so Stop then Send never
/// meets the stopped turn's line; one still running refuses the second.
fn begin(control: &Arc<TurnControl>) -> Result<Running, String> {
    let mut lists = lock(&TURNS.lists);
    loop {
        if control.is_halted() {
            return Err(coded("cancelled", ""));
        }
        let same = lists.running.iter().find(|turn| {
            turn.window == control.window && turn.conversation == control.conversation
        });
        match same {
            None => break,
            Some(turn) if turn.is_halted() => {
                lists = TURNS
                    .ended
                    .wait(lists)
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
            }
            Some(_) => return Err(coded("agent-turn-running", "")),
        }
    }
    forget(&mut lists.starting, control);
    lists.running.push(Arc::clone(control));
    Ok(Running(Arc::clone(control)))
}

fn find_turn(window: &str, request_id: &str) -> Option<Arc<TurnControl>> {
    lock(&TURNS.lists)
        .all()
        .find(|turn| turn.window == window && turn.request_id == request_id)
        .cloned()
}

/// The answer to a question of this window's turn; `false` when it no longer waits.
pub(super) fn answer_gate(window: &str, request_id: &str, question: u32, asking: Asking) -> bool {
    find_turn(window, request_id).is_some_and(|turn| turn.answer(question, asking))
}

/// Halts the turn of this window that holds this ticket, started or not; `false` when there is
/// none.
pub(crate) fn stop_turn(window: &str, request_id: &str) -> bool {
    find_turn(window, request_id)
        .inspect(|turn| turn.halt())
        .is_some()
}

/// How many turns of this window the app still tracks, started or waiting to start.
#[cfg(test)]
pub(super) fn live_turns(window: &str) -> usize {
    lock(&TURNS.lists)
        .all()
        .filter(|turn| turn.window == window)
        .count()
}

/// A reloaded or closed window, or every window when the app quits: the page that asked is gone,
/// so its requests are cancelled and its agent turns end, started or not.
pub(crate) fn end_requests_of(window: Option<&str>) {
    requests::cancel_owner(window);
    let turns: Vec<Arc<TurnControl>> = lock(&TURNS.lists)
        .all()
        .filter(|turn| window.is_none_or(|label| turn.window == label))
        .cloned()
        .collect();
    for turn in turns {
        turn.halt();
    }
}

/// What a turn needs from the world besides the panel: the network, the key store, and the folder
/// with its tools. The app's are fixed; tests put loopback stand-ins here.
#[derive(Clone)]
pub(super) struct Deps {
    pub transport: Arc<dyn Transport>,
    pub keys: Arc<dyn Keys>,
    pub folder_side: InstalledFolderSide,
    pub answer_within: Duration,
}

impl Deps {
    fn installed(folder_side: InstalledFolderSide) -> Self {
        Self {
            transport: Arc::new(Network),
            keys: Arc::new(Keychain),
            folder_side,
            answer_within: ANSWER_WITHIN,
        }
    }
}

/// The checks that need no disk: sizes, and a vendor named with an address. The local model's
/// address, when the panel names none, is the default one.
fn check_request(turn: &AgentTurnRequest) -> Result<Option<String>, String> {
    let texts = turn.system.len() + turn.question.len() + turn.screen_context_block.len();
    if texts > MAX_REQUEST_BYTES {
        return Err(coded("request-too-large", MAX_REQUEST_BYTES));
    }
    let names = [
        Some(&turn.conversation_id),
        Some(&turn.vault_path),
        turn.base_url.as_ref(),
        turn.model.as_ref(),
    ];
    if names
        .iter()
        .flatten()
        .any(|name| name.len() > MAX_NAME_BYTES)
        || turn.conversation_id.trim().is_empty()
    {
        return Err(coded("request-invalid", ""));
    }
    match (turn.provider, &turn.base_url) {
        (ProviderName::Local, base_url) => {
            Ok(Some(base_url.clone().unwrap_or_else(|| {
                crate::llm::local_endpoint::LOCAL_DEFAULT_BASE_URL.to_string()
            })))
        }
        (vendor, Some(_)) => Err(wrong_target(vendor.word())),
        (_, None) => Ok(None),
    }
}

/// How far the event stream got, so a runner fault still ends it.
#[derive(Default)]
pub(super) struct Progress {
    last_seq: u32,
    ended: bool,
}

/// The panel's end of the turn: each event goes out as it happens, after the bookkeeping that
/// must precede it.
struct ChannelSink<'a> {
    channel: &'a Channel<AgentTurnEvent>,
    control: &'a TurnControl,
    folder_side: &'a dyn FolderSide,
    vault: &'a Path,
    progress: &'a Mutex<Progress>,
}

impl Sink for ChannelSink<'_> {
    fn emit(&mut self, event: AgentTurnEvent) {
        if let AgentTurnEventBody::WriteHeld {
            held_id,
            name,
            args,
            ..
        } = &event.body
        {
            self.folder_side.hold(WriteToHold {
                conversation: self.control.conversation(),
                vault: self.vault,
                id: held_id,
                name,
                arguments: ordered_json::to_text(&args.0),
            });
        }
        {
            let mut progress = lock(self.progress);
            progress.last_seq = event.seq;
            progress.ended = matches!(
                event.body,
                AgentTurnEventBody::Done
                    | AgentTurnEventBody::Cancelled
                    | AgentTurnEventBody::Error { .. }
            );
        }
        // A panel that can no longer hear the turn cannot answer it either: it stops.
        if self.channel.send(event).is_err() {
            self.control.halt();
        }
    }
}

/// The blocking part of a turn: every check that needs the disk, then the rounds.
fn run_in_app(
    turn: &AgentTurnRequest,
    base_url: Option<&str>,
    control: &Arc<TurnControl>,
    events: &Channel<AgentTurnEvent>,
    deps: &Deps,
    progress: &Mutex<Progress>,
) -> Result<(), String> {
    let folder_side = &*deps.folder_side;
    let vault = folder_side.granted_vault(&turn.vault_path)?;
    let _running = begin(control)?;
    // An unanswered card of the last turn is cancelled when the next one starts.
    folder_side.forget_held(control.conversation());
    let mut outbound = LoggedOutbound::new(
        &vault,
        turn.provider,
        base_url,
        control,
        &*deps.transport,
        &*deps.keys,
        folder_side,
    );
    let mut server = BridgeServer::new(
        folder_side,
        control.conversation(),
        turn.provider,
        &turn.vault_path,
    );
    let mut gate = WriteGate::new(
        &**control,
        deps.answer_within,
        folder_side,
        &turn.vault_path,
        &turn.conversation_id,
    );
    let mut sink = ChannelSink {
        channel: events,
        control,
        folder_side,
        vault: &vault,
        progress,
    };
    run_turn(
        turn,
        Ports {
            outbound: &mut outbound,
            server: &mut server,
            gate: &mut gate,
            sink: &mut sink,
        },
        &control.stop,
    );
    Ok(())
}

/// Runs one turn to its last event. `Err` only before the first event: a ticket of another
/// window, a vault that is not granted, a vendor named with an address, or a running turn.
pub(super) async fn drive(
    window: String,
    request_id: String,
    turn: AgentTurnRequest,
    events: Channel<AgentTurnEvent>,
    deps: Deps,
) -> Result<(), String> {
    let base_url = check_request(&turn)?;
    let mut ticket = requests::registry().claim(&window, &request_id)?;
    let control = Arc::new(TurnControl::new(
        &window,
        &request_id,
        &turn.conversation_id,
    ));
    let _starting = Starting::track(&control);
    let progress = Arc::new(Mutex::new(Progress::default()));
    let work = tauri::async_runtime::spawn_blocking({
        let control = Arc::clone(&control);
        let progress = Arc::clone(&progress);
        let events = events.clone();
        move || {
            run_in_app(
                &turn,
                base_url.as_deref(),
                &control,
                &events,
                &deps,
                &progress,
            )
        }
    });
    let finished = match select(work, &mut ticket.receiver).await {
        Either::Left((finished, _)) => finished,
        Either::Right((_, work)) => {
            control.halt();
            work.await
        }
    };
    drop(ticket);
    if let Ok(result) = finished {
        result
    } else {
        // A panic in the runner: the panel still gets a last event, and nothing more is sent.
        // Its message stays here; it may quote anything the runner held.
        control.halt();
        let progress = lock(&progress);
        if progress.ended {
            return Ok(());
        }
        if progress.last_seq == 0 {
            return Err(coded("request-failed", ""));
        }
        let _ = events.send(AgentTurnEvent {
            seq: progress.last_seq + 1,
            body: AgentTurnEventBody::Error {
                code: TurnErrorCode::Failed,
                detail: None,
            },
        });
        Ok(())
    }
}

/// One question to the agent, asked after the person pressed Send. The answer arrives as events
/// on `events`; the last is `done`, `cancelled` or `error`.
#[tauri::command(async)]
pub async fn agent_turn(
    window: tauri::WebviewWindow,
    folder_side: tauri::State<'_, InstalledFolderSide>,
    request_id: String,
    turn: AgentTurnRequest,
    events: Channel<AgentTurnEvent>,
) -> Result<(), String> {
    let deps = Deps::installed(Arc::clone(&folder_side));
    drive(window.label().to_string(), request_id, turn, events, deps).await
}

/// The page's answer to a `settingAsked` its turn waits on; `false` when that question no longer
/// waits.
#[tauri::command]
pub fn agent_turn_gate(
    window: tauri::WebviewWindow,
    request_id: String,
    question: u32,
    asks_every_write: bool,
) -> bool {
    let asking = if asks_every_write {
        Asking::EveryWrite
    } else {
        Asking::ByTheRule
    };
    answer_gate(window.label(), &request_id, question, asking)
}
