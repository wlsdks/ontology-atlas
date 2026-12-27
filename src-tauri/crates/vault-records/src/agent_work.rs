//! `acp-work.jsonl`: one line for each decision about a write an agent in the app asked for, and one
//! more when that write ended. The page writes it
//! (`src/shared/lib/meaning-transition/agent-work-receipt.ts`).

use std::collections::HashMap;
use std::io::{self, Read};

use atlas_contract::{Count, Moment, wire};
use serde_json::Value;

use crate::VaultRecord;
use crate::fields::{Fields, Word};
use crate::last_lines::{LastLines, LogFormat, Written};
use crate::log::Pass;

/// As many decisions as the bell's inbox looks back over.
const DECISIONS_TOLD: usize = 50;
/// As many lines of one write as the page keeps items of.
const ITEMS_MAX: usize = 50;
const LOG: LogFormat = LogFormat {
    own: 1,
    written: Written::Whole,
    // More than twice what the writer keeps; a log merged by hand can hold more.
    most: 500,
    max_bytes: 16 * 1024 * 1024,
};
/// What a line written before 2026-11-29 holds as `approvedBy` for a write no one was asked about.
const LEGACY_APPROVED_BY: &str = "auto-approve";

/// The writes the agents in the app asked for in one vault. The counts are of the whole file.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentWork {
    /// None was asked for yet.
    Absent,
    Read {
        /// The last ones, each as its last line has it, the newest at the end.
        decisions: Vec<WorkDecision>,
        /// Lines a newer Atlas wrote.
        newer: Count,
        /// Lines that do not read.
        damaged: Count,
    },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct WorkDecisionId(String);

/// One write an agent asked for, and what was decided.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkDecision {
    pub id: WorkDecisionId,
    pub updated_at: Moment,
    /// The program that runs the agent, `claude-acp`.
    pub agent: String,
    /// What the person had asked, cut short.
    pub request: String,
    pub tool: String,
    pub decision: Verdict,
    pub result: WorkResult,
    /// Concepts and relations it would write.
    pub items: Count,
    /// Written without a card, so no person pressed.
    pub applied_without_review: bool,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Allowed,
    Rejected,
}

impl Word for Verdict {
    const WORDS: &'static [(&'static str, Self)] =
        &[("allowed", Self::Allowed), ("rejected", Self::Rejected)];
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkResult {
    Pending,
    Completed,
    Failed,
    Cancelled,
    /// Rejected, so it never ran.
    NotRun,
}

impl Word for WorkResult {
    const WORDS: &'static [(&'static str, Self)] = &[
        ("pending", Self::Pending),
        ("completed", Self::Completed),
        ("failed", Self::Failed),
        ("cancelled", Self::Cancelled),
        ("not-run", Self::NotRun),
    ];
}

impl VaultRecord for AgentWork {
    const FILE: &'static str = "acp-work.jsonl";
    const ABSENT: Self = Self::Absent;

    fn read(from: impl Read, is_out_of_time: impl FnMut() -> bool) -> io::Result<Pass<Self>> {
        Ok(
            LastLines::read(from, LOG, is_out_of_time, line)?.map(|last| Self::Read {
                decisions: last_of_each(last.entries),
                newer: last.newer,
                damaged: last.damaged,
            }),
        )
    }
}

/// Which decision a line is about: two sessions can give a tool call the same id.
#[derive(PartialEq, Eq, Hash)]
struct DecisionKey {
    id: WorkDecisionId,
    origin: Option<Origin>,
}

/// O(lines) time and memory, and a sort of the decisions.
fn last_of_each(lines: Vec<(DecisionKey, WorkDecision)>) -> Vec<WorkDecision> {
    let mut place_of = HashMap::with_capacity(lines.len());
    let mut decisions = Vec::with_capacity(lines.len());
    for (key, decision) in lines {
        let place = *place_of.entry(key).or_insert(decisions.len());
        match decisions.get_mut(place) {
            Some(earlier) => *earlier = decision,
            None => decisions.push(decision),
        }
    }
    decisions.sort_by_key(|decision: &WorkDecision| decision.updated_at);
    decisions.split_off(decisions.len().saturating_sub(DECISIONS_TOLD))
}

/// A line that contradicts itself tells nothing: a write shown as allowed must have been.
fn line(mut line: Fields) -> Option<(DecisionKey, WorkDecision)> {
    line.moment("at")?;
    let (decision, result) = (line.word("decision")?, line.word("result")?);
    if (decision == Verdict::Rejected) != (result == WorkResult::NotRun) {
        return None;
    }
    let applied_without_review = applied_without_review(&line)?;
    if applied_without_review && decision == Verdict::Rejected {
        return None;
    }
    let origin = line.optional("origin", origin).ok()?;
    let ended = line.optional("writerCorrelation", writer_ended).ok()?;
    let is_borne_out = match (&ended, &origin) {
        (None, _) => true,
        (Some(ended), Some(_)) => *ended == end_word(result),
        (Some(_), None) => false,
    };
    if !is_borne_out {
        return None;
    }
    let told = WorkDecision {
        id: line.text("id").map(WorkDecisionId)?,
        updated_at: line.moment("updatedAt")?,
        agent: line.text("agent")?,
        request: line.text("request")?,
        tool: line.text("tool")?,
        decision,
        result,
        items: items(&mut line)?,
        applied_without_review,
    };
    let key = DecisionKey {
        id: told.id.clone(),
        origin,
    };
    Some((key, told))
}

/// None when either field that says it holds another value.
fn applied_without_review(line: &Fields) -> Option<bool> {
    let says = match line.get("appliedWithoutReview") {
        None => false,
        Some(Value::Bool(true)) => true,
        Some(_) => return None,
    };
    let said = match line.get("approvedBy") {
        None => false,
        Some(Value::String(by)) if by == LEGACY_APPROVED_BY => true,
        Some(_) => return None,
    };
    Some(says || said)
}

#[derive(PartialEq, Eq, Hash)]
struct Origin {
    session_generation: u64,
    session: String,
    turn: String,
    /// As JSON: `7` and `"7"` are two requests.
    request: String,
    tool_call: String,
}

/// A line written before 2026-12-24 names the path of its folder in `vaultId`. A decision can have one
/// such line and one without, so the path is checked and is no part of which decision it is.
fn origin(mut origin: Fields) -> Option<Origin> {
    if origin.get("vaultId").is_some() {
        origin.trimmed("vaultId")?;
    }
    let request = match origin.get("requestId")? {
        request @ (Value::String(_) | Value::Number(_)) => request.to_string(),
        _ => return None,
    };
    Some(Origin {
        session_generation: origin.whole_number("sessionGeneration")?,
        session: origin.trimmed("sessionId")?,
        turn: origin.trimmed("userEventId")?,
        request,
        tool_call: origin.trimmed("toolCallId")?,
    })
}

/// How the tool call ended for the vault server that wrote.
fn writer_ended(mut writer: Fields) -> Option<String> {
    let is_verified = writer.is_text("status", "verified")
        && writer.is_text("toolCall", "structured-mcp")
        && writer.is_text("approval", "structured-mcp");
    if !is_verified {
        return None;
    }
    writer.trimmed("server")?;
    writer.trimmed("tool")?;
    writer.text("terminal")
}

/// The word for that end which a line with this result holds.
fn end_word(result: WorkResult) -> &'static str {
    match result {
        WorkResult::Pending => "pending",
        WorkResult::Completed => "completed",
        WorkResult::Failed => "failed",
        WorkResult::Cancelled => "cancelled",
        WorkResult::NotRun => "not-observed",
    }
}

fn items(line: &mut Fields) -> Option<Count> {
    let items = line.whole_list("items")?;
    let items = items.get(..ITEMS_MAX).unwrap_or(&items);
    let is_item = |item: &Value| {
        matches!(item.get("target"), Some(Value::String(_) | Value::Null))
            && item.get("operation").is_some_and(Value::is_string)
            && item.get("fields").is_some_and(Value::is_array)
    };
    items
        .iter()
        .all(is_item)
        .then(|| Count::of(items.len() as u64))
}

#[cfg(test)]
#[path = "agent_work_tests.rs"]
mod tests;
