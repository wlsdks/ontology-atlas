//! An agent's last steps from its session file, read only while the steps read is on
//! (`a4745bcf`): each tool use's name and command or target as the command-line rule reduces it,
//! when it began and ended and whether its result was marked an error, the background commands
//! still running, an open question and the context size. Held in memory only; a tool result's
//! content, message text and every input field outside the closed list never reach it.

#[cfg(test)]
mod tests;

use std::collections::VecDeque;
use std::path::Path;

use serde::Serialize;

use super::super::plain_text::PlainText;
use super::records::{Record, ToolUse};
use crate::work_status::command_line::{StepLine, empty_line, read_command, target_line};

/// The steps an opened agent lists.
pub(crate) const RECENT_KEPT: usize = 8;
/// Background commands still running, the newest kept.
pub(crate) const BACKGROUND_KEPT: usize = 4;
const TOOL_MAX_CHARS: usize = 40;
const QUESTION_MAX_CHARS: usize = 200;
/// Claude Code names a tool another program serves `mcp__<server>__<tool>`.
const MCP_PREFIX: &str = "mcp__";
const QUESTION_TOOL: &str = "AskUserQuestion";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentStep {
    pub(crate) tool: PlainText,
    pub(crate) line: StepLine,
    pub(crate) started_at_ms: i64,
    /// The matching result's time; `None` while it runs.
    pub(crate) ended_at_ms: Option<i64>,
    pub(crate) failed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentSteps {
    /// Oldest first, at most `RECENT_KEPT`.
    pub(crate) recent: Vec<AgentStep>,
    /// At most `BACKGROUND_KEPT`, oldest first.
    pub(crate) background: Vec<AgentStep>,
    pub(crate) question: Option<PlainText>,
    pub(crate) context_tokens: Option<u64>,
}

struct Held {
    id: String,
    step: AgentStep,
    question: Option<PlainText>,
}

/// The steps read so far, by tool-use id; ids never leave Rust.
#[derive(Default)]
pub(crate) struct Trail {
    recent: VecDeque<Held>,
    background: VecDeque<Held>,
    context_tokens: Option<u64>,
}

impl Trail {
    /// Takes one record's tool uses, results, background ends and token usage. O(uses + results).
    pub(crate) fn take(&mut self, record: &Record) {
        if let Some(tokens) = record.context_tokens {
            self.context_tokens = Some(tokens);
        }
        if let Some(at_ms) = record.at_ms {
            let cwd = record.cwd.as_deref().map(Path::new);
            for tool_use in &record.uses {
                self.start(tool_use, at_ms, cwd);
            }
            for result in &record.results {
                if let Some(held) = self.recent.iter_mut().find(|held| held.id == result.id) {
                    held.step.ended_at_ms.get_or_insert(at_ms);
                    held.step.failed |= result.is_error;
                }
                // A background command whose start failed is not running.
                if result.is_error {
                    self.background.retain(|held| held.id != result.id);
                }
            }
        }
        if let Some(id) = record
            .task_end
            .as_ref()
            .and_then(|end| end.tool_use_id.as_deref())
        {
            self.background.retain(|held| held.id != id);
        }
    }

    fn start(&mut self, tool_use: &ToolUse, at_ms: i64, cwd: Option<&Path>) {
        if self.recent.iter().any(|held| held.id == tool_use.id) {
            return;
        }
        let Some(tool) = tool_name(&tool_use.name) else {
            return;
        };
        let step = AgentStep {
            tool,
            line: line_of(tool_use, cwd),
            started_at_ms: at_ms,
            ended_at_ms: None,
            failed: false,
        };
        let question = (tool_use.name == QUESTION_TOOL)
            .then_some(tool_use.input.question.as_deref())
            .flatten()
            .and_then(|text| PlainText::line(text, QUESTION_MAX_CHARS));
        if tool_use.input.run_in_background && tool_use.input.command.is_some() {
            self.background.push_back(Held {
                id: tool_use.id.clone(),
                step: step.clone(),
                question: None,
            });
            while self.background.len() > BACKGROUND_KEPT {
                self.background.pop_front();
            }
        }
        self.recent.push_back(Held {
            id: tool_use.id.clone(),
            step,
            question,
        });
        while self.recent.len() > RECENT_KEPT {
            self.recent.pop_front();
        }
    }

    /// What the page gets; `with_question`: a lead agent's, never a subagent's.
    pub(crate) fn steps(&self, with_question: bool) -> AgentSteps {
        let question = with_question
            .then(|| {
                self.recent
                    .iter()
                    .rev()
                    .find(|held| held.question.is_some() && held.step.ended_at_ms.is_none())
                    .and_then(|held| held.question.clone())
            })
            .flatten();
        AgentSteps {
            recent: self.recent.iter().map(|held| held.step.clone()).collect(),
            background: self
                .background
                .iter()
                .map(|held| held.step.clone())
                .collect(),
            question,
            context_tokens: self.context_tokens,
        }
    }
}

/// A tool's shown name: an MCP tool by its own name, without its server's; at most 40 characters.
fn tool_name(name: &str) -> Option<PlainText> {
    let own = name
        .strip_prefix(MCP_PREFIX)
        .and_then(|rest| rest.split_once("__").map(|(_, tool)| tool))
        .filter(|tool| !tool.is_empty())
        .unwrap_or(name);
    PlainText::line(own, TOOL_MAX_CHARS)
}

/// A file inside the agent's folder by its path from there; any other as given.
fn shown_path(path: &str, cwd: Option<&Path>) -> String {
    cwd.and_then(|cwd| Path::new(path).strip_prefix(cwd).ok())
        .map(|relative| relative.to_string_lossy().into_owned())
        .filter(|relative| !relative.is_empty())
        .unwrap_or_else(|| path.to_string())
}

/// The line of one tool use: a command through the command-line rule, a target from the closed
/// list as one word, any other tool by its name alone.
fn line_of(tool_use: &ToolUse, cwd: Option<&Path>) -> StepLine {
    let input = &tool_use.input;
    let description = input.description.as_deref();
    match tool_use.name.as_str() {
        "Bash" => match input.command.as_deref() {
            Some(command) => read_command(command, description).line,
            None => empty_line(),
        },
        "Read" | "Edit" | "Write" | "MultiEdit" => input
            .file_path
            .as_deref()
            .map_or_else(empty_line, |path| target_line(&shown_path(path, cwd), None)),
        "NotebookEdit" => input
            .notebook_path
            .as_deref()
            .map_or_else(empty_line, |path| target_line(&shown_path(path, cwd), None)),
        "Grep" | "Glob" => input
            .pattern
            .as_deref()
            .map_or_else(empty_line, |pattern| target_line(pattern, None)),
        "WebFetch" => input
            .url
            .as_deref()
            .map_or_else(empty_line, |url| target_line(url, None)),
        "WebSearch" => input
            .query
            .as_deref()
            .map_or_else(empty_line, |query| target_line(query, None)),
        "Task" | "Agent" => match input.subagent_type.as_deref() {
            Some(kind) => target_line(kind, description),
            None => StepLine {
                description: description.and_then(|text| {
                    PlainText::line(
                        text,
                        crate::work_status::command_line::DESCRIPTION_MAX_CHARS,
                    )
                }),
                ..empty_line()
            },
        },
        _ => empty_line(),
    }
}
