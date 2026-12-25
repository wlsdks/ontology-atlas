//! The calls Atlas made that have no answer yet.

use std::time::{Duration, Instant};

use super::modes::WantedMode;
use crate::limits::{CALL_ANSWER, MODE_ANSWER};
use agent_protocol::{CallId, SessionId};

/// What a call asked, with what its answer is read against.
#[derive(Debug)]
pub(super) enum Asked {
    Initialize,
    New { since: u64 },
    Load { session_id: SessionId, since: u64 },
    List { cwd: String },
    Prompt { is_cancelled: bool },
    SetModel,
    SetMode(WantedMode),
    SetOption { session_id: SessionId },
}

impl Asked {
    const fn time(&self) -> Option<Duration> {
        match self {
            Self::Prompt { .. } => None,
            Self::SetMode(_) => Some(MODE_ANSWER),
            Self::Initialize
            | Self::New { .. }
            | Self::Load { .. }
            | Self::List { .. }
            | Self::SetModel
            | Self::SetOption { .. } => Some(CALL_ANSWER),
        }
    }

    fn deadline(&self, now: Instant) -> Option<Instant> {
        self.time().map(|time| now + time)
    }
}

#[derive(Debug)]
struct OpenCall {
    id: CallId,
    asked: Asked,
    deadline: Option<Instant>,
}

/// In the order they were made; a handful at most.
#[derive(Debug, Default)]
pub(super) struct Calls {
    made: u64,
    open: Vec<OpenCall>,
}

impl Calls {
    /// None, numbered on from those of `before`: a late word on one of them is of no call made now.
    pub(super) const fn after(before: &Self) -> Self {
        Self {
            made: before.made,
            open: Vec::new(),
        }
    }

    pub(super) fn open(&mut self, asked: Asked, now: Instant) -> CallId {
        self.made += 1;
        let id = CallId(self.made);
        self.open.push(OpenCall {
            id,
            deadline: asked.deadline(now),
            asked,
        });
        id
    }

    #[cfg(test)]
    pub(super) const fn skip_to(&mut self, next: CallId) {
        self.made = next.0 - 1;
    }

    pub(super) fn take(&mut self, id: CallId) -> Option<Asked> {
        let at = self.open.iter().position(|call| call.id == id)?;
        Some(self.open.remove(at).asked)
    }

    pub(super) fn take_all(&mut self) -> Vec<CallId> {
        self.open.drain(..).map(|call| call.id).collect()
    }

    pub(super) fn take_late(&mut self, now: Instant) -> Vec<CallId> {
        let is_late = |call: &mut OpenCall| call.deadline.is_some_and(|deadline| deadline <= now);
        let late = self.open.extract_if(.., is_late);
        late.map(|call| call.id).collect()
    }

    pub(super) fn next_deadline(&self) -> Option<Instant> {
        self.open.iter().filter_map(|call| call.deadline).min()
    }

    pub(super) fn extend(&mut self, now: Instant) {
        for call in &mut self.open {
            call.deadline = call.asked.deadline(now);
        }
    }

    pub(super) fn cancel_prompts(&mut self) {
        for call in &mut self.open {
            if let Asked::Prompt { is_cancelled } = &mut call.asked {
                *is_cancelled = true;
            }
        }
    }

    pub(super) fn has_cancelled_prompt(&self) -> bool {
        self.open
            .iter()
            .any(|call| matches!(call.asked, Asked::Prompt { is_cancelled: true }))
    }
}
