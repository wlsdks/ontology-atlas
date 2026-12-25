//! The rows of a conversation: each says something that happened.

use super::calls::{CallPatch, CallRow};
use super::remark::Remark;
use agent_protocol::ToolCallId;
use atlas_contract::wire;

/// Stays a row's own while the conversation is held; a conversation told again has new ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[wire(output)]
pub struct RowId(pub(super) u32);

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct Row {
    pub id: RowId,
    pub body: RowBody,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum RowBody {
    Person { request: Request },
    Agent { text: String },
    Thought { text: String },
    Call { call: Box<CallRow> },
    Remark { remark: Remark },
}

/// What the agent was asked.
#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct Request {
    pub text: String,
    /// The one line that stands for a request Atlas wrote.
    pub shown: Option<String>,
    /// `None` in a conversation told again, which does not say.
    pub author: Option<Author>,
}

/// Only the person's own words go back to their box when a request fails.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum Author {
    Person,
    Atlas,
}

/// What changed of the rows.
#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum RowChange {
    /// The history of a loaded conversation, before whatever stands there.
    Told {
        rows: Vec<Row>,
    },
    Added {
        row: Row,
    },
    /// Words that go on at the end of a row.
    Joined {
        row: RowId,
        text: String,
    },
    Call {
        row: RowId,
        patch: Box<CallPatch>,
    },
    Remark {
        row: RowId,
        remark: Remark,
    },
    Removed {
        row: RowId,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[wire(output)]
pub struct Rows(Vec<Row>);

impl<'a> IntoIterator for &'a Rows {
    type Item = &'a Row;
    type IntoIter = std::slice::Iter<'a, Row>;

    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}

impl Rows {
    pub(super) const EMPTY: Self = Self(Vec::new());

    /// The newest row of a call: a program may number its calls again in a later turn.
    pub(super) fn call(&self, id: &ToolCallId) -> Option<(RowId, &CallRow)> {
        self.0.iter().rev().find_map(|row| match &row.body {
            RowBody::Call { call } if call.call.as_ref() == Some(id) => {
                Some((row.id, call.as_ref()))
            }
            _ => None,
        })
    }

    pub fn iter(&self) -> std::slice::Iter<'_, Row> {
        self.0.iter()
    }

    pub fn last(&self) -> Option<&Row> {
        self.0.last()
    }

    pub(super) fn into_vec(self) -> Vec<Row> {
        self.0
    }

    /// What changes is nearly always among the last rows, so it is looked for from the end.
    fn get_mut(&mut self, id: RowId) -> Option<&mut Row> {
        self.0.iter_mut().rfind(|row| row.id == id)
    }

    pub(super) fn take(&mut self, change: &RowChange) {
        match change {
            RowChange::Told { rows } => drop(self.0.splice(..0, rows.iter().cloned())),
            RowChange::Added { row } => self.0.push(row.clone()),
            RowChange::Joined { row, text } => {
                if let Some(Row {
                    body:
                        RowBody::Agent { text: said }
                        | RowBody::Thought { text: said }
                        | RowBody::Person {
                            request: Request { text: said, .. },
                        },
                    ..
                }) = self.get_mut(*row)
                {
                    said.push_str(text);
                }
            }
            RowChange::Call { row, patch } => {
                if let Some(Row {
                    body: RowBody::Call { call },
                    ..
                }) = self.get_mut(*row)
                {
                    call.take(patch);
                }
            }
            RowChange::Remark { row, remark } => {
                if let Some(Row {
                    body: RowBody::Remark { remark: said },
                    ..
                }) = self.get_mut(*row)
                {
                    said.clone_from(remark);
                }
            }
            RowChange::Removed { row: id } => {
                if let Some(at) = self.0.iter().rposition(|row| row.id == *id) {
                    self.0.remove(at);
                }
            }
        }
    }
}

impl RowBody {
    /// Whether it shows that the agent answered or was let do something.
    pub(super) const fn is_work(&self) -> bool {
        match self {
            Self::Agent { .. } | Self::Call { .. } => true,
            Self::Remark { remark } => remark.is_work(),
            Self::Person { .. } | Self::Thought { .. } => false,
        }
    }
}

/// Numbers the rows of one conversation.
#[derive(Debug, Default)]
pub(super) struct RowIds(u32);

impl RowIds {
    pub(super) const fn next(&mut self) -> RowId {
        self.0 += 1;
        RowId(self.0)
    }

    /// Every row numbered later stands after this.
    pub(super) const fn last(&self) -> RowId {
        RowId(self.0)
    }

    pub(super) const fn row(&mut self, body: RowBody) -> Row {
        Row {
            id: self.next(),
            body,
        }
    }
}
