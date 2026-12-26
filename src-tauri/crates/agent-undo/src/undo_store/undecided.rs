//! Changes that only a call which did not end can have made: once it ended they are its own, and otherwise
//! somebody else's.

use std::collections::BTreeSet;

use super::state::Undecided;
use crate::agent_window::{AgentWindow, Whose};
use crate::conversation_record::{ConversationRecord, joined};

/// What a window tells of them.
pub(super) struct Settled {
    pub(super) agents: Vec<Undecided>,
    pub(super) others: BTreeSet<String>,
    pub(super) left: Vec<Undecided>,
}

impl Settled {
    pub(super) fn of(undecided: &[Undecided], window: &AgentWindow) -> Self {
        let mut settled = Self {
            agents: Vec::new(),
            others: BTreeSet::new(),
            left: Vec::new(),
        };
        for one in undecided {
            match window.whose_after_all(&one.file.path, one.when) {
                Whose::TheAgents => settled.agents.push(one.clone()),
                Whose::Others => drop(settled.others.insert(one.file.path.clone())),
                Whose::NotKnownYet => settled.left.push(one.clone()),
            }
        }
        settled
    }

    /// Each behind the group it came after, so that an undo goes back through them in their order.
    pub(super) fn record_in(
        &self,
        record: &mut ConversationRecord,
        turn: u32,
        may_hold_others: bool,
        now_ms: i64,
    ) {
        for found_together in self.agents.chunk_by(|one, next| one.behind == next.behind) {
            let files = found_together.iter().fold(Vec::new(), |files, one| {
                joined(&files, vec![one.file.clone()])
            });
            let behind = found_together.first().and_then(|one| one.behind.as_deref());
            if !files.is_empty() {
                record.record_behind(behind, turn, files, may_hold_others, now_ms);
            }
        }
    }
}
