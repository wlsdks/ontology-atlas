//! The undo of a conversation's turns: a copy before the request goes, a group after its writes, one
//! step at a time in the order the conversation told them.

use std::time::{SystemTime, UNIX_EPOCH};

use agent_undo::{NextScan, ToolMay, ToolsAtWork};
use tokio::sync::{mpsc, oneshot};
use turn_engine::{CallMay, TurnId, UndoStep, UndoTaken};

use crate::blocking::run_blocking;
use crate::vault::{begin_turn, store_of};

/// The steps of the calls that may begin or end while the folder is read. Past it a step is lost, and
/// with it no more than whose a change is said to be.
const WAITING_STEPS: usize = 1024;

/// A step, and when the conversation told it.
#[derive(Debug)]
enum Told {
    /// The agent's own name for the conversation, by which its undo is kept.
    Conversation(String),
    Step(UndoStep, i64),
    /// The program is to be let write by this call: answered once what others saved until now is set
    /// apart.
    BeforeWrite(Option<String>, i64, oneshot::Sender<Behind>),
}

/// What stands behind a write about to be let go.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Behind {
    /// An open turn of the undo store, which can put it back.
    Undo,
    Nothing,
}

/// Where a conversation tells its undo. Dropped, the open turn is ended.
#[derive(Debug, Clone)]
pub(super) struct UndoOfTurns(mpsc::Sender<Told>);

struct OpenTurn {
    turn: TurnId,
    /// As the store names it.
    named: String,
    tools: ToolsAtWork,
}

struct Undo {
    vault: String,
    /// Empty until the agent named it, which is before its first turn.
    conversation: String,
    open: Option<OpenTurn>,
    /// Asked for and not yet read. More closes asked for meanwhile are this same one.
    is_group_due: bool,
}

fn now_ms() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |since| {
        i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
    })
}

const fn may(may: CallMay) -> ToolMay {
    match may {
        CallMay::OnlyRead => ToolMay::OnlyRead,
        CallMay::Write => ToolMay::Write,
    }
}

impl UndoOfTurns {
    pub(super) fn kept_in(vault: String) -> Self {
        let (tell, steps) = mpsc::channel(WAITING_STEPS);
        let undo = Undo {
            vault,
            conversation: String::new(),
            open: None,
            is_group_due: false,
        };
        drop(tauri::async_runtime::spawn(undo.keep(steps)));
        Self(tell)
    }

    pub(super) fn is_of(&self, conversation: &str) {
        self.send(Told::Conversation(conversation.to_string()));
    }

    pub(super) fn tell(&self, step: UndoStep) {
        self.send(Told::Step(step, now_ms()));
    }

    fn send(&self, told: Told) {
        if self.0.try_send(told).is_err() {
            log::warn!("agent undo: a step of a turn was lost");
        }
    }

    /// Before the program may write by `call`. Without an open turn there is nothing to set apart.
    pub(super) async fn before_write(&self, call: Option<String>) -> Behind {
        let (done, is_done) = oneshot::channel();
        let told = Told::BeforeWrite(call, now_ms(), done);
        if self.0.send(told).await.is_err() {
            return Behind::Nothing;
        }
        is_done.await.unwrap_or(Behind::Nothing)
    }
}

impl Undo {
    async fn keep(mut self, mut steps: mpsc::Receiver<Told>) {
        loop {
            // A group is read once every step told so far was taken, so closes in a row are one.
            let told = match steps.try_recv() {
                Ok(told) => Some(told),
                Err(_) if self.is_group_due => {
                    self.close_group().await;
                    continue;
                }
                Err(_) => steps.recv().await,
            };
            match told {
                Some(Told::Conversation(named)) => {
                    self.end().await;
                    self.conversation = named;
                }
                Some(Told::Step(step, at)) => self.take(step, at).await,
                Some(Told::BeforeWrite(call, at, done)) => {
                    if let Some(call) = call {
                        self.set_others_apart(&call, at).await;
                    }
                    let _ = done.send(self.behind().await);
                }
                None => return self.end().await,
            }
        }
    }

    async fn take(&mut self, step: UndoStep, at: i64) {
        match step {
            UndoStep::Begin { turn, taken } => {
                self.end().await;
                let _ = taken.send(self.begin(turn).await);
            }
            UndoStep::CallBegan { call, may: does } => {
                if let Some(open) = &mut self.open {
                    open.tools.began(call.as_str(), may(does), at);
                }
            }
            UndoStep::CallEnded { call, may: does } => {
                if let Some(open) = &mut self.open {
                    open.tools.ended(call.as_str(), may(does));
                }
            }
            UndoStep::CloseGroup => self.is_group_due = self.open.is_some(),
            UndoStep::End { turn } => {
                if self.open.as_ref().is_some_and(|open| open.turn == turn) {
                    self.end().await;
                }
            }
        }
    }

    async fn begin(&mut self, turn: TurnId) -> UndoTaken {
        let (vault, conversation) = (self.vault.clone(), self.conversation.clone());
        let since = now_ms();
        let begun = run_blocking(move || {
            let (_, opened) = begin_turn(&vault, &conversation, false)?;
            Ok(opened.turn_id)
        });
        match begun.await {
            Ok(named) => {
                self.open = Some(OpenTurn {
                    turn,
                    named,
                    tools: ToolsAtWork::since_snapshot(since),
                });
                UndoTaken::Ready
            }
            Err(reason) => UndoTaken::Unavailable { reason },
        }
    }

    async fn set_others_apart(&mut self, call: &str, at: i64) {
        if self.is_group_due {
            self.close_group().await;
        }
        let Some(open) = &mut self.open else {
            return;
        };
        open.tools.began(call, ToolMay::Write, at);
        if !open.tools.sets_others_apart_before(call) {
            return;
        }
        open.tools.is_held(call);
        self.close_group().await;
        if let Some(open) = &mut self.open {
            open.tools.let_go(call, now_ms());
        }
    }

    /// Asked of the store itself: a second program on the same conversation closes this turn there.
    async fn behind(&self) -> Behind {
        let Some(open) = &self.open else {
            return Behind::Nothing;
        };
        let (vault, conversation) = (self.vault.clone(), self.conversation.clone());
        let named = open.named.clone();
        let is_open = run_blocking(move || {
            let (store, _) = store_of(&vault)?;
            Ok(store.is_turn_open(&conversation, &named))
        });
        if is_open.await == Ok(true) {
            Behind::Undo
        } else {
            Behind::Nothing
        }
    }

    async fn close_group(&mut self) {
        self.is_group_due = false;
        let Some(open) = &mut self.open else {
            return;
        };
        let (vault, conversation) = (self.vault.clone(), self.conversation.clone());
        let (named, began) = (open.named.clone(), now_ms());
        let NextScan {
            join_latest,
            window,
        } = open.tools.next_scan(began);
        let closed = run_blocking(move || {
            let (store, _) = store_of(&vault)?;
            let closed = store.close_group(&conversation, &named, join_latest, window);
            closed.map(drop).map_err(|error| error.to_string())
        });
        match closed.await {
            Ok(()) => open.tools.scanned(began, now_ms()),
            Err(error) => {
                log::warn!("agent undo: a group was not closed: {error}");
                open.tools.not_scanned();
            }
        }
    }

    async fn end(&mut self) {
        self.is_group_due = false;
        let Some(open) = self.open.take() else {
            return;
        };
        let (vault, conversation) = (self.vault.clone(), self.conversation.clone());
        let NextScan {
            join_latest,
            window,
        } = open.tools.next_scan(now_ms());
        let ended = run_blocking(move || {
            let (store, _) = store_of(&vault)?;
            let ended = store.end_turn(&conversation, &open.named, join_latest, window);
            ended.map_err(|error| error.to_string())
        });
        if let Err(error) = ended.await {
            log::warn!("agent undo: a turn was not closed: {error}");
        }
    }
}
