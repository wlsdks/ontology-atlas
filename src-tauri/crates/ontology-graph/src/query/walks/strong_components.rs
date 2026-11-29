//! The strongly connected components of a graph given as successor lists: two nodes share one
//! when each reaches the other. Every cycle lies inside one component, so a node alone in its
//! component and without an edge to itself is on no cycle. Tarjan's algorithm, run with a stack
//! of its own rather than recursion, so a chain ten thousand long costs ten thousand frames of
//! heap and one pass over the edges.

const UNSEEN: usize = usize::MAX;

/// Tarjan's bookkeeping, one slot per node.
struct Tarjan {
    /// The order in which each node was first reached, or [`UNSEEN`].
    order: Vec<usize>,
    /// The earliest order reachable from each node through the nodes still on the stack.
    low: Vec<usize>,
    on_stack: Vec<bool>,
    component: Vec<usize>,
    stack: Vec<usize>,
    /// Each frame is a node and the position of the next successor it will look at.
    frames: Vec<(usize, usize)>,
    next_order: usize,
    next_component: usize,
}

impl Tarjan {
    fn visit(&mut self, node: usize) {
        if let Some(seen) = self.order.get_mut(node) {
            *seen = self.next_order;
        }
        if let Some(least) = self.low.get_mut(node) {
            *least = self.next_order;
        }
        if let Some(held) = self.on_stack.get_mut(node) {
            *held = true;
        }
        self.next_order += 1;
        self.stack.push(node);
        self.frames.push((node, 0));
    }

    fn lower(&mut self, node: usize, to: usize) {
        if let Some(least) = self.low.get_mut(node) {
            *least = (*least).min(to);
        }
    }

    /// Ends the component `node` is the root of: every node above it on the stack.
    fn close(&mut self, node: usize) {
        while let Some(member) = self.stack.pop() {
            if let Some(held) = self.on_stack.get_mut(member) {
                *held = false;
            }
            if let Some(slot) = self.component.get_mut(member) {
                *slot = self.next_component;
            }
            if member == node {
                break;
            }
        }
        self.next_component += 1;
    }
}

/// The component of each node, numbered from zero, for successor lists indexed by node.
/// `successor(item)` names the node an entry of a list leads to.
pub fn strong_components<T>(successors: &[Vec<T>], successor: impl Fn(&T) -> usize) -> Vec<usize> {
    let count = successors.len();
    let mut walk = Tarjan {
        order: vec![UNSEEN; count],
        low: vec![0; count],
        on_stack: vec![false; count],
        component: vec![UNSEEN; count],
        stack: Vec::new(),
        frames: Vec::new(),
        next_order: 0,
        next_component: 0,
    };
    for root in 0..count {
        if walk.order.get(root) != Some(&UNSEEN) {
            continue;
        }
        walk.visit(root);
        while let Some(&(node, position)) = walk.frames.last() {
            let next = successors
                .get(node)
                .and_then(|list| list.get(position))
                .map(&successor);
            if let Some(to) = next {
                if let Some(frame) = walk.frames.last_mut() {
                    frame.1 += 1;
                }
                match walk.order.get(to).copied() {
                    Some(UNSEEN) => walk.visit(to),
                    Some(reached) if walk.on_stack.get(to) == Some(&true) => {
                        walk.lower(node, reached)
                    }
                    _ => {}
                }
                continue;
            }
            walk.frames.pop();
            let node_low = walk.low.get(node).copied().unwrap_or(0);
            if let Some(&(parent, _)) = walk.frames.last() {
                walk.lower(parent, node_low);
            }
            if walk.order.get(node) == Some(&node_low) {
                walk.close(node);
            }
        }
    }
    walk.component
}

#[cfg(test)]
mod tests {
    use super::strong_components;

    fn of(lists: &[&[usize]]) -> Vec<usize> {
        let owned: Vec<Vec<usize>> = lists.iter().map(|list| list.to_vec()).collect();
        strong_components(&owned, |to| *to)
    }

    #[test]
    fn a_ring_is_one_component_and_a_chain_is_one_per_node() {
        let ring = of(&[&[1], &[2], &[0]]);
        assert!(ring.iter().all(|component| *component == ring[0]));
        let chain = of(&[&[1], &[2], &[]]);
        assert_ne!(chain[0], chain[1]);
        assert_ne!(chain[1], chain[2]);
        assert_ne!(chain[0], chain[2]);
    }

    #[test]
    fn two_rings_joined_one_way_stay_two_components() {
        // 0 <-> 1 leads to 2 <-> 3, which never leads back.
        let components = of(&[&[1], &[0, 2], &[3], &[2]]);
        assert_eq!(components[0], components[1]);
        assert_eq!(components[2], components[3]);
        assert_ne!(components[0], components[2]);
    }

    #[test]
    fn a_chain_a_hundred_thousand_long_needs_no_recursion() {
        let count = 100_000;
        let chain: Vec<Vec<usize>> = (0..count)
            .map(|node| {
                if node + 1 < count {
                    vec![node + 1]
                } else {
                    Vec::new()
                }
            })
            .collect();
        let components = strong_components(&chain, |to| *to);
        let mut distinct = components.clone();
        distinct.sort_unstable();
        distinct.dedup();
        assert_eq!(distinct.len(), count);
    }
}
