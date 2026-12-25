//! Each process's flow (`docs/specs/2026-12-05-organization-flow.md`, "The shape" and "Rules the
//! judge and the readers apply"): from the folder as it stands on `today`, the steps of every
//! process in order, who does each, the arrows between them in the basis each rests on, the gates,
//! and what hangs on the process. Standing answers, accounts that differ, open and past-due
//! commitments and measures are the signals' and the measures' own; nothing here decides them a
//! second way.
//!
//! The rules the plan leaves open, decided here:
//!
//! - A process is a work document another work's standing `part_of` names; its steps are those
//!   works. The process itself is never a step of its own flow: the judge sets aside a `then`
//!   between a process and one of its steps (`then-with-own-process`), and one that survives
//!   draws no arrow.
//! - An arrow is every standing `then` between two steps of the process, one per pair of ends.
//! - The walk that finds returns starts at the first steps (no arrow points to them) in the
//!   folder's order, then at a step every arrow into which carries an `if` (a loop back to the
//!   first step), then at any step not yet reached; from a step it follows arrows with a
//!   written claim first, then the rest, each in the order its first claim is written. An arrow
//!   to a step still on the way is a return; the layers are the longest way from a first step
//!   along every other arrow, and the steps are in layer order, then in the order the walk
//!   reached them.
//! - A step no `then` enters or leaves has no stated order: it comes after every ordered step,
//!   one layer past the last, with no `number`; the ordered steps are numbered from 1 in order.
//! - The bases a step rests on are those of its standing `part_of` claims naming the process, of
//!   the arrows that touch it, and of its standing `done_by` claims.
//! - `skips`: for an arrow with no written claim, the steps that lie on a written way from its
//!   start to its end, returns left out.
//! - `onlyWritten`: a step that rests on written claims alone and that an arrow with a seen claim
//!   skips; an arrow that rests on written claims alone and touches such a step.
//! - `onlySeenOrSaid`: an arrow with no written claim, in a process some written arrow has; a
//!   process with one account marks none.
//! - `noDoer`: a step with no standing `done_by`. Such a step is drawn in the row of its
//!   process's doer when the process has exactly one standing `done_by`, still `noDoer`: a
//!   placement default, not a claim. The "not known" row holds only the steps left with no row.
//! - The count: for each basis, the steps that rest on it. A standing `steps` answer differs when
//!   its leading whole number is not the count of one of its bases (the number of all steps when
//!   no step rests on that basis), or when it starts with no number.

use std::collections::{BTreeSet, HashMap, HashSet, VecDeque};

use serde::Serialize;

use crate::document_judgement::Claim;
use crate::folder_read::FolderRead;
use crate::folder_reading::{DocumentReference, Reading};
use crate::measures::{
    MeasureValue, MeasureVerdictKind, OrganizationMeasure, TargetBound, organization_measures,
};
use crate::shape::{Basis, CHANGES, Day, DocumentType, PART_OF, THEN};

const DONE_BY: &str = "done_by";
const USES: &str = "uses";
const NEEDS: &str = "needs";
const TAKES: &str = "takes";
const STEPS: &str = "steps";
const THRESHOLD: &str = "threshold";
const DECIDED_BY: &str = "decided_by";
const ABOUT: &str = "about";

/// The flows of the folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrganizationFlow {
    /// Every process, the most steps first, then in the folder's order.
    pub processes: Vec<ProcessFlow>,
    /// The work documents that have no step and are no standing step of another, in the folder's
    /// order: where "Find the flow in the sources" can begin.
    pub without_steps: Vec<DocumentReference>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessFlow {
    pub slug: String,
    pub title: String,
    /// In order: by layer, then as the walk reached them.
    pub steps: Vec<FlowStep>,
    /// The doers in the order a case first reaches them, then `null` for "not known" when a step
    /// has no row: no doer of its own, and no single doer of the process.
    pub rows: Vec<Option<DocumentReference>>,
    /// In the order of their start, then of their end.
    pub arrows: Vec<FlowArrow>,
    /// One per decision a step needs, in the order of the steps.
    pub gates: Vec<FlowGate>,
    /// The open commitments about a system a step uses, a step, or the process: past due first,
    /// then by date.
    pub commitments: Vec<FlowCommitment>,
    /// The goals that change the process or a step, in the folder's order.
    pub goals: Vec<FlowGoal>,
    pub count: FlowCount,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowStep {
    pub slug: String,
    pub title: String,
    /// The longest way from a first step, returns left out; a first step is 0. A step whose
    /// order is not stated stands one layer after the last ordered one.
    pub layer: usize,
    /// Its place among the steps whose order is stated, from 1; `None` when no `then` enters or
    /// leaves it, so nothing says where it comes.
    pub number: Option<usize>,
    /// The standing `done_by` answers.
    pub doers: Vec<FlowLink>,
    /// The row the step is drawn in: its first doer, or with none of its own the process's doer
    /// when the process has exactly one (a placement default, not a claim); `None` in the "not
    /// known" row.
    pub row: Option<String>,
    /// The standing `uses` answers.
    pub systems: Vec<FlowLink>,
    /// The standing `takes` answers.
    pub takes: Vec<FlowValue>,
    /// The accounts give different values for how long it takes.
    pub takes_differ: bool,
    /// What the step rests on: its `part_of`, its arrows and its doers.
    pub bases: Vec<Basis>,
    pub only_written: bool,
    /// No standing `done_by` of its own, whatever row it is drawn in.
    pub no_doer: bool,
}

/// A standing answer that names a document, with the bases of the claims behind it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowLink {
    pub slug: String,
    pub title: String,
    pub bases: Vec<Basis>,
}

/// A standing literal answer, with the bases of the claims behind it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowValue {
    pub value: String,
    pub bases: Vec<Basis>,
}

/// An arrow's condition as one basis gives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowCondition {
    pub basis: Basis,
    #[serde(rename = "if")]
    pub condition: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowArrow {
    pub from: String,
    pub to: String,
    pub bases: Vec<Basis>,
    /// Each distinct condition with the basis of a claim that gives it.
    pub conditions: Vec<FlowCondition>,
    pub only_written: bool,
    pub only_seen_or_said: bool,
    /// It goes back to a step on the way to its start.
    pub returns: bool,
    /// The steps of the written way it goes around, in order; empty for an arrow with a written
    /// claim.
    pub skips: Vec<String>,
}

/// A decision a step needs, drawn on the way out of the step.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowGate {
    pub step: String,
    pub slug: String,
    pub title: String,
    pub thresholds: Vec<FlowValue>,
    /// The overview lists the decision's `threshold` as a place where accounts differ.
    pub thresholds_differ: bool,
    pub decided_by: Vec<FlowLink>,
    pub decided_by_differs: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowCommitment {
    pub slug: String,
    pub title: String,
    /// The first standing `about` answer that is the process, a step, or a system a step uses.
    pub about: String,
    pub due: Option<String>,
    pub state: Option<String>,
    pub past_due: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowGoal {
    pub slug: String,
    pub title: String,
    /// The standing `changes` answers that are the process or one of its steps.
    pub changes: Vec<String>,
    pub measures: Vec<FlowMeasure>,
}

/// A goal's measure as the measures answer it: its latest reading, target and verdict.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowMeasure {
    pub name: String,
    pub unit: Option<String>,
    pub latest: Option<MeasureValue>,
    pub latest_when: Option<String>,
    pub target: Option<FlowTarget>,
    pub verdict: MeasureVerdictKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowTarget {
    pub bound: TargetBound,
    pub value: MeasureValue,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowCount {
    /// For each basis some step rests on, how many steps do.
    pub by_basis: Vec<BasisCount>,
    /// Its steps, the process itself left out when a `then` puts it on its own path.
    pub steps: usize,
    /// The steps some `then` enters or leaves: those with a `number`.
    pub ordered: usize,
    /// The standing `steps` answers that differ from that count, each with the bases whose count
    /// it differs from.
    pub differing_claims: Vec<FlowValue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BasisCount {
    pub basis: Basis,
    pub steps: usize,
}

fn bases_of<'a>(claims: impl IntoIterator<Item = &'a Claim>) -> Vec<Basis> {
    claims
        .into_iter()
        .map(|claim| claim.basis)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

/// The distinct answers of `claims` in the order first written, each with its claims.
fn by_answer<'a>(claims: &[&'a Claim]) -> Vec<(&'a str, Vec<&'a Claim>)> {
    let mut answers: Vec<(&str, Vec<&Claim>)> = Vec::new();
    for claim in claims {
        match answers
            .iter_mut()
            .find(|(answer, _)| *answer == claim.answer)
        {
            Some((_, behind)) => behind.push(claim),
            None => answers.push((claim.answer.as_str(), vec![claim])),
        }
    }
    answers
}

/// One arrow while a flow is gathered: its ends as places among the process's nodes, and its
/// standing claims in the order they were met.
struct Arrow<'a> {
    from: usize,
    to: usize,
    claims: Vec<&'a Claim>,
}

impl Arrow<'_> {
    fn has(&self, basis: Basis) -> bool {
        self.claims.iter().any(|claim| claim.basis == basis)
    }

    fn way(&self) -> Way {
        Way {
            from: self.from,
            to: self.to,
            written: self.has(Basis::Written),
            // Some claim of it gives the condition under which a case goes this way.
            conditional: self.claims.iter().any(|claim| claim.condition.is_some()),
            first: self
                .claims
                .iter()
                .map(|claim| claim.index)
                .min()
                .unwrap_or(usize::MAX),
        }
    }
}

/// One arrow as the walk reads it: its ends as places among the nodes, whether paper gives it,
/// whether it is taken only under a condition, and its place among the arrows that leave with it.
pub(crate) struct Way {
    pub(crate) from: usize,
    pub(crate) to: usize,
    pub(crate) written: bool,
    pub(crate) conditional: bool,
    pub(crate) first: usize,
}

/// What the walk finds: which arrows return, each node's layer, and the nodes in order.
pub(crate) struct Walk {
    returns: Vec<bool>,
    layers: Vec<usize>,
    pub(crate) order: Vec<usize>,
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The walk of the plan's rules over `nodes` nodes and `arrows`, with explicit stacks so a long
/// process cannot overflow the call stack: a depth-first walk that marks returns, then the longest
/// way over every other arrow in topological order. Linear in nodes and arrows, with a sort of
/// each node's arrows.
pub(crate) fn walk(nodes: usize, arrows: &[Way]) -> Walk {
    #[derive(Clone, Copy, PartialEq)]
    enum State {
        New,
        OnTheWay,
        Done,
    }

    let mut out: Vec<Vec<usize>> = vec![Vec::new(); nodes];
    let mut pointed = vec![false; nodes];
    // A step every arrow into which carries an `if` is entered only in some cases: where every
    // step is entered, a case still starts at such a step rather than at the folder's first.
    let mut entered_always = vec![false; nodes];
    for (at, arrow) in arrows.iter().enumerate() {
        if let Some(list) = out.get_mut(arrow.from) {
            list.push(at);
        }
        if let Some(flag) = pointed.get_mut(arrow.to) {
            *flag = true;
        }
        if !arrow.conditional
            && let Some(flag) = entered_always.get_mut(arrow.to)
        {
            *flag = true;
        }
    }
    for list in &mut out {
        list.sort_by_key(|at| arrows.get(*at).map(|arrow| (!arrow.written, arrow.first)));
    }
    let mut state = vec![State::New; nodes];
    let mut returns = vec![false; arrows.len()];
    let mut reached = Vec::with_capacity(nodes);
    let starts = (0..nodes)
        .filter(|node| pointed.get(*node) == Some(&false))
        .chain((0..nodes).filter(|node| entered_always.get(*node) == Some(&false)))
        .chain(0..nodes);
    for start in starts {
        if state.get(start) != Some(&State::New) {
            continue;
        }
        if let Some(slot) = state.get_mut(start) {
            *slot = State::OnTheWay;
        }
        reached.push(start);
        let mut stack: Vec<(usize, usize)> = vec![(start, 0)];
        while let Some(&(node, next)) = stack.last() {
            let Some(&arrow_at) = out.get(node).and_then(|list| list.get(next)) else {
                if let Some(slot) = state.get_mut(node) {
                    *slot = State::Done;
                }
                stack.pop();
                continue;
            };
            if let Some(top) = stack.last_mut() {
                top.1 += 1;
            }
            let Some(to) = arrows.get(arrow_at).map(|arrow| arrow.to) else {
                continue;
            };
            match state.get(to) {
                Some(State::New) => {
                    if let Some(slot) = state.get_mut(to) {
                        *slot = State::OnTheWay;
                    }
                    reached.push(to);
                    stack.push((to, 0));
                }
                Some(State::OnTheWay) => {
                    if let Some(slot) = returns.get_mut(arrow_at) {
                        *slot = true;
                    }
                }
                _ => {}
            }
        }
    }
    let mut waiting = vec![0usize; nodes];
    for (at, arrow) in arrows.iter().enumerate() {
        if returns.get(at) == Some(&false)
            && let Some(count) = waiting.get_mut(arrow.to)
        {
            *count += 1;
        }
    }
    let mut layers = vec![0usize; nodes];
    let mut ready: VecDeque<usize> = reached
        .iter()
        .copied()
        .filter(|node| waiting.get(*node) == Some(&0))
        .collect();
    while let Some(node) = ready.pop_front() {
        let layer = layers.get(node).copied().unwrap_or_default();
        for arrow_at in out.get(node).into_iter().flatten() {
            if returns.get(*arrow_at) != Some(&false) {
                continue;
            }
            let Some(to) = arrows.get(*arrow_at).map(|arrow| arrow.to) else {
                continue;
            };
            if let Some(slot) = layers.get_mut(to) {
                *slot = (*slot).max(layer + 1);
            }
            if let Some(count) = waiting.get_mut(to) {
                *count = count.saturating_sub(1);
                if *count == 0 {
                    ready.push_back(to);
                }
            }
        }
    }
    let place: HashMap<usize, usize> = reached
        .iter()
        .enumerate()
        .map(|(position, node)| (*node, position))
        .collect();
    let mut order = reached;
    order.sort_by_key(|node| (layers.get(*node).copied(), place.get(node).copied()));
    Walk {
        returns,
        layers,
        order,
    }
}

/// The nodes reachable from `start` along `edges`, `start` left out.
fn reach(start: usize, edges: &[Vec<usize>]) -> HashSet<usize> {
    let mut found = HashSet::new();
    let mut stack = vec![start];
    while let Some(node) = stack.pop() {
        for next in edges.get(node).into_iter().flatten() {
            if *next != start && found.insert(*next) {
                stack.push(*next);
            }
        }
    }
    found
}

/// The leading whole number of a `steps` answer.
fn leading_number(value: &str) -> Option<usize> {
    let digits: String = value
        .trim()
        .chars()
        .take_while(char::is_ascii_digit)
        .collect();
    digits.parse().ok()
}

/// An open commitment of the folder and every standing `about` answer of it, in order.
struct FolderCommitment {
    commitment: FlowCommitment,
    about: Vec<String>,
}

/// A goal of the folder that changes something, with every standing `changes` answer of it.
struct FolderGoal {
    goal: FlowGoal,
    changes: Vec<String>,
}

/// The folder's reading on one day, shared by every process: the open commitments and the goals
/// that change something are found once for the folder, and each process keeps those about it.
struct FlowReading<'a> {
    folder: &'a FolderRead,
    reading: Reading<'a>,
    commitments: Vec<FolderCommitment>,
    goals: Vec<FolderGoal>,
}

impl<'a> FlowReading<'a> {
    fn kind(&self, at: usize) -> Option<DocumentType> {
        self.folder.documents.get(at)?.judgement.kind
    }

    fn slug(&self, at: usize) -> &'a str {
        self.folder
            .documents
            .get(at)
            .map_or_default(|read| read.slug.as_str())
    }

    fn reference(&self, at: usize) -> DocumentReference {
        self.reading.reference(self.slug(at))
    }

    fn links(&self, at: usize, says: &str) -> Vec<FlowLink> {
        by_answer(&self.reading.standing(at, says))
            .into_iter()
            .map(|(slug, claims)| FlowLink {
                slug: slug.to_string(),
                title: self.folder.title_of(slug).to_string(),
                bases: bases_of(claims),
            })
            .collect()
    }

    fn values(&self, at: usize, says: &str) -> Vec<FlowValue> {
        by_answer(&self.reading.standing(at, says))
            .into_iter()
            .map(|(value, claims)| FlowValue {
                value: value.to_string(),
                bases: bases_of(claims),
            })
            .collect()
    }

    fn differs(&self, slug: &str, says: &str) -> bool {
        self.reading
            .signals
            .accounts_differ
            .iter()
            .any(|row| row.slug == slug && row.says == says)
    }

    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    fn flow(&self, process: usize, steps: &[usize]) -> ProcessFlow {
        let process_slug = self.slug(process);
        // The process's nodes: its steps only. A `then` between the process and a step is set
        // aside by the judge; one that survives still makes the process no step of its own flow.
        let nodes: Vec<usize> = steps
            .iter()
            .copied()
            .filter(|at| self.slug(*at) != process_slug)
            .collect();
        let place: HashMap<&str, usize> = nodes
            .iter()
            .enumerate()
            .map(|(position, at)| (self.slug(*at), position))
            .collect();
        let mut arrows: Vec<Arrow<'_>> = Vec::new();
        let mut arrow_at: HashMap<(&str, &str), usize> = HashMap::new();
        for from in nodes.iter().copied() {
            for claim in self.reading.standing(from, THEN) {
                let from_slug = self.slug(from);
                let to_slug = claim.answer.as_str();
                let (Some(&from_node), Some(&to_node)) = (place.get(from_slug), place.get(to_slug))
                else {
                    continue;
                };
                let at = *arrow_at.entry((from_slug, to_slug)).or_insert_with(|| {
                    arrows.push(Arrow {
                        from: from_node,
                        to: to_node,
                        claims: Vec::new(),
                    });
                    arrows.len() - 1
                });
                if let Some(arrow) = arrows.get_mut(at) {
                    arrow.claims.push(claim);
                }
            }
        }
        let ways: Vec<Way> = arrows.iter().map(Arrow::way).collect();
        let walked = walk(nodes.len(), &ways);
        let rank: HashMap<usize, usize> = walked
            .order
            .iter()
            .enumerate()
            .map(|(position, node)| (*node, position))
            .collect();

        // The written way, returns left out, and what each arrow without a written claim skips.
        let mut written_out: Vec<Vec<usize>> = vec![Vec::new(); nodes.len()];
        let mut written_in: Vec<Vec<usize>> = vec![Vec::new(); nodes.len()];
        for (at, arrow) in arrows.iter().enumerate() {
            if arrow.has(Basis::Written) && walked.returns.get(at) == Some(&false) {
                if let Some(list) = written_out.get_mut(arrow.from) {
                    list.push(arrow.to);
                }
                if let Some(list) = written_in.get_mut(arrow.to) {
                    list.push(arrow.from);
                }
            }
        }
        let skips: Vec<Vec<usize>> = arrows
            .iter()
            .map(|arrow| {
                if arrow.has(Basis::Written) {
                    return Vec::new();
                }
                let after = reach(arrow.from, &written_out);
                let before = reach(arrow.to, &written_in);
                let mut between: Vec<usize> = after
                    .intersection(&before)
                    .copied()
                    .filter(|node| *node != arrow.from && *node != arrow.to)
                    .collect();
                between.sort_by_key(|node| rank.get(node).copied());
                between
            })
            .collect();
        let has_written_arrow = arrows.iter().any(|arrow| arrow.has(Basis::Written));

        // Each node's bases: its part_of naming the process, its arrows, its doers.
        let mut node_bases: Vec<BTreeSet<Basis>> = nodes
            .iter()
            .map(|at| {
                self.reading
                    .standing(*at, PART_OF)
                    .into_iter()
                    .filter(|claim| claim.answer == process_slug)
                    .chain(self.reading.standing(*at, DONE_BY))
                    .map(|claim| claim.basis)
                    .collect()
            })
            .collect();
        for arrow in &arrows {
            for end in [arrow.from, arrow.to] {
                if let Some(bases) = node_bases.get_mut(end) {
                    bases.extend(arrow.claims.iter().map(|claim| claim.basis));
                }
            }
        }
        let skipped_by_seen: HashSet<usize> = arrows
            .iter()
            .zip(&skips)
            .filter(|(arrow, _)| arrow.has(Basis::Seen))
            .flat_map(|(_, skipped)| skipped.iter().copied())
            .collect();
        let only_written: Vec<bool> = node_bases
            .iter()
            .enumerate()
            .map(|(node, bases)| {
                bases.iter().all(|basis| *basis == Basis::Written)
                    && !bases.is_empty()
                    && skipped_by_seen.contains(&node)
            })
            .collect();
        let only_written_at = |node: usize| only_written.get(node) == Some(&true);

        // The process's one standing doer, when it has exactly one: the row of a step that names
        // none of its own. A placement default, never a claim about the step.
        let process_doers = self.links(process, DONE_BY);
        let process_doer = match process_doers.as_slice() {
            [only] => Some(only.slug.clone()),
            _ => None,
        };
        let step_of = |node: usize| -> Option<FlowStep> {
            let at = *nodes.get(node)?;
            let doers = self.links(at, DONE_BY);
            Some(FlowStep {
                slug: self.slug(at).to_string(),
                title: self.folder.title_of(self.slug(at)).to_string(),
                layer: walked.layers.get(node).copied().unwrap_or_default(),
                number: None,
                row: doers
                    .first()
                    .map(|doer| doer.slug.clone())
                    .or_else(|| process_doer.clone()),
                no_doer: doers.is_empty(),
                doers,
                systems: self.links(at, USES),
                takes: self.values(at, TAKES),
                takes_differ: self.differs(self.slug(at), TAKES),
                bases: node_bases
                    .get(node)
                    .map_or_default(|bases| bases.iter().copied().collect()),
                only_written: only_written_at(node),
            })
        };
        // A step no `then` enters or leaves has no stated order: it comes after the ordered
        // steps, one layer past the last, and takes no number.
        let mut touched = vec![false; nodes.len()];
        for arrow in &arrows {
            for end in [arrow.from, arrow.to] {
                if let Some(seen) = touched.get_mut(end) {
                    *seen = true;
                }
            }
        }
        let is_touched = |node: &usize| touched.get(*node) == Some(&true);
        let after_ordered = walked
            .order
            .iter()
            .filter(|node| is_touched(node))
            .filter_map(|node| walked.layers.get(*node))
            .max()
            .map_or(0, |layer| layer + 1);
        let ordered_nodes = walked.order.iter().filter(|node| is_touched(node));
        let unordered_nodes = walked.order.iter().filter(|node| !is_touched(node));
        let mut flow_steps: Vec<FlowStep> = ordered_nodes
            .filter_map(|node| step_of(*node))
            .enumerate()
            .map(|(position, step)| FlowStep {
                number: Some(position + 1),
                ..step
            })
            .collect();
        flow_steps.extend(
            unordered_nodes
                .filter_map(|node| step_of(*node))
                .map(|step| FlowStep {
                    layer: after_ordered,
                    ..step
                }),
        );
        let slug_of_node = |node: usize| nodes.get(node).map(|at| self.slug(*at).to_string());

        let mut arrow_order: Vec<usize> = (0..arrows.len()).collect();
        arrow_order.sort_by_key(|at| {
            arrows
                .get(*at)
                .map(|arrow| (rank.get(&arrow.from).copied(), rank.get(&arrow.to).copied()))
        });
        let flow_arrows: Vec<FlowArrow> = arrow_order
            .into_iter()
            .filter_map(|at| {
                let arrow = arrows.get(at)?;
                let mut conditions: Vec<FlowCondition> = Vec::new();
                for claim in &arrow.claims {
                    let Some(condition) = claim.condition.as_ref() else {
                        continue;
                    };
                    let given = FlowCondition {
                        basis: claim.basis,
                        condition: condition.clone(),
                    };
                    if !conditions.contains(&given) {
                        conditions.push(given);
                    }
                }
                let all_written = arrow
                    .claims
                    .iter()
                    .all(|claim| claim.basis == Basis::Written);
                Some(FlowArrow {
                    from: slug_of_node(arrow.from)?,
                    to: slug_of_node(arrow.to)?,
                    bases: bases_of(arrow.claims.iter().copied()),
                    conditions,
                    only_written: all_written
                        && (only_written_at(arrow.from) || only_written_at(arrow.to)),
                    only_seen_or_said: !arrow.has(Basis::Written) && has_written_arrow,
                    returns: walked.returns.get(at) == Some(&true),
                    skips: skips
                        .get(at)
                        .into_iter()
                        .flatten()
                        .filter_map(|node| slug_of_node(*node))
                        .collect(),
                })
            })
            .collect();

        let mut rows: Vec<Option<DocumentReference>> = Vec::new();
        let mut row_seen: HashSet<String> = HashSet::new();
        for step in &flow_steps {
            let own = step.doers.iter().map(|doer| &doer.slug);
            for slug in own.chain(step.row.as_ref().filter(|_| step.no_doer)) {
                if row_seen.insert(slug.clone()) {
                    rows.push(Some(self.reading.reference(slug)));
                }
            }
        }
        if flow_steps.iter().any(|step| step.row.is_none()) {
            rows.push(None);
        }

        let mut gates = Vec::new();
        for step in &flow_steps {
            let Some(step_at) = self.reading.position(&step.slug) else {
                continue;
            };
            for decision in by_answer(&self.reading.standing(step_at, NEEDS)) {
                let (slug, _) = decision;
                let Some(at) = self.reading.position(slug) else {
                    continue;
                };
                gates.push(FlowGate {
                    step: step.slug.clone(),
                    slug: slug.to_string(),
                    title: self.folder.title_of(slug).to_string(),
                    thresholds: self.values(at, THRESHOLD),
                    thresholds_differ: self.differs(slug, THRESHOLD),
                    decided_by: self.links(at, DECIDED_BY),
                    decided_by_differs: self.differs(slug, DECIDED_BY),
                });
            }
        }

        let touched: HashSet<&str> = std::iter::once(process_slug)
            .chain(flow_steps.iter().map(|step| step.slug.as_str()))
            .chain(
                flow_steps
                    .iter()
                    .flat_map(|step| step.systems.iter().map(|system| system.slug.as_str())),
            )
            .collect();
        let commitments = self
            .commitments
            .iter()
            .filter_map(|open| {
                let about = open
                    .about
                    .iter()
                    .find(|answer| touched.contains(answer.as_str()))?;
                Some(FlowCommitment {
                    about: about.clone(),
                    ..open.commitment.clone()
                })
            })
            .collect();

        let flow_slugs: HashSet<&str> = std::iter::once(process_slug)
            .chain(flow_steps.iter().map(|step| step.slug.as_str()))
            .collect();
        let goals = self
            .goals
            .iter()
            .filter_map(|folder_goal| {
                let changes: Vec<String> = folder_goal
                    .changes
                    .iter()
                    .filter(|answer| flow_slugs.contains(answer.as_str()))
                    .cloned()
                    .collect();
                (!changes.is_empty()).then(|| FlowGoal {
                    changes,
                    ..folder_goal.goal.clone()
                })
            })
            .collect();

        let counted: Vec<&FlowStep> = flow_steps
            .iter()
            .filter(|step| step.slug != process_slug)
            .collect();
        let by_basis: Vec<BasisCount> = [Basis::Written, Basis::Said, Basis::Seen]
            .into_iter()
            .map(|basis| BasisCount {
                basis,
                steps: counted
                    .iter()
                    .filter(|step| step.bases.contains(&basis))
                    .count(),
            })
            .filter(|count| count.steps > 0)
            .collect();
        let count_of = |basis: Basis| {
            by_basis
                .iter()
                .find(|count| count.basis == basis)
                .map_or(counted.len(), |count| count.steps)
        };
        let differing_claims = self
            .values(process, STEPS)
            .into_iter()
            .filter_map(|claimed| {
                let number = leading_number(&claimed.value);
                let bases: Vec<Basis> = claimed
                    .bases
                    .iter()
                    .copied()
                    .filter(|basis| number != Some(count_of(*basis)))
                    .collect();
                (!bases.is_empty()).then_some(FlowValue {
                    value: claimed.value,
                    bases,
                })
            })
            .collect();

        let step_count = counted.len();
        let ordered_count = counted.iter().filter(|step| step.number.is_some()).count();
        ProcessFlow {
            slug: process_slug.to_string(),
            title: self.folder.title_of(process_slug).to_string(),
            steps: flow_steps,
            rows,
            arrows: flow_arrows,
            gates,
            commitments,
            goals,
            count: FlowCount {
                steps: step_count,
                ordered: ordered_count,
                by_basis,
                differing_claims,
            },
        }
    }
}

fn flow_measure(measure: &OrganizationMeasure) -> FlowMeasure {
    let latest = measure.readings.last();
    FlowMeasure {
        name: measure.name.clone(),
        unit: measure.unit.clone(),
        latest: latest.map(|reading| reading.value),
        latest_when: latest.map(|reading| reading.when.clone()),
        target: measure.target.as_ref().map(|target| FlowTarget {
            bound: target.bound,
            value: target.value,
        }),
        verdict: measure.verdict.kind,
    }
}

/// The flow of every process of `folder` on `today` (`YYYY-MM-DD`). The reading of the folder and
/// its measures are linear in its claims (the measures' own cost aside); each process then walks
/// its steps and arrows once, linear in them, and finds what each arrow without a written claim
/// skips with two searches of the written way: arrows times (steps plus arrows) per process.
pub fn organization_flow(folder: &FolderRead, today: &Day) -> OrganizationFlow {
    let mut measures: HashMap<String, Vec<OrganizationMeasure>> =
        organization_measures(folder, today)
            .goals
            .into_iter()
            .map(|goal| (goal.slug, goal.measures))
            .collect();
    let folder_reading = Reading::new(folder, today);
    let commitments = folder_reading
        .open_commitments(today)
        .into_iter()
        .filter_map(|commitment| {
            let at = folder_reading.position(commitment.slug)?;
            Some(FolderCommitment {
                commitment: FlowCommitment {
                    slug: commitment.slug.to_string(),
                    title: folder.title_of(commitment.slug).to_string(),
                    about: String::new(),
                    due: commitment.due.map(str::to_string),
                    state: commitment.state.map(str::to_string),
                    past_due: commitment.past_due,
                },
                about: folder_reading
                    .standing_answers(at, ABOUT)
                    .into_iter()
                    .map(str::to_string)
                    .collect(),
            })
        })
        .collect();
    let goals = folder
        .documents
        .iter()
        .enumerate()
        .filter(|(_, read)| read.judgement.kind == Some(DocumentType::Goal))
        .filter_map(|(at, read)| {
            let changes: Vec<String> = folder_reading
                .standing_answers(at, CHANGES)
                .into_iter()
                .map(str::to_string)
                .collect();
            (!changes.is_empty()).then(|| FolderGoal {
                goal: FlowGoal {
                    slug: read.slug.clone(),
                    title: folder.title_of(&read.slug).to_string(),
                    changes: Vec::new(),
                    measures: measures
                        .remove(&read.slug)
                        .unwrap_or_default()
                        .iter()
                        .map(flow_measure)
                        .collect(),
                },
                changes,
            })
        })
        .collect();
    let reading = FlowReading {
        folder,
        reading: folder_reading,
        commitments,
        goals,
    };
    let works: Vec<usize> = (0..folder.documents.len())
        .filter(|at| reading.kind(*at) == Some(DocumentType::Work))
        .collect();
    let mut steps_of: HashMap<&str, Vec<usize>> = HashMap::new();
    let mut is_step: HashSet<usize> = HashSet::new();
    for at in &works {
        for process in reading.reading.standing_answers(*at, PART_OF) {
            let is_work = reading
                .reading
                .position(process)
                .and_then(|process_at| reading.kind(process_at))
                == Some(DocumentType::Work);
            if is_work && process != reading.slug(*at) {
                steps_of.entry(process).or_default().push(*at);
                is_step.insert(*at);
            }
        }
    }
    let mut processes: Vec<ProcessFlow> = works
        .iter()
        .filter_map(|at| {
            let steps = steps_of.get(reading.slug(*at))?;
            Some(reading.flow(*at, steps))
        })
        .collect();
    processes.sort_by_key(|process| std::cmp::Reverse(process.count_steps()));
    let without_steps = works
        .iter()
        .filter(|at| !steps_of.contains_key(reading.slug(**at)) && !is_step.contains(at))
        .map(|at| reading.reference(*at))
        .collect();
    OrganizationFlow {
        processes,
        without_steps,
    }
}

impl ProcessFlow {
    /// Its steps, the process itself left out.
    fn count_steps(&self) -> usize {
        self.count.steps
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::folder_read::judge_folder;
    use crate::organization_document::OrganizationDocument;
    use crate::shape::day;
    use crate::source_text::SourceText;

    const TODAY: &str = "2026-12-10";

    fn link(says: &str, to: &str) -> String {
        format!(
            "  - says: {says}\n    to: organization/work/{to}\n    basis: written\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"{says} {to}\"\n"
        )
    }

    type OrganizationDocumentText = String;

    /// A folder of work documents given as (name, claims), every source unreadable here.
    fn folder(works: &[(String, Vec<String>)]) -> FolderRead {
        folder_with_roles(works, &[])
    }

    /// The work documents given as (name, claims) and other documents as (slug, text).
    fn folder_with_roles(
        works: &[(String, Vec<String>)],
        more: &[(String, OrganizationDocumentText)],
    ) -> FolderRead {
        let others = more.iter().map(|(slug, text)| {
            (
                slug.clone(),
                OrganizationDocument::read(text.clone()).map_err(|reason| reason.to_string()),
            )
        });
        let read = works
            .iter()
            .map(|(name, claims)| {
                let listed = if claims.is_empty() {
                    "claims: []\n".to_string()
                } else {
                    format!("claims:\n{}", claims.concat())
                };
                let text = format!(
                    "---\ntype: work\ntitle: {name}\nsummary: S.\n{listed}---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
                );
                (
                    format!("organization/work/{name}"),
                    OrganizationDocument::read(text).map_err(|reason| reason.to_string()),
                )
            })
            .chain(others)
            .collect();
        judge_folder(
            read,
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        )
    }

    fn work(name: &str, claims: &[String]) -> (String, Vec<String>) {
        (name.to_string(), claims.to_vec())
    }

    fn process<'a>(flow: &'a OrganizationFlow, name: &str) -> &'a ProcessFlow {
        let slug = format!("organization/work/{name}");
        flow.processes
            .iter()
            .find(|process| process.slug == slug)
            .expect("the process is in the answer")
    }

    #[test]
    fn a_step_in_two_processes_is_a_step_of_each() {
        let flow = organization_flow(
            &folder(&[
                work("first", &[]),
                work("second", &[]),
                work(
                    "shared",
                    &[link("part_of", "first"), link("part_of", "second")],
                ),
                work(
                    "only-first",
                    &[link("part_of", "first"), link("then", "shared")],
                ),
            ]),
            &day(TODAY),
        );
        assert_eq!(process(&flow, "first").count.steps, 2);
        assert_eq!(process(&flow, "second").count.steps, 1);
        assert!(process(&flow, "second").arrows.is_empty());
    }

    #[test]
    fn a_cycle_with_no_first_step_still_draws_every_step_once() {
        let flow = organization_flow(
            &folder(&[
                work("loop", &[]),
                work("a", &[link("part_of", "loop"), link("then", "b")]),
                work("b", &[link("part_of", "loop"), link("then", "c")]),
                work("c", &[link("part_of", "loop"), link("then", "a")]),
            ]),
            &day(TODAY),
        );
        let drawn = process(&flow, "loop");
        assert_eq!(drawn.steps.len(), 3);
        assert_eq!(drawn.count.steps, 3);
        assert_eq!(drawn.arrows.len(), 3);
        // A loop has a way back: exactly one arrow of the ring returns, the rest go forward a layer.
        assert_eq!(drawn.arrows.iter().filter(|arrow| arrow.returns).count(), 1);
    }

    fn then_if(to: &str, condition: &str) -> String {
        format!(
            "  - says: then\n    to: organization/work/{to}\n    if: \"{condition}\"\n    basis: seen\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"then {to}\"\n"
        )
    }

    #[test]
    fn a_loop_back_to_the_first_step_starts_at_the_step_entered_without_a_condition_first() {
        // Every step is entered, and the folder's first slug is `assess`; the way back to
        // `register` carries an `if`, so a case starts at `register` and that way returns.
        let flow = organization_flow(
            &folder(&[
                work("claims", &[]),
                work(
                    "assess",
                    &[
                        link("part_of", "claims"),
                        then_if("register", "documents missing"),
                    ],
                ),
                work(
                    "check",
                    &[link("part_of", "claims"), link("then", "assess")],
                ),
                work(
                    "register",
                    &[link("part_of", "claims"), link("then", "check")],
                ),
            ]),
            &day(TODAY),
        );
        let drawn = process(&flow, "claims");
        let numbered: Vec<(&str, Option<usize>)> = drawn
            .steps
            .iter()
            .map(|step| {
                (
                    step.slug.trim_start_matches("organization/work/"),
                    step.number,
                )
            })
            .collect();
        assert_eq!(
            numbered,
            [
                ("register", Some(1)),
                ("check", Some(2)),
                ("assess", Some(3))
            ]
        );
        let returning: Vec<(&str, &str)> = drawn
            .arrows
            .iter()
            .filter(|arrow| arrow.returns)
            .map(|arrow| {
                (
                    arrow.from.trim_start_matches("organization/work/"),
                    arrow.to.trim_start_matches("organization/work/"),
                )
            })
            .collect();
        assert_eq!(returning, [("assess", "register")]);
    }

    #[test]
    fn a_chain_of_five_hundred_steps_has_five_hundred_layers() {
        let mut works = vec![work("long", &[])];
        for index in 0..500 {
            let mut claims = vec![link("part_of", "long")];
            if index + 1 < 500 {
                claims.push(link("then", &format!("step-{}", index + 1)));
            }
            works.push(work(&format!("step-{index}"), &claims));
        }
        let flow = organization_flow(&folder(&works), &day(TODAY));
        let drawn = process(&flow, "long");
        assert_eq!(drawn.count.steps, 500);
        let mut layers: Vec<usize> = drawn.steps.iter().map(|step| step.layer).collect();
        layers.sort_unstable();
        assert_eq!(layers, (0..500).collect::<Vec<_>>());
        assert!(drawn.arrows.iter().all(|arrow| !arrow.returns));
    }

    fn takes(value: &str, basis: &str) -> String {
        format!(
            "  - says: takes\n    value: \"{value}\"\n    basis: {basis}\n    when: 2025-06-01\n    source: sources/manual.md\n    quote: \"takes {value}\"\n"
        )
    }

    #[test]
    fn takes_differ_only_when_the_accounts_give_different_values() {
        let flow = organization_flow(
            &folder(&[
                work("timed", &[]),
                work(
                    "apart",
                    &[
                        link("part_of", "timed"),
                        takes("2 days", "written"),
                        takes("5 days", "seen"),
                    ],
                ),
                work(
                    "alike",
                    &[
                        link("part_of", "timed"),
                        takes("2 days", "written"),
                        takes("2 days", "seen"),
                    ],
                ),
            ]),
            &day(TODAY),
        );
        let drawn = process(&flow, "timed");
        let step = |name: &str| {
            drawn
                .steps
                .iter()
                .find(|step| step.slug.ends_with(name))
                .unwrap()
        };
        assert_eq!(step("apart").takes.len(), 2);
        assert!(step("apart").takes_differ);
        assert!(!step("alike").takes_differ);
    }

    #[test]
    fn a_process_is_never_a_step_of_its_own_flow_even_when_a_then_to_it_survives() {
        let mut read = folder(&[
            work("claims", &[]),
            work("check", &[link("part_of", "claims"), link("then", "pay")]),
            work("pay", &[link("part_of", "claims")]),
        ]);
        // A then from the process to its step and back, kept as if the judge had let them through.
        let kept = |read: &FolderRead, name: &str| {
            read.documents
                .iter()
                .position(|doc| doc.slug == format!("organization/work/{name}"))
                .unwrap()
        };
        let check = kept(&read, "check");
        let then = read.documents[check]
            .judgement
            .claims
            .iter()
            .find(|claim| claim.says == THEN)
            .unwrap()
            .clone();
        let claims = kept(&read, "claims");
        read.documents[claims].judgement.claims.push(Claim {
            answer: "organization/work/check".into(),
            ..then.clone()
        });
        read.documents[check].judgement.claims.push(Claim {
            answer: "organization/work/claims".into(),
            ..then
        });
        let flow = organization_flow(&read, &day(TODAY));
        let drawn = process(&flow, "claims");
        let slugs: Vec<&str> = drawn.steps.iter().map(|step| step.slug.as_str()).collect();
        assert_eq!(slugs, ["organization/work/check", "organization/work/pay"]);
        assert_eq!(drawn.count.steps, 2);
        assert_eq!(drawn.arrows.len(), 1);
    }

    fn done_by(role: &str) -> String {
        link("done_by", "x").replace("organization/work/x", &format!("organization/roles/{role}"))
    }

    fn role(name: &str) -> (String, OrganizationDocumentText) {
        (
            format!("organization/roles/{name}"),
            format!(
                "---\ntype: role\ntitle: {name}\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
            ),
        )
    }

    #[test]
    fn a_step_naming_no_doer_takes_the_row_of_its_process_s_one_doer_and_stays_without_one() {
        let flow = organization_flow(
            &folder_with_roles(
                &[
                    work("one-doer", &[done_by("clerk")]),
                    work(
                        "listed",
                        &[link("part_of", "one-doer"), link("then", "named")],
                    ),
                    work("named", &[link("part_of", "one-doer"), done_by("checker")]),
                    work("two-doers", &[done_by("clerk"), done_by("checker")]),
                    work("unlisted", &[link("part_of", "two-doers")]),
                ],
                &[role("clerk"), role("checker")],
            ),
            &day(TODAY),
        );
        let one = process(&flow, "one-doer");
        let listed = one
            .steps
            .iter()
            .find(|step| step.slug.ends_with("/listed"))
            .unwrap();
        assert_eq!(listed.row.as_deref(), Some("organization/roles/clerk"));
        assert!(listed.no_doer && listed.doers.is_empty());
        let rows: Vec<Option<&str>> = one
            .rows
            .iter()
            .map(|row| row.as_ref().map(|row| row.slug.as_str()))
            .collect();
        assert_eq!(
            rows,
            [
                Some("organization/roles/clerk"),
                Some("organization/roles/checker")
            ]
        );
        // A process with two doers gives no default: its step stays in the not known row.
        let two = process(&flow, "two-doers");
        assert_eq!(two.steps[0].row, None);
        assert_eq!(two.rows, [None]);
    }

    #[test]
    fn a_step_no_then_touches_comes_after_the_ordered_ones_with_no_number() {
        let flow = organization_flow(
            &folder(&[
                work("orders", &[]),
                work("merge", &[link("part_of", "orders")]),
                work("take", &[link("part_of", "orders"), link("then", "pack")]),
                work("pack", &[link("part_of", "orders"), link("then", "ship")]),
                work("ship", &[link("part_of", "orders")]),
            ]),
            &day(TODAY),
        );
        let drawn = process(&flow, "orders");
        let steps: Vec<(&str, usize, Option<usize>)> = drawn
            .steps
            .iter()
            .map(|step| {
                (
                    step.slug.trim_start_matches("organization/work/"),
                    step.layer,
                    step.number,
                )
            })
            .collect();
        assert_eq!(
            steps,
            [
                ("take", 0, Some(1)),
                ("pack", 1, Some(2)),
                ("ship", 2, Some(3)),
                ("merge", 3, None),
            ]
        );
        assert_eq!((drawn.count.steps, drawn.count.ordered), (4, 3));
    }

    #[test]
    fn an_arrow_to_a_document_that_is_gone_is_not_drawn() {
        let flow = organization_flow(
            &folder(&[
                work("kept", &[]),
                work("a", &[link("part_of", "kept"), link("then", "gone")]),
                work("b", &[link("part_of", "kept")]),
            ]),
            &day(TODAY),
        );
        let drawn = process(&flow, "kept");
        assert_eq!(drawn.count.steps, 2);
        assert!(
            drawn
                .arrows
                .iter()
                .all(|arrow| !arrow.to.ends_with("/gone"))
        );
    }
}
