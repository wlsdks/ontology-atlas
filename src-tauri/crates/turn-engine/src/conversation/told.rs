//! What an agent tells beside its rows: its plan, its commands, how full the conversation is, and
//! what it still waits for.

use std::collections::HashSet;

use serde_json::{Map, Number, Value};

use super::adapter::Limits;
use super::calls::CallRow;
use super::rows::{RowBody, Rows};
use crate::limits::{PLAN_ENTRIES, PLAN_ENTRY_LETTERS};
use crate::protocol::wire::{ContextWindow, Cost, Json, Plan, PlanEntry, SlashCommand};

/// How far the agent says it is with its own plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlanProgress {
    pub total: usize,
    pub done: usize,
    pub steps: PlanSteps,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanSteps {
    AsFirstTold,
    /// Their number changed since, so the done ones are no steady progress.
    Replanned,
}

impl PlanProgress {
    /// `None` for a plan that cannot be counted.
    pub(super) fn read(before: Option<&Self>, plan: &Plan) -> Option<Self> {
        let entries = plan.entries.as_deref()?;
        let is_plan = (1..=PLAN_ENTRIES).contains(&entries.len());
        if !is_plan || !entries.iter().all(is_step) {
            return None;
        }
        let total = entries.len();
        let done = entries.iter().filter(|entry| is_done(entry)).count();
        let has_changed =
            before.is_some_and(|plan| plan.steps == PlanSteps::Replanned || plan.total != total);
        let steps = if has_changed {
            PlanSteps::Replanned
        } else {
            PlanSteps::AsFirstTold
        };
        Some(Self { total, done, steps })
    }
}

fn is_done(entry: &PlanEntry) -> bool {
    entry.status.as_deref() == Some("completed")
}

fn is_step(entry: &PlanEntry) -> bool {
    let is_among = |word: &Option<String>, words: [&str; 3]| {
        word.as_deref().is_some_and(|word| words.contains(&word))
    };
    let says = entry.content.as_deref().is_some_and(|content| {
        !content.trim().is_empty() && content.encode_utf16().count() <= PLAN_ENTRY_LETTERS
    });
    says && is_among(&entry.priority, ["high", "medium", "low"])
        && is_among(&entry.status, ["pending", "in_progress", "completed"])
}

/// The commands with a name to type, each once.
pub(super) fn commands(told: Option<Vec<SlashCommand>>) -> Vec<SlashCommand> {
    let mut seen = HashSet::new();
    let told = told.unwrap_or_default().into_iter();
    let named = told.map(|command| SlashCommand {
        name: command.name.trim().to_string(),
        description: command
            .description
            .map(|words| words.trim().to_string())
            .filter(|words| !words.is_empty()),
    });
    named
        .filter(|command| !command.name.is_empty() && seen.insert(command.name.clone()))
        .collect()
}

/// The last figures the agent gave of each.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Usage {
    pub context: Option<ContextFill>,
    pub cost: Option<Cost>,
    pub limits: Limits,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContextFill {
    pub used_tokens: Number,
    pub window_tokens: Number,
}

impl Usage {
    /// Each part stands alone: one that is no figure leaves the one before it.
    pub(super) fn with(&self, told: ContextWindow, limits: Limits) -> Self {
        let context = told
            .used
            .zip(told.size)
            .filter(|(used, size)| is_count(used) && is_count(size) && size.as_f64() != Some(0.0));
        let context = context.map(|(used_tokens, window_tokens)| ContextFill {
            used_tokens,
            window_tokens,
        });
        let cost = told
            .cost
            .filter(|cost| is_count(&cost.amount) && is_currency(&cost.currency));
        Self {
            context: context.or_else(|| self.context.clone()),
            cost: cost.or_else(|| self.cost.clone()),
            limits: Limits {
                five_hours: limits.five_hours.or(self.limits.five_hours),
                week: limits.week.or(self.limits.week),
            },
        }
    }
}

fn is_count(number: &Number) -> bool {
    number.as_f64().is_some_and(|number| number >= 0.0)
}

fn is_currency(code: &str) -> bool {
    code.len() == 3 && code.bytes().all(|letter| letter.is_ascii_uppercase())
}

/// The commands the agent left running and waits for.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WaitsFor {
    pub count: usize,
    /// The ones a call of the conversation is known to have started, as they were written.
    pub commands: Vec<String>,
}

impl WaitsFor {
    /// `described` are the program's words for them; each is matched to the last call that used the
    /// same. O(calls) once.
    pub(super) fn read(described: &[String], rows: &Rows) -> Self {
        let mut started: Vec<Started> = if described.is_empty() {
            Vec::new()
        } else {
            rows.iter()
                .filter_map(|row| Started::read(&row.body))
                .collect()
        };
        let commands = described.iter().filter_map(|words| {
            let at = started.iter().rposition(|call| call.described == *words)?;
            let command = started.remove(at).command;
            Some(command.split_whitespace().collect::<Vec<_>>().join(" "))
        });
        Self {
            count: described.len(),
            commands: commands.collect(),
        }
    }
}

struct Started {
    command: String,
    described: String,
}

impl Started {
    fn read(body: &RowBody) -> Option<Self> {
        let RowBody::Call(call) = body else {
            return None;
        };
        let CallRow { input, .. } = call.as_ref();
        let input: Map<String, Value> =
            input.as_ref().and_then(|input: &Json| input.parse().ok())?;
        // An envelope of a tool server holds the arguments one level down.
        let inside = input.get("arguments").and_then(Value::as_object);
        let is_envelope = ["server", "tool"]
            .iter()
            .all(|name| input.get(*name).is_some_and(Value::is_string));
        let arguments = inside.filter(|_| is_envelope).unwrap_or(&input);
        let command = word(arguments, "command")?;
        Some(Self {
            described: word(&input, "description").unwrap_or_else(|| command.clone()),
            command,
        })
    }
}

fn word(members: &Map<String, Value>, name: &str) -> Option<String> {
    let word = members.get(name)?.as_str()?.trim();
    (!word.is_empty()).then(|| word.to_string())
}
