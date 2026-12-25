//! What the client heard, and what each `session/update` makes of the conversation.

use std::sync::Arc;
use std::time::Instant;

use super::calls::{CallPatch, CallRow, CallState, Told};
use super::cards::Closing;
use super::effect::LogNote;
use super::ended_early::since_last_request;
use super::history::{History, Loading, words_of};
use super::remark::Remark;
use super::rows::{RowBody, RowChange};
use super::told::{PlanProgress, WaitsFor, commands};
use super::tool_output::CallOutput;
use super::view::Change;
use super::{Conversation, Waiting};
use crate::protocol::client::{CallFailure, Heard, Reply};
use agent_programs::{ToldWork, WorkWord};
use agent_protocol::{Chunk, ContextWindow, SessionId, SessionUpdate, ToolCall};

impl Conversation {
    pub(super) fn take_heard(&mut self, heard: Heard, now: Instant) {
        match heard {
            Heard::Update { session_id, update } => {
                if let Some(session) = session_id {
                    self.updated(&session, update, now);
                }
            }
            Heard::Asked(question) => self.asked(Arc::new(question)),
            Heard::Settled(request) => {
                if let Some(ask) = self.asks.open_by(&request) {
                    self.close_ask(ask, Closing::TakenBack);
                }
            }
            Heard::RefusedUnstated => self.refused_unstated(),
            Heard::Answered { call, answer } => self.answered(call, answer, now),
            Heard::Told(unknown) => {
                if let Some(ToldWork { session, word }) = (self.adapter.told_work)(&unknown)
                    && self.open_session().as_ref() == Some(&session)
                {
                    self.told_work(word, now);
                }
            }
            Heard::LineLost(error) => self.log(LogNote::LineLost(error)),
            Heard::Notice(notice) => self.log(LogNote::Protocol(notice)),
        }
    }

    fn answered(&mut self, call: super::CallId, answer: Result<Reply, CallFailure>, now: Instant) {
        let Some(at) = self.waiting.iter().position(|(waits, _)| *waits == call) else {
            return;
        };
        match self.waiting.remove(at).1 {
            Waiting::Opening => self.opening_answered(answer, now),
            Waiting::Prompt => self.prompt_answered(answer),
            Waiting::SetBack => self.set_back_answered(&answer, now),
            Waiting::Mode(mode) => self.chosen_mode_answered(mode, &answer, now),
            Waiting::Model(model) => self.model_answered(model, answer),
            Waiting::Past => self.past_answered(answer),
        }
    }

    fn told_work(&mut self, word: WorkWord, now: Instant) {
        match word {
            WorkWord::Works => self.agent_works(now),
            WorkWord::Rests => self.agent_rests(),
            WorkWord::WaitsFor(described) => {
                let waits_for = WaitsFor::read(&described, &self.view().rows);
                self.publish(Change::WaitsFor { waits_for });
            }
        }
    }

    fn updated(&mut self, session: &SessionId, update: SessionUpdate, now: Instant) {
        if let Some(history) = &mut self.history
            && history.session == *session
        {
            if history.stage == Loading::Asked {
                // A long history is no silence of the load it belongs to.
                self.client.extend_deadlines(now);
                if let SessionUpdate::AvailableCommandsUpdate(told) = update {
                    self.publish(Change::Commands {
                        commands: commands(told.available_commands),
                    });
                } else {
                    history.hold(&update, &self.adapter, &mut self.row_ids);
                }
                return;
            }
            if History::draws(&update) {
                let rows = &self.view.rows;
                let change = history.tell(rows, &update, &self.adapter, &mut self.row_ids);
                if let Some(change) = change {
                    self.publish(Change::Row { change });
                }
                return;
            }
        }
        // Another conversation's late word must not change this one.
        if self.start_session() != Some(session) {
            return;
        }
        match update {
            SessionUpdate::AgentMessageChunk(chunk) => {
                self.words(&chunk, |text| RowBody::Agent { text });
            }
            SessionUpdate::AgentThoughtChunk(chunk) => {
                self.words(&chunk, |text| RowBody::Thought { text });
            }
            SessionUpdate::ToolCall(call) => self.call_told(&call),
            SessionUpdate::ToolCallUpdate(call) => self.call_updated(&call),
            SessionUpdate::Plan(plan) if self.turn.is_some() => {
                let plan = PlanProgress::read(self.view().plan.as_ref(), &plan);
                self.publish(Change::Plan { plan });
            }
            SessionUpdate::UsageUpdate(told) => self.usage_told(told),
            SessionUpdate::AvailableCommandsUpdate(told) => {
                self.publish(Change::Commands {
                    commands: commands(told.available_commands),
                });
            }
            SessionUpdate::CurrentModeUpdate(_) | SessionUpdate::ConfigOptionUpdate(_) => {
                self.mode_told(now);
            }
            SessionUpdate::Plan(_)
            | SessionUpdate::UserMessageChunk(_)
            | SessionUpdate::SessionInfoUpdate(_)
            | SessionUpdate::Unknown(_) => {}
        }
    }

    fn usage_told(&mut self, told: ContextWindow) {
        let limits = told.meta.as_ref().map(self.adapter.limits);
        let usage = self.view().usage.with(told, limits.unwrap_or_default());
        if usage != self.view().usage {
            self.publish(Change::Usage { usage });
        }
    }

    /// Streamed words join the row they go on with; the change carries only what is new.
    fn words(&mut self, chunk: &Chunk, voice: fn(String) -> RowBody) {
        let Some(text) = words_of(chunk).map(ToString::to_string) else {
            return;
        };
        let new = voice(text);
        let last = self.view().rows.last();
        let goes_on =
            last.filter(|row| std::mem::discriminant(&row.body) == std::mem::discriminant(&new));
        match (goes_on.map(|row| row.id), new) {
            (Some(row), RowBody::Agent { text } | RowBody::Thought { text }) => {
                self.publish(Change::Row {
                    change: RowChange::Joined { row, text },
                });
            }
            (_, new) => drop(self.add_row(new)),
        }
    }

    fn call_told(&mut self, call: &ToolCall) {
        let name = (self.adapter.tool_name)(call);
        let row = CallRow::read(Told::Live, call, name.as_deref());
        let is_cut = matches!(row.output, Some(CallOutput::Preview { .. }));
        self.add_row(RowBody::Call {
            call: Box::new(row),
        });
        self.tell_large_answer(call, is_cut);
    }

    fn tell_large_answer(&mut self, call: &ToolCall, is_cut: bool) {
        if is_cut
            && self.wants_large_answers
            && self.turn.is_some()
            && let Some((call, output)) = call.tool_call_id.clone().zip(call.raw_output.clone())
        {
            self.publish(Change::LargeAnswer { call, output });
        }
    }

    fn call_updated(&mut self, call: &ToolCall) {
        let Some(id) = &call.tool_call_id else { return };
        let Some((row, shown)) = self.view().rows.call(id) else {
            return;
        };
        let name = (self.adapter.tool_name)(call);
        let mut patch = CallPatch::between(shown, call, name.as_deref());
        // An agent reports a call that a stop cut off as failed, also one that wrote its file.
        let is_cut_off = self
            .turn
            .as_ref()
            .is_some_and(super::turn::Turn::is_stopping)
            || self.allowed.is_cut_off(id)
            || shown.state == CallState::Interrupted;
        let is_not_done = matches!(patch.state, Some(CallState::Failed | CallState::Refused));
        if is_not_done && is_cut_off {
            patch.state = Some(CallState::Cancelled);
        }
        let is_over = patch.state.as_ref().is_some_and(CallState::is_over);
        let is_cut = matches!(patch.output, Some(CallOutput::Preview { .. }));
        if !patch.is_empty() {
            let patch = Box::new(patch);
            self.publish(Change::Row {
                change: RowChange::Call { row, patch },
            });
        }
        self.tell_large_answer(call, is_cut);
        if is_over {
            self.allowed.take(id);
        }
    }

    /// An agent can try the same undescribed change many times, so one row stands for all of them
    /// after a request.
    fn refused_unstated(&mut self) {
        let is_told = since_last_request(&self.view().rows).any(|row| {
            row.body
                == RowBody::Remark {
                    remark: Remark::UnstatedChange,
                }
        });
        if !is_told {
            self.add_remark(Remark::UnstatedChange);
        }
    }
}
