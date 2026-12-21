//! The JSON-RPC requests an agent sent that its page has not answered, and the end of an agent
//! that asks with no page.

use super::AcpSessions;
use super::registry::Holder;
use crate::child_process::process_key::ProcessKey;
use serde::Deserialize;
use serde::de::IgnoredAny;

/// A JSON-RPC request id as written: a number and a string never name the same request.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(untagged)]
pub(super) enum RequestId {
    Number(serde_json::Number),
    Text(String),
}

/// The parts of a JSON-RPC message that say whether it asks or answers.
#[derive(Deserialize)]
pub(super) struct Envelope {
    id: Option<RequestId>,
    method: Option<IgnoredAny>,
}

pub(super) enum Message {
    Request(RequestId),
    Response(RequestId),
    Other,
}

impl Message {
    pub(super) fn read(line: &str) -> Self {
        match serde_json::from_str::<Envelope>(line) {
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
    /// Notes a request in a line the agent wrote, before the page can see and answer it; a request
    /// from an orphaned session ends that session instead, since no screen will answer it.
    pub(super) fn agent_said(
        &self,
        session_id: &str,
        line: &str,
        terminate: impl Fn(ProcessKey) -> Result<(), String>,
    ) -> Result<(), String> {
        let Message::Request(id) = Message::read(line) else {
            return Ok(());
        };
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
                self.end_each(vec![(session_id.to_string(), handle.key)], terminate)
            }
        }
    }

    /// A line written to the agent that answers one of its requests closes that request.
    pub(super) fn screen_answered(&self, session_id: &str, id: &RequestId) -> Result<(), String> {
        if let Some(handle) = self.handle(session_id)? {
            handle.exchange().unanswered.remove(id);
        }
        Ok(())
    }
}
