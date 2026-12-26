//! While every write is to ask, no program goes on that would write by an allow a file keeps. The next
//! one is told to ask about it. One that was told so and never seen to ask has no better one after it:
//! the file cannot be read, and the conversation says so.

use std::sync::atomic::Ordering;

use tauri::async_runtime::{block_on, spawn_blocking};
use turn_engine::{Asking, NextProgram, Standing};

use super::Conversations;
use super::held::{HeldConversation, locked};

impl Conversations {
    /// Blocks.
    pub(super) fn end_if_it_keeps_an_allow(&self, conversation: &HeldConversation) {
        let (Some(needs), Some(program)) = (self.needs(), conversation.program.get()) else {
            return;
        };
        let is_to_ask = self.asking() == Asking::EveryWrite
            && locked(&conversation.known).standing != Standing::NoProgram;
        if !is_to_ask {
            return;
        }
        if !needs.programs.keeps_an_allow(&program.session) {
            return program.was_seen_to_ask.store(true, Ordering::Release);
        }
        let was_told_in_vain = program.asking == Asking::EveryWrite
            && !program.was_seen_to_ask.load(Ordering::Acquire);
        let next = if was_told_in_vain {
            NextProgram::DoesTheSame
        } else {
            NextProgram::Asks
        };
        if block_on(conversation.handle.end_for_kept_allow(next)).is_err() {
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
