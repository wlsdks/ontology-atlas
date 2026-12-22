//! Which JSON-RPC requests each side of a conversation still waits on: the agent's to its page,
//! and the page's prompts to the agent. An agent that asks with no page is ended.

use super::AcpSessions;
use super::ending::Ending;
use super::registry::{Exchange, Holder, Opening, Turn};
use crate::child_process::process_key::ProcessKey;
use serde::Deserialize;
use std::borrow::Cow;

/// The request that starts an agent's turn; the turn lasts until the agent answers it.
const PROMPT_METHOD: &str = "session/prompt";
/// The requests that open a conversation, new or past.
const OPENING_METHODS: [&str; 2] = ["session/new", "session/load"];

/// A JSON-RPC request id as written: a number and a string never name the same request.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(untagged)]
pub(super) enum RequestId {
    Number(serde_json::Number),
    Text(String),
}

/// The parts of a JSON-RPC message that say whether it asks or answers.
#[derive(Deserialize)]
struct Envelope<'a> {
    id: Option<RequestId>,
    #[serde(borrow)]
    method: Option<Cow<'a, str>>,
}

pub(super) enum Message {
    /// A request that starts a turn.
    Prompt(RequestId),
    /// A request that opens a conversation.
    Opening(RequestId),
    Request(RequestId),
    Response(RequestId),
    Other,
}

impl Message {
    pub(super) fn read(line: &str) -> Self {
        match serde_json::from_str::<Envelope<'_>>(line) {
            Ok(Envelope {
                id: Some(id),
                method: Some(method),
            }) if method == PROMPT_METHOD => Self::Prompt(id),
            Ok(Envelope {
                id: Some(id),
                method: Some(method),
            }) if OPENING_METHODS.contains(&&*method) => Self::Opening(id),
            Ok(Envelope {
                id: Some(id),
                method: Some(_),
            }) => Self::Request(id),
            Ok(Envelope {
                id: Some(id),
                method: None,
            }) => Self::Response(id),
            _ => Self::Other,
        }
    }
}

impl AcpSessions {
    /// Applies `change` to the session's exchange; `None` when the session is gone.
    fn with_exchange<T>(
        &self,
        session_id: &str,
        change: impl FnOnce(&mut Exchange) -> T,
    ) -> Result<Option<T>, String> {
        Ok(self
            .handle(session_id)?
            .map(|handle| change(&mut handle.exchange())))
    }

    /// Notes a line the agent wrote, before the page can see it: a request is recorded, or ends an
    /// orphaned session, since no screen will answer it; an answer to a prompt ends that turn, and
    /// an orphan's last turn ends the orphan, since no page will prompt it again.
    pub(super) fn agent_said(
        &self,
        session_id: &str,
        line: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        match Message::read(line) {
            Message::Request(id) | Message::Opening(id) | Message::Prompt(id) => {
                let Some(handle) = self.handle(session_id)? else {
                    return Ok(());
                };
                let holder = {
                    let mut exchange = handle.exchange();
                    exchange.unanswered.insert(id);
                    exchange.holder
                };
                match holder {
                    Holder::Page => Ok(()),
                    Holder::Orphaned => {
                        self.end_each(Ending::one(session_id, handle.key), terminate)
                    }
                }
            }
            Message::Response(id) => {
                let Some(handle) = self.handle(session_id)? else {
                    return Ok(());
                };
                let no_turn_left = {
                    let mut exchange = handle.exchange();
                    if matches!(&exchange.opening, Opening::Asked(asked) if *asked == id) {
                        exchange.opening = Opening::Answered;
                    }
                    exchange.prompts.remove(&id)
                        && exchange.holder == Holder::Orphaned
                        && exchange.turn() == Turn::Idle
                };
                if no_turn_left {
                    self.end_each(Ending::one(session_id, handle.key), terminate)
                } else {
                    Ok(())
                }
            }
            Message::Other => Ok(()),
        }
    }

    /// Before a page line is queued: a prompt, or the request that opens the conversation, is in
    /// flight from now on, so the agent's answer, however fast, finds it recorded.
    pub(super) fn page_sending(&self, session_id: &str, message: &Message) -> Result<(), String> {
        match message {
            Message::Prompt(id) => self
                .with_exchange(session_id, |exchange| exchange.prompts.insert(id.clone()))
                .map(drop),
            Message::Opening(id) => self
                .with_exchange(session_id, |exchange| {
                    exchange.opening = Opening::Asked(id.clone());
                })
                .map(drop),
            Message::Request(_) | Message::Response(_) | Message::Other => Ok(()),
        }
    }

    /// After a page line's write: a written answer closes the agent's request; a prompt that was
    /// not written starts no turn.
    pub(super) fn page_sent(
        &self,
        session_id: &str,
        message: &Message,
        written: &Result<(), String>,
    ) -> Result<(), String> {
        match (message, written) {
            (Message::Response(id), Ok(())) => self
                .with_exchange(session_id, |exchange| exchange.unanswered.remove(id))
                .map(drop),
            (Message::Prompt(id), Err(_)) => self
                .with_exchange(session_id, |exchange| exchange.prompts.remove(id))
                .map(drop),
            _ => Ok(()),
        }
    }
}
