//! While every write is to ask, no program goes on that would write by an allow a file keeps. The next
//! one is told to ask about it.

use tauri::async_runtime::{block_on, spawn_blocking};
use turn_engine::{Asking, Standing};

use super::Conversations;
use super::held::{HeldConversation, locked};

impl Conversations {
    /// Blocks.
    pub(super) fn end_if_it_keeps_an_allow(&self, conversation: &HeldConversation) {
        let (Some(needs), Some(program)) = (self.needs(), conversation.program.get()) else {
            return;
        };
        let may_write_unasked = self.asking() == Asking::EveryWrite
            && locked(&conversation.known).standing != Standing::NoProgram
            && needs.programs.keeps_an_allow(&program.session);
        if may_write_unasked && block_on(conversation.handle.end_for_kept_allow()).is_err() {
            log::warn!("a conversation that failed has no program to end");
        }
    }

    /// One that begins meanwhile looks for itself once it runs.
    pub(super) fn end_each_that_may_write_unasked(&self) {
        if self.asking() != Asking::EveryWrite {
            return;
        }
        if let Some(needs) = self.needs() {
            needs.programs.end_orphans();
        }
        let conversations = self.clone();
        drop(spawn_blocking(move || {
            for conversation in conversations.all() {
                conversations.end_if_it_keeps_an_allow(&conversation);
            }
        }));
    }
}
