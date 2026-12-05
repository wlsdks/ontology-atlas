//! Where each block of a judged automation sits, as order and not as pixels: layers left to right
//! by the longest path from the Start, and an order within each layer that keeps a branch's yes
//! above its no. The screen turns layers into positions on its grid.

use serde::Serialize;

use crate::blocks::Step;
use crate::judge::Automation;
use crate::refusal::Exit;
use crate::values::BlockId;

/// The blocks by layer, left to right, each layer top to bottom.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutOrder {
    pub layers: Vec<Vec<BlockId>>,
}

/// The layout order of `automation`. Linear in its lines times the blocks, which the file caps.
///
/// A block's layer is one more than the furthest of the blocks its lines come from. What follows
/// a For each's `after` exit also sits right of every block of its body, so the body runs between
/// them. Within a layer the blocks follow the order of the paths that reach them: a path's yes or
/// body before its no or after, then the lines in file order, then the blocks in file order.
pub fn layout_order(automation: &Automation) -> LayoutOrder {
    let (graph, start) = automation.graph();
    let count = automation.blocks().len();
    let order = graph.forward_order().unwrap_or_default();

    // Each After target waits for every block of its For each's body.
    let mut waits_for: Vec<Vec<usize>> = vec![Vec::new(); count];
    for (for_each, block) in automation.blocks().iter().enumerate() {
        if !matches!(block.step, Step::ForEach { .. }) {
            continue;
        }
        let body = graph.body_of(for_each);
        for edge in graph
            .out(for_each)
            .iter()
            .filter(|edge| edge.exit == Exit::After)
        {
            if let Some(waiting) = waits_for.get_mut(edge.to) {
                waiting.extend(
                    body.iter()
                        .enumerate()
                        .filter(|(_, inside)| **inside)
                        .map(|(at, _)| at),
                );
            }
        }
    }
    let mut layer = vec![0usize; count];
    // The extra waits are not lines, so the forward order may not respect them: settle by passes,
    // at most one per block.
    for _ in 0..=count {
        let mut moved = false;
        for &block in &order {
            let from_lines = graph.reaching(block).iter().map(|edge| edge.from);
            let from_waits = waits_for.get(block).into_iter().flatten().copied();
            let furthest = from_lines
                .chain(from_waits)
                .filter_map(|from| layer.get(from).map(|at| at + 1))
                .max()
                .unwrap_or(0);
            if let Some(held) = layer.get_mut(block) {
                if *held != furthest && block != start {
                    *held = furthest;
                    moved = true;
                }
            }
        }
        if !moved {
            break;
        }
    }

    // Each block's place among the paths: the smallest of its parents' places extended by how
    // the line leaves the parent.
    let mut place: Vec<Option<Vec<usize>>> = vec![None; count];
    if let Some(slot) = place.get_mut(start) {
        *slot = Some(Vec::new());
    }
    for &block in &order {
        let mut best: Option<Vec<usize>> = place.get(block).cloned().flatten();
        for edge in graph.reaching(block) {
            let Some(Some(parent)) = place.get(edge.from) else {
                continue;
            };
            let sibling = graph
                .out(edge.from)
                .iter()
                .position(|held| held.index == edge.index)
                .unwrap_or_default();
            let mut candidate = parent.clone();
            candidate.push(usize::from(edge.exit.rank()));
            candidate.push(sibling);
            if best.as_ref().is_none_or(|held| candidate < *held) {
                best = Some(candidate);
            }
        }
        if let Some(slot) = place.get_mut(block) {
            *slot = best;
        }
    }

    let layers_count = layer.iter().max().map_or(0, |most| most + 1);
    let mut layers: Vec<Vec<usize>> = vec![Vec::new(); layers_count.min(count)];
    for (block, at) in layer.iter().enumerate() {
        if let Some(column) = layers.get_mut(*at) {
            column.push(block);
        }
    }
    let ids = |column: Vec<usize>| -> Vec<BlockId> {
        column
            .into_iter()
            .filter_map(|at| automation.blocks().get(at).map(|block| block.id.clone()))
            .collect()
    };
    LayoutOrder {
        layers: layers
            .into_iter()
            .map(|mut column| {
                column.sort_by(|left, right| {
                    let key = |at: &usize| place.get(*at).cloned().flatten();
                    key(left).cmp(&key(right)).then(left.cmp(right))
                });
                ids(column)
            })
            .collect(),
    }
}
