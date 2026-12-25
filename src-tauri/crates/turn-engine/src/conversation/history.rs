//! A loaded conversation as its agent tells it again. Some programs send the whole history before
//! they answer `session/load`, others after. It happened before, so it makes rows and nothing else.

use super::calls::{CallPatch, CallRow, Told};
use super::rows::{Request, RowBody, RowChange, RowId, RowIds, Rows};
use agent_programs::Adapter;
use agent_protocol::{Chunk, MessageId, SessionId, SessionUpdate, ToolCall};

#[derive(Debug)]
pub(super) struct History {
    pub(super) session: SessionId,
    pub(super) stage: Loading,
    /// The rows told before the answer, held back so that a long history is published once.
    pub(super) rows: Rows,
    screen: Screen,
    /// Whether the rows on screen are being told a second time.
    repeats: Repeats,
    last_message: Option<MessageId>,
    after_stop: AfterStop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Loading {
    Asked,
    Answered,
}

/// What stands on the screen as the load begins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Screen {
    Empty,
    /// The conversation itself, with lines only Atlas knows: its history is not shown twice.
    HoldsIt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Repeats {
    NotYet,
    Begun,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AfterStop {
    Yes,
    No,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Voice {
    Person,
    Agent,
    Thought,
}

impl History {
    pub(super) const fn new(session: SessionId, screen: Screen) -> Self {
        Self {
            session,
            stage: Loading::Asked,
            rows: Rows::EMPTY,
            screen,
            repeats: Repeats::NotYet,
            last_message: None,
            after_stop: AfterStop::No,
        }
    }

    pub(super) const fn is_loading(&self) -> bool {
        matches!(self.stage, Loading::Asked)
    }

    pub(super) const fn draws(update: &SessionUpdate) -> bool {
        matches!(
            update,
            SessionUpdate::UserMessageChunk(_)
                | SessionUpdate::AgentMessageChunk(_)
                | SessionUpdate::AgentThoughtChunk(_)
                | SessionUpdate::ToolCall(_)
                | SessionUpdate::ToolCallUpdate(_)
        )
    }

    /// Adds what is told while the load has no answer.
    pub(super) fn hold(&mut self, update: &SessionUpdate, adapter: &Adapter, ids: &mut RowIds) {
        let rows = std::mem::take(&mut self.rows);
        let change = self.tell(&rows, update, adapter, ids);
        self.rows = rows;
        if let Some(change) = change {
            self.rows.take(&change);
        }
    }

    /// What an update changes of `rows`; `None` when it draws nothing.
    pub(super) fn tell(
        &mut self,
        rows: &Rows,
        update: &SessionUpdate,
        adapter: &Adapter,
        ids: &mut RowIds,
    ) -> Option<RowChange> {
        if self.stage == Loading::Asked || matches!(update, SessionUpdate::UserMessageChunk(_)) {
            self.repeats = Repeats::Begun;
        }
        if self.screen == Screen::HoldsIt && self.repeats == Repeats::Begun {
            return None;
        }
        match update {
            SessionUpdate::UserMessageChunk(chunk) => {
                self.words(rows, Voice::Person, chunk, adapter, ids)
            }
            SessionUpdate::AgentMessageChunk(chunk) => {
                self.words(rows, Voice::Agent, chunk, adapter, ids)
            }
            SessionUpdate::AgentThoughtChunk(chunk) => {
                self.words(rows, Voice::Thought, chunk, adapter, ids)
            }
            SessionUpdate::ToolCall(call) => {
                if let Some(known) = updated_call(rows, call, adapter) {
                    return patched(known);
                }
                let name = (adapter.tool_name)(call);
                let row = CallRow::read(Told::InHistory, call, name.as_deref());
                Some(RowChange::Added {
                    row: ids.row(RowBody::Call {
                        call: Box::new(row),
                    }),
                })
            }
            SessionUpdate::ToolCallUpdate(call) => {
                updated_call(rows, call, adapter).and_then(patched)
            }
            _ => None,
        }
    }

    fn words(
        &mut self,
        rows: &Rows,
        voice: Voice,
        chunk: &Chunk,
        adapter: &Adapter,
        ids: &mut RowIds,
    ) -> Option<RowChange> {
        let text = words_of(chunk)?;
        if voice == Voice::Person && (adapter.marks_a_stop)(text.trim()) {
            self.after_stop = AfterStop::Yes;
            return None;
        }
        let is_new = std::mem::replace(&mut self.after_stop, AfterStop::No) == AfterStop::Yes
            || self.starts_message(rows, chunk.message_id.as_ref());
        self.last_message.clone_from(&chunk.message_id);
        let last = rows.last().filter(|row| match voice {
            Voice::Person => matches!(row.body, RowBody::Person { .. }) && !is_new,
            Voice::Agent => matches!(row.body, RowBody::Agent { .. }),
            Voice::Thought => matches!(row.body, RowBody::Thought { .. }),
        });
        let Some(last) = last else {
            return Some(RowChange::Added {
                row: ids.row(match voice {
                    Voice::Person => RowBody::Person {
                        request: Request::told_again(text),
                    },
                    Voice::Agent => RowBody::Agent {
                        text: text.to_string(),
                    },
                    Voice::Thought => RowBody::Thought {
                        text: text.to_string(),
                    },
                }),
            });
        };
        let between = match voice {
            Voice::Person => "\n",
            Voice::Agent | Voice::Thought if is_new => "\n\n",
            Voice::Agent | Voice::Thought => "",
        };
        Some(RowChange::Joined {
            row: last.id,
            text: format!("{between}{text}"),
        })
    }

    /// Without a name for it, words after a request Atlas wrote are the person's next message: joined
    /// to it, they would hide behind its short line.
    fn starts_message(&self, rows: &Rows, message: Option<&MessageId>) -> bool {
        if message.is_some() {
            return message != self.last_message.as_ref();
        }
        rows.last().is_some_and(|row| match &row.body {
            RowBody::Person { request } => request.shown.is_some(),
            _ => false,
        })
    }
}

/// The words of a piece of a message; `None` where it has none.
pub(super) fn words_of(chunk: &Chunk) -> Option<&str> {
    let text = chunk.content.as_ref()?.text.as_deref()?;
    (!text.is_empty()).then_some(text)
}

/// `None` when no row is of this call. The patch is empty when its row says all of it already.
fn updated_call(rows: &Rows, call: &ToolCall, adapter: &Adapter) -> Option<(RowId, CallPatch)> {
    let (row, shown) = rows.call(call.tool_call_id.as_ref()?)?;
    let name = (adapter.tool_name)(call);
    Some((row, CallPatch::between(shown, call, name.as_deref())))
}

fn patched((row, patch): (RowId, CallPatch)) -> Option<RowChange> {
    let patch = (!patch.is_empty()).then(|| Box::new(patch))?;
    Some(RowChange::Call { row, patch })
}
