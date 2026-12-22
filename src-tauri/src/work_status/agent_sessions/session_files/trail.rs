//! An agent's steps of the last 15 minutes from its session file, read only while the steps read
//! is on (`a4745bcf`, `4d90ba17`): each tool use's name and command or target as the command-line
//! rule reduces it, when it began and ended, whether its result was marked an error and the files
//! it named, the background commands
//! still running, an open question and the context size. Held in memory only; a tool result's
//! content, message text and every input field outside the closed list never reach it.

#[cfg(test)]
mod tests;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use serde::Serialize;

use super::super::plain_text::PlainText;
use super::records::{Record, ToolUse};
use crate::work_status::command_line::{
    DESCRIPTION_MAX_CHARS, NamedFile, StepLine, empty_line, files_opened, masked_line,
    read_command, target_line,
};
use crate::work_status::step_trail::{KnownStep, TrailLine, WINDOW_MS};
use crate::work_status::tracked_files::Act;

/// The steps an opened agent lists.
pub(crate) const RECENT_KEPT: usize = 8;
/// Background commands still running, the newest kept.
pub(crate) const BACKGROUND_KEPT: usize = 4;
/// The most steps kept of one agent, the oldest out first.
pub(crate) const STEPS_KEPT: usize = 200;
/// Numbers left free before the steps that follow a stretch passed over: more than any stretch
/// read back holds.
const SEQ_ROOM: i64 = 1 << 24;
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
    /// Shared with what the trail answers from, so a step that did not change is the same one.
    step: Arc<KnownStep>,
    /// The whole command, masked, while a row may show it.
    full: Option<String>,
    question: Option<PlainText>,
}

impl Held {
    fn shown(&self) -> AgentStep {
        let step = &*self.step;
        AgentStep {
            tool: step.tool.clone(),
            line: StepLine {
                words: step.line.words.clone(),
                full: self.full.clone(),
                description: step.line.description.clone(),
                script_lines: step.line.script_lines,
                kind: step.line.kind,
            },
            started_at_ms: step.started_at_ms,
            ended_at_ms: step.ended_at_ms,
            failed: step.failed,
        }
    }
}

struct Background {
    id: String,
    step: AgentStep,
}

/// The steps read so far, by tool-use id; ids never leave Rust.
pub(crate) struct Trail {
    /// No other trail's, so a new conversation of the same process is told from the one before,
    /// whose steps have the same numbers.
    id: u64,
    /// By number, which is record order: a stretch read back later takes lower ones.
    steps: BTreeMap<i64, Held>,
    background: BTreeMap<i64, Background>,
    next_seq: i64,
    context_tokens: Option<u64>,
    /// The most kept pushed out steps that began before this.
    cut_ms: Option<i64>,
    /// While a stretch passed over may still be read back: ends whose step was not seen yet.
    unmatched: Option<Unmatched>,
}

impl Default for Trail {
    fn default() -> Self {
        static MADE: AtomicU64 = AtomicU64::new(0);
        Self {
            id: MADE.fetch_add(1, Ordering::Relaxed),
            steps: BTreeMap::new(),
            background: BTreeMap::new(),
            next_seq: 0,
            context_tokens: None,
            cut_ms: None,
            unmatched: None,
        }
    }
}

#[derive(Default)]
struct Unmatched {
    /// A result's time and error mark, by tool-use id.
    results: HashMap<String, (i64, bool)>,
    background: HashSet<String>,
}

impl Trail {
    /// Takes one appended record's tool uses, results, background ends and token usage.
    /// O(uses × log steps + results × steps).
    pub(crate) fn take(&mut self, record: &Record) {
        self.next_seq = self.take_from(record, self.next_seq);
    }

    /// Takes records older than everything numbered from `before_seq` on, which it lowers to the
    /// first number they took. What is newer stays as it was read.
    pub(crate) fn take_earlier(&mut self, records: &[Record], before_seq: &mut i64) {
        let uses: usize = records.iter().map(|record| record.uses.len()).sum();
        *before_seq -= i64::try_from(uses).unwrap_or(SEQ_ROOM);
        let newest_context = self.context_tokens;
        let mut seq = *before_seq;
        for record in records {
            seq = self.take_from(record, seq);
        }
        self.context_tokens = newest_context.or(self.context_tokens);
    }

    /// A stretch was passed over and may be read back: where the numbers after it start.
    pub(crate) fn leave_room(&mut self) -> i64 {
        // An earlier stretch still unread takes the numbers under where this one's would start.
        if !self.steps.is_empty() || self.unmatched.is_some() {
            self.next_seq += SEQ_ROOM;
        }
        self.unmatched.get_or_insert_default();
        self.next_seq
    }

    /// Nothing passed over is read back any more. `unread_before`: the newest stretch left unread
    /// lies before this number, so a step or a background command under it with no end seen may
    /// have ended there and goes.
    pub(crate) fn end_earlier(&mut self, unread_before: Option<i64>) {
        self.unmatched = None;
        if let Some(before) = unread_before {
            self.steps
                .retain(|seq, held| *seq >= before || held.step.ended_at_ms.is_some());
            self.background.retain(|seq, _| *seq >= before);
        }
    }

    /// Takes one record, numbering its steps from `seq` on; the next number.
    fn take_from(&mut self, record: &Record, mut seq: i64) -> i64 {
        if let Some(tokens) = record.context_tokens {
            self.context_tokens = Some(tokens);
        }
        if let Some(at_ms) = record.at_ms {
            let cwd = record.cwd.as_deref().map(Path::new);
            for tool_use in &record.uses {
                self.start(seq, tool_use, at_ms, cwd);
                seq += 1;
            }
            for result in &record.results {
                self.end(&result.id, at_ms, result.is_error);
            }
        }
        if let Some(id) = record
            .task_end
            .as_ref()
            .and_then(|end| end.tool_use_id.as_deref())
        {
            self.background.retain(|_, held| held.id != id);
            if let Some(unmatched) = &mut self.unmatched {
                unmatched.background.insert(id.to_string());
            }
        }
        seq
    }

    fn end(&mut self, id: &str, at_ms: i64, is_error: bool) {
        if let Some(held) = self.steps.values_mut().find(|held| held.id == id) {
            if held.step.ended_at_ms.is_none() || (is_error && !held.step.failed) {
                let step = Arc::make_mut(&mut held.step);
                step.ended_at_ms.get_or_insert(at_ms);
                step.failed |= is_error;
            }
        } else if let Some(unmatched) = &mut self.unmatched {
            unmatched.results.insert(id.to_string(), (at_ms, is_error));
        }
        // A background command whose start failed is not running.
        if is_error {
            self.background.retain(|_, held| held.id != id);
        }
    }

    fn start(&mut self, seq: i64, tool_use: &ToolUse, at_ms: i64, cwd: Option<&Path>) {
        if self.steps.values().any(|held| held.id == tool_use.id) {
            return;
        }
        let Some(tool) = tool_name(&tool_use.name) else {
            return;
        };
        let end = self
            .unmatched
            .as_mut()
            .and_then(|unmatched| unmatched.results.remove(&tool_use.id));
        let line = line_of(tool_use, cwd);
        let held = Held {
            id: tool_use.id.clone(),
            step: Arc::new(KnownStep {
                tool,
                line: TrailLine {
                    words: line.words,
                    description: line.description,
                    script_lines: line.script_lines,
                    kind: line.kind,
                },
                started_at_ms: at_ms,
                ended_at_ms: end.map(|(ended_ms, _)| ended_ms),
                failed: end.is_some_and(|(_, is_error)| is_error),
                named: files_of(tool_use, cwd),
            }),
            full: line.full,
            question: (tool_use.name == QUESTION_TOOL)
                .then_some(tool_use.input.question.as_deref())
                .flatten()
                .and_then(|text| masked_line(text, QUESTION_MAX_CHARS)),
        };
        let still_runs = !held.step.failed
            && !self
                .unmatched
                .as_ref()
                .is_some_and(|unmatched| unmatched.background.contains(&tool_use.id));
        if tool_use.input.run_in_background && tool_use.input.command.is_some() && still_runs {
            let running = Background {
                id: tool_use.id.clone(),
                step: AgentStep {
                    ended_at_ms: None,
                    ..held.shown()
                },
            };
            self.background.insert(seq, running);
            while self.background.len() > BACKGROUND_KEPT {
                self.background.pop_first();
            }
        }
        self.steps.insert(seq, held);
    }

    /// Lets go of steps that ended before the window and of the oldest past `STEPS_KEPT`, and of
    /// whole commands no row shows; the last `RECENT_KEPT` stay. O(steps).
    pub(crate) fn settle(&mut self, now_ms: i64) {
        let first_recent = self.first_recent();
        self.steps.retain(|seq, held| {
            *seq >= first_recent
                || held
                    .step
                    .ended_at_ms
                    .is_none_or(|ended_ms| ended_ms >= now_ms - WINDOW_MS)
        });
        for held in self.steps.range_mut(..first_recent).map(|(_, held)| held) {
            held.full = None;
        }
        while self.steps.len() > STEPS_KEPT {
            self.steps.pop_first();
            let oldest = self.steps.values().next();
            self.cut_ms = self.cut_ms.max(oldest.map(|held| held.step.started_at_ms));
        }
    }

    /// Steps that began before this were pushed out by newer ones.
    pub(crate) fn cut_ms(&self) -> Option<i64> {
        self.cut_ms
    }

    /// The number of the oldest of the last `RECENT_KEPT` steps.
    fn first_recent(&self) -> i64 {
        self.steps
            .keys()
            .rev()
            .nth(RECENT_KEPT - 1)
            .or_else(|| self.steps.keys().next())
            .copied()
            .unwrap_or_default()
    }

    fn recent(&self) -> impl DoubleEndedIterator<Item = &Held> {
        self.steps
            .range(self.first_recent()..)
            .map(|(_, held)| held)
    }

    pub(crate) fn id(&self) -> u64 {
        self.id
    }

    /// Every step held, by its number.
    pub(crate) fn known_steps(&self) -> BTreeMap<i64, Arc<KnownStep>> {
        self.steps
            .iter()
            .map(|(seq, held)| (*seq, Arc::clone(&held.step)))
            .collect()
    }

    /// The number the next step takes.
    pub(crate) fn next_seq(&self) -> i64 {
        self.next_seq
    }

    pub(crate) fn len(&self) -> usize {
        self.steps.len()
    }

    /// When each step began that `cut_through` may take.
    pub(crate) fn starts_before_recent(&self) -> impl Iterator<Item = i64> {
        self.steps
            .range(..self.first_recent())
            .map(|(_, held)| held.step.started_at_ms)
    }

    /// Lets go of every step that began up to `ms`, but for the last `RECENT_KEPT`.
    pub(crate) fn cut_through(&mut self, ms: i64) {
        let first_recent = self.first_recent();
        let before = self.steps.len();
        self.steps
            .retain(|seq, held| *seq >= first_recent || held.step.started_at_ms > ms);
        if self.steps.len() < before {
            self.cut_ms = self.cut_ms.max(Some(ms + 1));
        }
    }

    #[cfg(test)]
    pub(crate) fn starts(&self) -> Vec<i64> {
        self.steps
            .values()
            .map(|held| held.step.started_at_ms)
            .collect()
    }

    /// The paths the steps held named.
    #[cfg(test)]
    pub(crate) fn opened(&self) -> Vec<std::path::PathBuf> {
        self.steps
            .values()
            .flat_map(|held| held.step.named.iter().map(|file| file.path.clone()))
            .collect()
    }

    /// What the page gets; `with_question`: a lead agent's, never a subagent's.
    pub(crate) fn steps(&self, with_question: bool) -> AgentSteps {
        let question = with_question
            .then(|| {
                self.recent()
                    .rev()
                    .find(|held| held.question.is_some() && held.step.ended_at_ms.is_none())
                    .and_then(|held| held.question.clone())
            })
            .flatten();
        AgentSteps {
            recent: self.recent().map(Held::shown).collect(),
            background: self
                .background
                .values()
                .map(|held| held.step.clone())
                .collect(),
            question,
            context_tokens: self.context_tokens,
        }
    }
}

/// The files a tool use named for certain: a file tool's own path, or those of its command. A
/// command left running in the background names none, since its failure would not be seen.
fn files_of(tool_use: &ToolUse, cwd: Option<&Path>) -> Vec<NamedFile> {
    let input = &tool_use.input;
    let (path, act) = match tool_use.name.as_str() {
        "Bash" if !input.run_in_background => {
            return input
                .command
                .as_deref()
                .map_or_else(Vec::new, |command| files_opened(command, cwd));
        }
        "Read" => (&input.file_path, Act::Read),
        "Edit" | "Write" | "MultiEdit" => (&input.file_path, Act::Change),
        "NotebookEdit" => (&input.notebook_path, Act::Change),
        _ => return vec![],
    };
    let path = path.as_deref().map(Path::new).and_then(|path| {
        if path.is_absolute() {
            return Some(path.to_path_buf());
        }
        Some(cwd?.join(path))
    });
    path.map(|path| NamedFile { path, act })
        .into_iter()
        .collect()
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
                description: description.and_then(|text| masked_line(text, DESCRIPTION_MAX_CHARS)),
                ..empty_line()
            },
        },
        _ => empty_line(),
    }
}
