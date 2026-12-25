//! What an agent program asks before a tool call, and the calls it told of before it asked. How both
//! are read is its adapter's.

use std::collections::HashMap;

use agent_programs::{Adapter, AskedFor, Requests, ServerCall, ToldCall};
use agent_protocol::{
    PermissionRequest, RequestId, SessionId, SessionUpdate, ToolCall, ToolCallId, ToolStatus,
};

/// A request that waits for an answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Question {
    pub id: RequestId,
    pub request: Box<PermissionRequest>,
    /// What a judge is asked with.
    pub asking: AskedFor,
}

impl Question {
    pub fn call(&self) -> Option<&ToolCall> {
        self.request.call()
    }
}

/// The calls of tool servers a program told of and has not ended.
#[derive(Debug, Default)]
pub(super) struct ToldCalls(HashMap<(SessionId, ToolCallId), ServerCall>);

impl ToldCalls {
    pub(super) fn hear(
        &mut self,
        session: &SessionId,
        update: &SessionUpdate,
        requests: &Requests,
    ) {
        let (SessionUpdate::ToolCall(call) | SessionUpdate::ToolCallUpdate(call)) = update else {
            return;
        };
        let Some(id) = &call.tool_call_id else {
            return;
        };
        let is_over = matches!(
            call.status,
            Some(ToolStatus::Completed | ToolStatus::Failed | ToolStatus::Cancelled)
        );
        let told = if is_over {
            ToldCall::Unsaid
        } else {
            (requests.told_call)(call)
        };
        let key = || (session.clone(), id.clone());
        match told {
            ToldCall::Nothing => {}
            ToldCall::OfAServer(call) => drop(self.0.insert(key(), call)),
            ToldCall::Unsaid => drop(self.0.remove(&key())),
        }
    }

    /// The question a request asks, or `None` when it asks for a call nobody told of: such a request
    /// says nothing of what it would do. A told call answers for one request.
    pub(super) fn question(
        &mut self,
        id: RequestId,
        request: Box<PermissionRequest>,
        adapter: &Adapter,
    ) -> Option<Question> {
        let is_of_a_told_call = (adapter.requests.is_of_a_told_call)(&request);
        let told = is_of_a_told_call.then(|| self.take(&request)).flatten();
        let asking = adapter.read(&request, told).ok()?;
        Some(Question {
            id,
            request,
            asking,
        })
    }

    fn take(&mut self, request: &PermissionRequest) -> Option<ServerCall> {
        let session = request.session_id.clone()?;
        let call = request.call()?.tool_call_id.clone()?;
        self.0.remove(&(session, call))
    }

    pub(super) fn forget(&mut self) {
        self.0.clear();
    }

    pub(super) fn forget_in(&mut self, session: &SessionId) {
        self.0.retain(|(of, _), _| of != session);
    }
}
