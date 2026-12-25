//! What a plan tells the agent to do next: run the call, or narrow it first. Only a walk gets
//! cheaper with other arguments; any other operation reads the whole graph once whatever it is
//! sent, so asking for a narrower call would keep an agent from ever running it.

use serde::Serialize;

use super::cost_class::CostClass;
use super::planned_arguments::{ArgumentValue, PlannedArguments, SuggestedCall};
use crate::query::operation::Operation;
use crate::query::walks::WalkOperation;

/// The relations a narrower call is limited to when it names none.
const SAFER_TYPES: [&str; 2] = ["depends_on", "relates"];
const SAFER_LIMIT: usize = 25;
const SAFER_HOPS_CEILING: usize = 3;
const SAFER_DEPTH_CEILING: usize = 2;

#[derive(Serialize)]
pub struct ExecutionAdvice {
    #[serde(rename = "shouldRun")]
    should_run: bool,
    #[serde(rename = "nextStep")]
    next_step: &'static str,
    recommendation: &'static str,
    #[serde(rename = "suggestedQuery")]
    suggested_query: SuggestedCall,
    #[serde(rename = "saferQuery", skip_serializing_if = "Option::is_none")]
    safer_query: Option<SuggestedCall>,
}

fn set_count(arguments: &mut PlannedArguments, name: &'static str, value: usize) {
    arguments.put(name, ArgumentValue::Count(value));
}

fn lowered(arguments: &PlannedArguments, name: &str, ceiling: usize, fallback: usize) -> usize {
    arguments
        .count(name)
        .filter(|sent| *sent > 0)
        .unwrap_or(fallback)
        .min(ceiling)
}

fn without_types_name_the_usual_two(arguments: &mut PlannedArguments) {
    if !arguments.has_names("types") {
        arguments.put("types", ArgumentValue::names(&SAFER_TYPES));
    }
}

/// `suggested` with fewer hops and the usual relations only, when that is another call that costs
/// less; `None` for a call that costs the same however it is written.
fn narrowed(target: Operation, suggested: &SuggestedCall) -> Option<SuggestedCall> {
    let mut narrower = suggested.arguments().clone();
    let arguments = &mut narrower;
    let (reach, ceiling) = match target {
        Operation::Walk(WalkOperation::Path | WalkOperation::ExplainRelation) => {
            ("maxHops", SAFER_HOPS_CEILING)
        }
        Operation::Walk(
            WalkOperation::Reachability
            | WalkOperation::Impact
            | WalkOperation::BlastRadius
            | WalkOperation::Subgraph,
        ) => {
            let limit = lowered(arguments, "limit", SAFER_LIMIT, SAFER_LIMIT);
            set_count(arguments, "limit", limit);
            ("depth", SAFER_DEPTH_CEILING)
        }
        _ => return None,
    };
    if let Some(steps) = arguments.count(reach) {
        set_count(arguments, reach, steps.saturating_sub(1).clamp(1, ceiling));
    }
    without_types_name_the_usual_two(arguments);
    let narrower = SuggestedCall::of(suggested.operation(), &narrower);
    (narrower != *suggested).then_some(narrower)
}

impl ExecutionAdvice {
    pub fn of(target: Operation, cost: CostClass, suggested: SuggestedCall) -> Self {
        let safer_query = (cost == CostClass::High)
            .then(|| narrowed(target, &suggested))
            .flatten();
        let should_run = safer_query.is_none();
        let (next_step, recommendation) = if should_run {
            ("run", "Run suggestedQuery as planned.")
        } else {
            (
                "narrow",
                "Narrow the query before running it; reduce depth/hops, add relation types, or lower limit.",
            )
        };
        Self {
            should_run,
            next_step,
            recommendation,
            suggested_query: suggested,
            safer_query,
        }
    }
}
