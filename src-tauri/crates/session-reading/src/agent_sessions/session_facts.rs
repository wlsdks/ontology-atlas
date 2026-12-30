use serde::Serialize;

use crate::command_line::StepLine;
use agents_at_work::plain_text::PlainText;

/// What a row shows of its session's files; nothing before they were read.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionFacts {
    /// The model of the session's latest assistant record, at most 40 characters; absent
    /// when the records read name none.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) model: Option<PlainText>,
    /// Tool uses per 20 s in the last hour, oldest first; only steps that had one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional, as = "Option<_>"))]
    pub(crate) tool_uses: Vec<ToolUseStep>,
    /// The session's subagents now; absent until its files were read.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) subagents: Option<SubagentsRead>,
    /// The session's last steps; absent while the steps read is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) steps: Option<AgentSteps>,
    /// The listed sessions that wrote to this one in the last 15 minutes, oldest first; absent
    /// while the steps read is off.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional, as = "Option<_>"))]
    pub(crate) heard_from: Vec<HeardFrom>,
}

impl SessionFacts {
    /// The facts as a stepless ask gets them: no steps, no message, no subagent task or steps. What is held
    /// stays as it is.
    pub(crate) fn without_steps(&self) -> Self {
        Self {
            model: self.model.clone(),
            tool_uses: self.tool_uses.clone(),
            subagents: self.subagents.as_ref().map(|subagents| SubagentsRead {
                running: subagents
                    .running
                    .iter()
                    .map(SubagentRun::without_steps)
                    .collect(),
                ..*subagents
            }),
            steps: None,
            heard_from: vec![],
        }
    }

    pub(super) fn unknown() -> Self {
        Self {
            subagents: Some(SubagentsRead {
                status: SubagentsStatus::Unknown,
                running: vec![],
                unknown: 0,
            }),
            ..Self::default()
        }
    }
}

/// One message of another session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct HeardFrom {
    pub(crate) from_pid: u32,
    /// Milliseconds since the epoch.
    pub(crate) at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) enum SubagentsStatus {
    Read,
    /// The session's own file was not found, or not in a listed worktree's name, so none is shown.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(
    any(test, feature = "typescript"),
    derive(ts_rs::TS),
    ts(rename = "AgentSubagents")
)]
pub(crate) struct SubagentsRead {
    pub(crate) status: SubagentsStatus,
    /// Newest start first.
    pub(crate) running: Vec<SubagentRun>,
    /// Subagents whose files are in a form Atlas does not know.
    pub(crate) unknown: usize,
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SubagentRun {
    #[serde(rename = "type")]
    pub(crate) kind: PlainText,
    pub(crate) model: Option<PlainText>,
    /// A listed worktree's id; none: no worktree of its own, so it runs in its session's.
    pub(crate) worktree_id: Option<String>,
    /// Milliseconds since the epoch: its first record, else when its meta file was made.
    pub(crate) started_at_ms: Option<i64>,
    /// Milliseconds since the epoch: its last record, else when its file was last written.
    pub(crate) last_record_at_ms: Option<i64>,
    pub(crate) tool_uses: Vec<ToolUseStep>,
    /// Its start order among all of the session's subagents, from 1: "sub N".
    pub(crate) number: u32,
    /// The id its file and its hooks name it by; absent while the steps read is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) id: Option<String>,
    /// Its `description`; absent while the steps read is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) task: Option<Option<PlainText>>,
    /// Absent while the steps read is off; its `question` is always none.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) steps: Option<AgentSteps>,
}

impl SubagentRun {
    /// The run as a stepless ask gets it: no id, no task, no steps.
    pub(crate) fn without_steps(&self) -> Self {
        Self {
            id: None,
            task: None,
            steps: None,
            ..self.clone()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentSteps {
    /// Oldest first, at most 8; the last is the step now while it has not ended.
    pub(crate) recent: Vec<AgentStep>,
    /// Commands still running in the background, at most 4, oldest first.
    pub(crate) background: Vec<AgentStep>,
    /// An open question's first words, at most 200 characters.
    pub(crate) question: Option<PlainText>,
    /// Input, cache-read and cache-creation tokens of the newest assistant record.
    pub(crate) context_tokens: Option<u64>,
    /// Milliseconds since the epoch: the newest assistant record that uses no tool, so an answer
    /// that ran nothing has a time too.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(any(test, feature = "typescript"), ts(optional))]
    pub(crate) answered_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentStep {
    /// At most 40 characters; a tool another program serves by its own name alone.
    pub(crate) tool: PlainText,
    pub(crate) line: StepLine,
    pub(crate) started_at_ms: i64,
    /// The matching result's time; none while it runs.
    pub(crate) ended_at_ms: Option<i64>,
    /// That result was marked an error.
    pub(crate) failed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ToolUseStep {
    /// Milliseconds since the epoch: the step's start.
    pub(crate) at_ms: i64,
    pub(crate) count: u16,
}
