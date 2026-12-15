//! The agent turn in the app: `agent_turn` runs one turn on the blocking pool and streams its
//! events over a channel; `agent_turn_gate` answers the question a gated tool call waits on.
//!
//! A turn belongs to the window that started it. Its ticket is one `llm_chat_prepare` made, so
//! Stop (`llm_chat_cancel`), a reloaded or closed window and quitting reach it the way they reach
//! every other model request (`end_window`). Stopped, a turn sends nothing more: a send in flight
//! is dropped and its line finalized, a waiting gate answers nothing, and a tool call in flight
//! finishes and its reply goes nowhere.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, LazyLock, Mutex, MutexGuard};

use futures_util::future::{select, Either};
use tauri::ipc::Channel;
use tokio::sync::oneshot;

use super::ordered_json;
use super::outbound::{provider_word, Keychain, Keys, LoggedOutbound, Network, Transport};
use super::protocol::{
    AgentTurnEvent, AgentTurnEventBody, AgentTurnRequest, GateAnswer, ProviderName, TurnErrorCode,
};
use super::rounds::{run_turn, Gate, Ports, Sink, StopFlag};
use super::server_tools::BridgeServer;
use super::tool_branches::GateQuestion;
use crate::coded_error::coded;
use crate::llm::requests;
use crate::llm::verify::wrong_target;
use crate::vault_agent_tools::{self, Conversations, Program};

/// The panel's system prompt, the question and the screen block together. The longest prompt
/// the panel writes, Build from code's, is a few tens of kilobytes.
const MAX_REQUEST_BYTES: usize = 256 * 1024;
/// A conversation id and a vault path are keys and paths, never prose.
const MAX_NAME_BYTES: usize = 4 * 1024;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // Nothing guarded here can be left half-written by a panic.
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The call a gate waits on and the answer it got.
#[derive(Default)]
struct GateSlot {
    waiting: Option<String>,
    answer: Option<GateAnswer>,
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
    pub(super) fn new(window: &str, request_id: &str, conversation: &str) -> TurnControl {
        TurnControl {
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

    pub(super) fn is_halted(&self) -> bool {
        self.halted.load(Ordering::SeqCst)
    }

    /// The signal the next send stops on; already fired when the turn is halted.
    pub(super) fn arm_send(&self) -> oneshot::Receiver<()> {
        let (sender, receiver) = oneshot::channel();
        *lock(&self.send_stop) = Some(sender);
        // `halt` sets the flag before it takes the sender, so one of the two fires it.
        if self.is_halted() {
            if let Some(sender) = lock(&self.send_stop).take() {
                let _ = sender.send(());
            }
        }
        receiver
    }

    /// Set before the `toolCall` event leaves, so an answer can never arrive before its question.
    fn expect_answer(&self, call_id: &str) {
        let mut slot = lock(&self.gate);
        slot.waiting = Some(call_id.to_string());
        slot.answer = None;
    }

    /// Takes the answer only for the call that waits, and only once.
    fn answer(&self, call_id: &str, answer: GateAnswer) -> bool {
        let mut slot = lock(&self.gate);
        if slot.waiting.as_deref() != Some(call_id) || slot.answer.is_some() {
            return false;
        }
        slot.answer = Some(answer);
        self.gate_changed.notify_all();
        true
    }

    /// Waits for the answer to `call_id` with no timer: silence is never taken as an answer.
    fn wait_answer(&self, call_id: &str) -> Option<GateAnswer> {
        let mut slot = lock(&self.gate);
        loop {
            if self.is_halted() {
                *slot = GateSlot::default();
                return None;
            }
            if slot.waiting.as_deref() == Some(call_id) {
                if let Some(answer) = slot.answer.take() {
                    slot.waiting = None;
                    return Some(answer);
                }
            }
            slot = self
                .gate_changed
                .wait(slot)
                .unwrap_or_else(|poisoned| poisoned.into_inner());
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
    pub(super) fn track(control: &Arc<TurnControl>) -> Starting {
        lock(&TURNS.lists).starting.push(Arc::clone(control));
        Starting(Arc::clone(control))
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
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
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

/// The answer to a gated call of this window's turn; `false` when no such call waits.
pub(super) fn answer_gate(
    window: &str,
    request_id: &str,
    call_id: &str,
    answer: GateAnswer,
) -> bool {
    find_turn(window, request_id).is_some_and(|turn| turn.answer(call_id, answer))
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
/// so its requests are cancelled, its agent turns end, started or not, and its tool children go.
pub(crate) fn end_window(window: Option<&str>) {
    requests::cancel_owner(window);
    let turns: Vec<Arc<TurnControl>> = lock(&TURNS.lists)
        .all()
        .filter(|turn| window.is_none_or(|label| turn.window == label))
        .cloned()
        .collect();
    for turn in turns {
        turn.halt();
    }
    vault_agent_tools::close_window(window);
}

/// What a turn needs from the world besides the panel: the network, the key store and the
/// tool server's program. The app's are fixed; tests put loopback stand-ins here.
#[derive(Clone)]
pub(super) struct Deps {
    pub transport: Arc<dyn Transport>,
    pub keys: Arc<dyn Keys>,
    pub program: Arc<dyn Fn() -> Result<Program, String> + Send + Sync>,
}

impl Deps {
    fn installed(provider: ProviderName) -> Deps {
        Deps {
            transport: Arc::new(Network),
            keys: Arc::new(Keychain),
            program: Arc::new(move || {
                vault_agent_tools::bundled_program(Some(provider_word(provider)))
            }),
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
        (vendor, Some(_)) => Err(wrong_target(provider_word(vendor))),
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
    conversations: &'a Conversations,
    vault: &'a Path,
    progress: &'a Mutex<Progress>,
}

impl Sink for ChannelSink<'_> {
    fn emit(&mut self, mut event: AgentTurnEvent) {
        match &mut event.body {
            AgentTurnEventBody::ToolCall {
                call_id,
                gate: Some(_),
                ..
            } => self.control.expect_answer(call_id),
            AgentTurnEventBody::WriteHeld {
                held_id,
                name,
                args,
                ..
            } => self.conversations.hold(
                &self.control.window,
                &self.control.conversation,
                self.vault,
                held_id,
                name,
                ordered_json::to_text(&args.0),
            ),
            // A vendor that echoed the key had it taken out of its answer; its sentence goes too.
            AgentTurnEventBody::Error { detail, .. }
                if detail
                    .as_deref()
                    .is_some_and(|text| text.contains(super::outbound::KEY_REMOVED)) =>
            {
                *detail = None;
            }
            _ => {}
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

struct PanelGate<'a>(&'a TurnControl);

impl Gate for PanelGate<'_> {
    fn ask(&mut self, question: &GateQuestion<'_>) -> Option<GateAnswer> {
        self.0.wait_answer(question.call_id)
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
    let vault = crate::git::validate_vault_dir(&turn.vault_path)?;
    let _running = begin(control)?;
    let conversations = vault_agent_tools::conversations();
    // An unanswered card of the last turn is cancelled when the next one starts.
    conversations.forget_held(&control.window, &control.conversation);
    let mut outbound = LoggedOutbound::new(
        &vault,
        turn.provider,
        base_url,
        control,
        &*deps.transport,
        &*deps.keys,
    );
    let mut server = BridgeServer::new(
        conversations,
        &*deps.program,
        &control.window,
        &control.conversation,
        &turn.vault_path,
    );
    let mut gate = PanelGate(control);
    let mut sink = ChannelSink {
        channel: events,
        control,
        conversations,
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
    match finished {
        Ok(result) => result,
        Err(fault) => {
            // A panic in the runner: the panel still gets a last event, and nothing more is sent.
            control.halt();
            let progress = lock(&progress);
            if progress.ended {
                return Ok(());
            }
            if progress.last_seq == 0 {
                return Err(coded("request-failed", fault));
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
}

/// One question to the agent, asked after the person pressed Send. The answer arrives as events
/// on `events`; the last is `done`, `cancelled` or `error`.
#[tauri::command(async)]
pub async fn agent_turn(
    window: tauri::WebviewWindow,
    request_id: String,
    turn: AgentTurnRequest,
    events: Channel<AgentTurnEvent>,
) -> Result<(), String> {
    let deps = Deps::installed(turn.provider);
    drive(window.label().to_string(), request_id, turn, events, deps).await
}

/// The panel's answer to the `toolCall` its turn waits on; `false` when no such call waits.
#[tauri::command]
pub fn agent_turn_gate(
    window: tauri::WebviewWindow,
    request_id: String,
    call_id: String,
    answer: GateAnswer,
) -> bool {
    answer_gate(window.label(), &request_id, &call_id, answer)
}
