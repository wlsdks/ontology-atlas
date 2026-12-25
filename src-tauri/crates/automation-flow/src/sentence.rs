//! The parts of the sentence under the canvas, composed from the blocks alone: what starts the
//! automation, what it reads, each AI step, what is made or sent on the way that needs no branch,
//! and each way of each branch with what is made or sent at its end. Data only: the screen words
//! it in the person's locale.

use std::collections::HashSet;

use serde::Serialize;

use crate::blocks::{BranchTest, Connect, MakeWhat, ReadWhat, StartWhen, Step};
use crate::judge::Automation;
use crate::layout_order::layout_order;
use crate::refusal::Exit;
use crate::structure::Graph;
use crate::values::BlockId;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentenceParts {
    /// Always there for a judged automation, which has one Start.
    pub start: Option<StartPart>,
    /// In layout order.
    pub reads: Vec<ReadPart>,
    pub ai_steps: Vec<AiStepPart>,
    /// What is made or sent on a way that passes no branch.
    pub ends: Vec<WayPart>,
    pub branches: Vec<BranchPart>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartPart {
    pub block: BlockId,
    pub when: StartWhen,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadPart {
    pub block: BlockId,
    pub what: ReadWhat,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStepPart {
    pub block: BlockId,
    pub title: String,
    /// `None` is the person's coding agent.
    pub bot: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchPart {
    pub block: BlockId,
    pub test: BranchTest,
    /// Empty when the way is not drawn: the run ends there.
    pub yes: Vec<WayPart>,
    pub no: Vec<WayPart>,
}

/// What happens at the end of a way.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "part",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum WayPart {
    Made {
        block: BlockId,
        what: MakeWhat,
        /// An Ask me stands on the way before it.
        asks_first: bool,
        /// Made once per item of this For each.
        for_each: Option<BlockId>,
    },
    Sent {
        block: BlockId,
        to: SendTo,
        asks_first: bool,
        for_each: Option<BlockId>,
    },
    /// The way meets another branch, whose own part says what follows.
    Branch { block: BlockId },
}

/// Where a send goes, as the person typed it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "via", rename_all = "camelCase")]
pub enum SendTo {
    Service {
        service: String,
        to: String,
    },
    /// A pasted incoming address, by the name it has on this computer.
    Connection {
        connection: String,
    },
}

/// The sentence parts of `automation`.
pub fn sentence_parts(automation: &Automation) -> SentenceParts {
    let (graph, start) = automation.graph();
    let blocks = automation.blocks();
    let in_order: Vec<usize> = layout_order(automation)
        .layers
        .iter()
        .flatten()
        .filter_map(|id| blocks.iter().position(|block| block.id == *id))
        .collect();
    let unasked = reached_without_asking(automation, &graph, &[start], Past::Branches);
    let mut reads = Vec::new();
    let mut ai_steps = Vec::new();
    let mut branches = Vec::new();
    for &at in &in_order {
        let Some(block) = blocks.get(at) else {
            continue;
        };
        match &block.step {
            Step::Read { what } => reads.push(ReadPart {
                block: block.id.clone(),
                what: what.clone(),
            }),
            Step::AiStep(step) => ai_steps.push(AiStepPart {
                block: block.id.clone(),
                title: step.title.clone(),
                bot: step.bot.clone(),
            }),
            Step::Branch { test } => {
                let way = |exit: Exit| {
                    let targets = graph
                        .out(at)
                        .iter()
                        .filter(|edge| edge.exit == exit)
                        .map(|edge| edge.to);
                    let entry = WayEntry {
                        asked: !unasked.contains(&at),
                        for_each: innermost_for_each(automation, &graph, at),
                    };
                    way_from(automation, &graph, targets.collect(), entry)
                };
                branches.push(BranchPart {
                    block: block.id.clone(),
                    test: test.clone(),
                    yes: way(Exit::Yes),
                    no: way(Exit::No),
                });
            }
            _ => {}
        }
    }
    let start_part = blocks.get(start).and_then(|block| match &block.step {
        Step::Start { when } => Some(StartPart {
            block: block.id.clone(),
            when: when.clone(),
        }),
        _ => None,
    });
    SentenceParts {
        start: start_part,
        reads,
        ai_steps,
        ends: way_from(automation, &graph, vec![start], WayEntry::default())
            .into_iter()
            .filter(|part| !matches!(part, WayPart::Branch { .. }))
            .collect(),
        branches,
    }
}

/// Whether a walk goes on past a branch or ends at it.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Past {
    Branches,
    Nothing,
}

/// What already holds where a way begins: whether every way to it passed an Ask me, and the
/// For each whose body it is in.
#[derive(Clone, Copy, Default)]
struct WayEntry {
    asked: bool,
    for_each: Option<usize>,
}

/// The For each whose body holds the block at `at`; the one with the smallest body, when several
/// lie one in another.
fn innermost_for_each(automation: &Automation, graph: &Graph, at: usize) -> Option<usize> {
    let blocks = automation.blocks();
    (0..blocks.len())
        .filter(|each| {
            blocks
                .get(*each)
                .is_some_and(|block| matches!(block.step, Step::ForEach { .. }))
        })
        .map(|each| (each, graph.body_of(each)))
        .filter(|(_, body)| body.get(at) == Some(&true))
        .min_by_key(|(_, body)| body.iter().filter(|is_inside| **is_inside).count())
        .map(|(each, _)| each)
}

/// The blocks some way from `from` reaches without passing an Ask me: a make or a send among them
/// may run without the person saying yes first.
fn reached_without_asking(
    automation: &Automation,
    graph: &Graph,
    from: &[usize],
    past: Past,
) -> HashSet<usize> {
    let blocks = automation.blocks();
    let mut reached = HashSet::new();
    let mut stack = from.to_vec();
    while let Some(at) = stack.pop() {
        if !reached.insert(at) {
            continue;
        }
        let stops = blocks.get(at).is_none_or(|block| match block.step {
            Step::AskMe { .. } => true,
            Step::Branch { .. } => past == Past::Nothing,
            _ => false,
        });
        if !stops {
            stack.extend(graph.out(at).iter().map(|edge| edge.to));
        }
    }
    reached
}

/// The makes and sends the lines from `from` reach before any branch, and the branches they
/// meet, each once, in the order a walk along the lines in file order meets them. A make or a send
/// asks first only when every way to it passes an Ask me.
fn way_from(
    automation: &Automation,
    graph: &Graph,
    from: Vec<usize>,
    entry: WayEntry,
) -> Vec<WayPart> {
    let blocks = automation.blocks();
    let unasked = reached_without_asking(automation, graph, &from, Past::Nothing);
    let mut parts = Vec::new();
    let mut listed: HashSet<usize> = HashSet::new();
    let mut walked: HashSet<(usize, Option<usize>)> = HashSet::new();
    let mut stack: Vec<(usize, Option<usize>)> = from
        .into_iter()
        .rev()
        .map(|at| (at, entry.for_each))
        .collect();
    while let Some((at, for_each)) = stack.pop() {
        if !walked.insert((at, for_each)) {
            continue;
        }
        let asked = entry.asked || !unasked.contains(&at);
        let Some(block) = blocks.get(at) else {
            continue;
        };
        let for_each_id = for_each
            .and_then(|each| blocks.get(each))
            .map(|each| each.id.clone());
        let part = match &block.step {
            Step::Branch { .. } => {
                if listed.insert(at) {
                    parts.push(WayPart::Branch {
                        block: block.id.clone(),
                    });
                }
                continue;
            }
            Step::Make { what, .. } => Some(WayPart::Made {
                block: block.id.clone(),
                what: what.clone(),
                asks_first: asked,
                for_each: for_each_id,
            }),
            Step::Connect(Connect::Send { service, to, .. }) => Some(WayPart::Sent {
                block: block.id.clone(),
                to: SendTo::Service {
                    service: service.clone(),
                    to: to.clone(),
                },
                asks_first: asked,
                for_each: for_each_id,
            }),
            Step::Connect(Connect::SendToAddress { connection, .. }) => Some(WayPart::Sent {
                block: block.id.clone(),
                to: SendTo::Connection {
                    connection: connection.clone(),
                },
                asks_first: asked,
                for_each: for_each_id,
            }),
            _ => None,
        };
        if let Some(part) = part
            && listed.insert(at)
        {
            parts.push(part);
        }
        for edge in graph.out(at).iter().rev() {
            let each = if edge.exit == Exit::Body {
                Some(at)
            } else {
                for_each
            };
            stack.push((edge.to, each));
        }
    }
    parts
}
