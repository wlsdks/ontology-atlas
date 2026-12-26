//! Changes that a call which did not end yet can have made: once it ended they are its own, and otherwise
//! whatever was left of them without it.

use super::state::Undecided;
use crate::agent_window::{AgentWindow, Verdict, Waiting, Whose};
use crate::conversation_record::{ConversationRecord, GroupFile, joined};

/// What a window tells of them.
#[derive(Default)]
pub(super) struct Settled {
    pub(super) agents: Vec<Undecided>,
    pub(super) others: Vec<GroupFile>,
    pub(super) cannot_tell: Vec<GroupFile>,
    pub(super) left: Vec<Undecided>,
}

impl Settled {
    pub(super) fn of(undecided: &[Undecided], window: &AgentWindow) -> Self {
        let mut settled = Self::default();
        for one in undecided {
            let Waiting {
                file,
                when,
                otherwise: before,
            } = &one.change;
            let whose = match window.whose_after_all(&file.path, *when) {
                Verdict::Is(Whose::Others) => before.whose(),
                Verdict::Is(whose) => whose,
                Verdict::WaitsForAnEnd { otherwise } => {
                    let mut left = one.clone();
                    left.change.otherwise = otherwise.max(*before);
                    settled.left.push(left);
                    continue;
                }
            };
            match whose {
                Whose::TheAgents => settled.agents.push(one.clone()),
                Whose::Others => settled.others.push(file.clone()),
                Whose::CannotTell => settled.cannot_tell.push(file.clone()),
            }
        }
        settled
    }

    /// Each behind the group it came after, so that an undo goes back through them in their order.
    pub(super) fn record_the_agents_in(
        &self,
        record: &mut ConversationRecord,
        turn: u32,
        may_hold_others: bool,
        now_ms: i64,
    ) {
        for found_together in self.agents.chunk_by(|one, next| one.behind == next.behind) {
            let files = found_together.iter().fold(Vec::new(), |files, one| {
                joined(&files, vec![one.change.file.clone()])
            });
            let behind = found_together.first().and_then(|one| one.behind.as_deref());
            if !files.is_empty() {
                record.record_behind(behind, turn, files, may_hold_others, now_ms);
            }
        }
    }
}
