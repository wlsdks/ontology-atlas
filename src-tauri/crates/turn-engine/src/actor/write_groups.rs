//! Which changes of a turn are undone together: calls that overlap may each have written what the
//! files hold, so a step to undo ends only when none runs.

use std::collections::HashMap;

use super::host::{CallMay, UndoStep};
use crate::conversation::{CallPatch, CallRow, CallState, RowBody, RowChange, RowId, Told};
use crate::protocol::wire::{ToolCallId, ToolKind};

#[derive(Debug, Default)]
pub(super) struct WriteGroups {
    running: HashMap<RowId, RunningCall>,
    /// One that may write has ended since the last step to undo.
    is_changed: bool,
}

#[derive(Debug)]
struct RunningCall {
    call: Option<ToolCallId>,
    may: CallMay,
}

impl WriteGroups {
    /// What the undo store is told of a change of the rows, in order.
    pub(super) fn follow(&mut self, change: &RowChange) -> Vec<UndoStep> {
        match change {
            RowChange::Added(row) => match &row.body {
                RowBody::Call(call) if call.told == Told::Live => self.arrived(row.id, call),
                _ => Vec::new(),
            },
            RowChange::Call { row, patch } => self.changed(*row, patch),
            _ => Vec::new(),
        }
    }

    fn arrived(&mut self, row: RowId, told: &CallRow) -> Vec<UndoStep> {
        let running = RunningCall {
            call: told.call.clone(),
            may: may(&told.kind),
        };
        if told.state.is_over() {
            return self.ended(running);
        }
        let began = running.began();
        self.running.insert(row, running);
        began.into_iter().collect()
    }

    fn changed(&mut self, row: RowId, patch: &CallPatch) -> Vec<UndoStep> {
        let Some(mut running) = self.running.remove(&row) else {
            return Vec::new();
        };
        let before = running.may;
        if let Some(kind) = &patch.kind {
            running.may = may(kind);
        }
        match &patch.state {
            Some(state) if state.is_over() => return self.ended(running),
            // Its turn or its program ended, which ends its group too.
            Some(CallState::Interrupted) => return Vec::new(),
            _ => {}
        }
        let began = running.began().filter(|_| running.may != before);
        self.running.insert(row, running);
        began.into_iter().collect()
    }

    fn ended(&mut self, RunningCall { call, may }: RunningCall) -> Vec<UndoStep> {
        self.is_changed |= may == CallMay::Write;
        let ended = call.map(|call| UndoStep::CallEnded { call, may });
        let closes = self.running.is_empty() && std::mem::take(&mut self.is_changed);
        let closes = closes.then_some(UndoStep::CloseGroup);
        ended.into_iter().chain(closes).collect()
    }
}

impl RunningCall {
    fn began(&self) -> Option<UndoStep> {
        let call = self.call.clone()?;
        Some(UndoStep::CallBegan {
            call,
            may: self.may,
        })
    }
}

/// `think` may write: a program's own helpers run under it.
const fn may(kind: &ToolKind) -> CallMay {
    match kind {
        ToolKind::Read | ToolKind::Search | ToolKind::Fetch | ToolKind::SwitchMode => {
            CallMay::OnlyRead
        }
        _ => CallMay::Write,
    }
}
