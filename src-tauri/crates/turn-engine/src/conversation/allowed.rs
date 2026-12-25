//! The calls whose Allow went to the agent and whose end the agent has not told.

use super::cards::{CallDoes, Subject};
use crate::protocol::wire::ToolCallId;

#[derive(Debug, Default)]
pub(super) struct AllowedCalls(Vec<AllowedCall>);

#[derive(Debug)]
struct AllowedCall {
    call: ToolCallId,
    subject: Subject,
    does: CallDoes,
    then: Then,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Then {
    Runs,
    /// A stop came after the Allow: from here the agent's word for its end is no proof of what it did.
    CutOff,
}

impl AllowedCalls {
    /// A call that only reads leaves nothing to say.
    pub(super) fn note(&mut self, call: Option<&ToolCallId>, subject: &Subject, does: CallDoes) {
        if let Some(call) = call.filter(|_| does != CallDoes::Reads) {
            self.take(call);
            self.0.push(AllowedCall {
                call: call.clone(),
                subject: subject.clone(),
                does,
                then: Then::Runs,
            });
        }
    }

    /// What each call may have done all the same, once.
    pub(super) fn cut_off(&mut self) -> Vec<(Subject, CallDoes)> {
        let running = self.0.iter_mut().filter(|call| call.then == Then::Runs);
        let cut_off = running.map(|call| {
            call.then = Then::CutOff;
            (call.subject.clone(), call.does)
        });
        cut_off.collect()
    }

    pub(super) fn is_cut_off(&self, call: &ToolCallId) -> bool {
        let mut calls = self.0.iter();
        calls.any(|allowed| allowed.call == *call && allowed.then == Then::CutOff)
    }

    pub(super) fn take(&mut self, call: &ToolCallId) {
        self.0.retain(|allowed| allowed.call != *call);
    }

    /// A turn that ran to its end leaves nothing for a later stop to cut off.
    pub(super) fn forget_ended(&mut self) {
        self.0.retain(|call| call.then == Then::CutOff);
    }
}
