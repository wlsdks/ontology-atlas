//! The containment as a preorder tree: trunk, domains, capabilities, elements. Synthetic forks
//! keep every fan-out of branches at most four, a parent's own elements hang from one stem fork so
//! no parent mixes branches and leaves, and one loose fork holds what no domain holds.

use crate::concept_graph::{ConceptGraph, ConceptKind, Containment};

/// A concept parent keeps at most this many domain or capability children before it forks.
const DIRECT_CHILD_LIMIT: usize = 3;
/// Most children one synthetic fork holds, and most children any parent has.
const FORK_FAN_OUT: usize = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NodeKind {
    Project,
    Domain,
    Capability,
    Element,
    Fork,
}

impl From<ConceptKind> for NodeKind {
    fn from(kind: ConceptKind) -> Self {
        match kind {
            ConceptKind::Project => NodeKind::Project,
            ConceptKind::Domain => NodeKind::Domain,
            ConceptKind::Capability => NodeKind::Capability,
            ConceptKind::Element => NodeKind::Element,
        }
    }
}

/// A list of nodes per node: `list[start[i]..start[i + 1]]` is node `i`'s, in index order.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Adjacency {
    pub start: Vec<u32>,
    pub list: Vec<u32>,
}

impl Adjacency {
    /// `pairs` sorted, each once. O(nodes + pairs).
    fn of(nodes: usize, pairs: &[(u32, u32)]) -> Self {
        let mut start = Vec::with_capacity(nodes + 1);
        let mut rest = pairs.iter().peekable();
        let mut at = 0_u32;
        start.push(0);
        for node in (0_u32..).take(nodes) {
            while rest.next_if(|&&(from, _)| from == node).is_some() {
                at += 1;
            }
            start.push(at);
        }
        Adjacency {
            start,
            list: pairs.iter().map(|&(_, to)| to).collect(),
        }
    }
}

/// Preorder: a node's subtree is the index range `i..subtree_end[i]`. Node 0 is the trunk.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TreeModel {
    /// The concept's place in [`ConceptGraph::concepts`]; none for a fork and for the trunk of a
    /// vault with no project.
    pub concepts: Vec<Option<usize>>,
    pub kinds: Vec<NodeKind>,
    /// Node 0's own place stands for its missing parent.
    pub parent: Vec<u32>,
    pub subtree_end: Vec<u32>,
    /// Concepts, capabilities and elements in the subtree, the node included.
    pub counts: Vec<[u32; 3]>,
    /// What each node depends on, and what depends on it.
    pub needs: Adjacency,
    pub used_by: Adjacency,
    /// The fork holding every concept under no domain.
    pub loose_root: Option<u32>,
}

enum Task<'t> {
    Concept(usize),
    Fork(&'t [usize]),
    Stem(&'t [usize]),
    Loose,
}

/// What each kind of parent holds, and the stack of what is still to be placed. A parent pushes its
/// children last first, so they come off in order.
struct Growth<'t> {
    stack: Vec<(Task<'t>, u32)>,
    concepts: Vec<Option<usize>>,
    kinds: Vec<NodeKind>,
    parent: Vec<u32>,
}

impl<'t> Growth<'t> {
    fn emit(&mut self, concept: Option<usize>, kind: NodeKind, parent: u32) -> u32 {
        let index = u32::try_from(self.kinds.len()).unwrap_or(u32::MAX);
        self.concepts.push(concept);
        self.kinds.push(kind);
        self.parent.push(parent);
        index
    }

    fn push_concepts(&mut self, items: &[usize], parent: u32) {
        let tasks = items
            .iter()
            .rev()
            .map(|&item| (Task::Concept(item), parent));
        self.stack.extend(tasks);
    }

    /// `items` as children when at most `direct`, else as at most `parts` even forks.
    fn push_groups(&mut self, items: &'t [usize], parent: u32, direct: usize, parts: usize) {
        if items.len() <= direct {
            self.push_concepts(items, parent);
            return;
        }
        let parts = items.len().div_ceil(FORK_FAN_OUT).max(2).min(parts);
        let edge = |j: usize| j * items.len() / parts;
        for j in (0..parts).rev() {
            if let Some(share) = items.get(edge(j)..edge(j + 1)) {
                self.stack.push((Task::Fork(share), parent));
            }
        }
    }

    /// Branches first, then the stem, which takes one of the parent's four places.
    fn push_children(&mut self, parent: u32, branches: &'t [usize], leaves: &'t [usize]) {
        if !leaves.is_empty() {
            self.stack.push((Task::Stem(leaves), parent));
        }
        let parts = FORK_FAN_OUT - usize::from(!leaves.is_empty());
        self.push_groups(branches, parent, DIRECT_CHILD_LIMIT, parts);
    }
}

impl TreeModel {
    /// O((V + E) log E). An empty graph gives no node at all.
    pub fn of(graph: &ConceptGraph<'_>) -> Self {
        if graph.concepts().is_empty() {
            return TreeModel::empty();
        }
        let tree = Containment::read(graph);
        let mut branches: Vec<Vec<usize>> = vec![Vec::new(); graph.concepts().len()];
        let mut loose_branches: Vec<usize> = graph
            .concepts()
            .iter()
            .enumerate()
            .filter(|&(at, c)| c.kind == ConceptKind::Project && Some(at) != tree.project)
            .map(|(at, _)| at)
            .collect();
        for &capability in &tree.capabilities {
            match tree
                .owner_of(capability)
                .and_then(|domain| branches.get_mut(domain))
            {
                Some(of_domain) => of_domain.push(capability),
                None => loose_branches.push(capability),
            }
        }
        loose_branches.sort_unstable();
        let loose_leaves: Vec<usize> = tree
            .elements
            .iter()
            .copied()
            .filter(|&element| tree.owner_of(element).is_none())
            .collect();

        let mut grow = Growth {
            stack: Vec::new(),
            concepts: Vec::new(),
            kinds: Vec::new(),
            parent: Vec::new(),
        };
        let mut loose_root = None;
        let trunk = grow.emit(tree.project, NodeKind::Project, 0);
        if !(loose_branches.is_empty() && loose_leaves.is_empty()) {
            grow.stack.push((Task::Loose, trunk));
        }
        grow.push_groups(&tree.domains, trunk, DIRECT_CHILD_LIMIT, FORK_FAN_OUT - 1);
        while let Some((task, parent)) = grow.stack.pop() {
            match task {
                Task::Fork(items) => {
                    let fork = grow.emit(None, NodeKind::Fork, parent);
                    grow.push_groups(items, fork, FORK_FAN_OUT, FORK_FAN_OUT);
                }
                Task::Stem(leaves) => {
                    let stem = grow.emit(None, NodeKind::Fork, parent);
                    grow.push_concepts(leaves, stem);
                }
                Task::Loose => {
                    let fork = grow.emit(None, NodeKind::Fork, parent);
                    loose_root = Some(fork);
                    grow.push_children(fork, &loose_branches, &loose_leaves);
                }
                Task::Concept(concept) => {
                    let Some(kind) = graph.concept(concept).map(|c| c.kind) else {
                        continue;
                    };
                    let index = grow.emit(Some(concept), kind.into(), parent);
                    let leaves = tree.elements_of(concept);
                    match kind {
                        ConceptKind::Domain => {
                            let held = branches.get(concept).map_or(&[][..], Vec::as_slice);
                            grow.push_children(index, held, leaves);
                        }
                        ConceptKind::Capability => grow.push_concepts(leaves, index),
                        ConceptKind::Element | ConceptKind::Project => {}
                    }
                }
            }
        }
        let Growth {
            concepts,
            kinds,
            parent,
            ..
        } = grow;
        let (subtree_end, counts) = roll_up(&kinds, &concepts, &parent);
        let (needs, used_by) = relations(graph, &concepts);
        TreeModel {
            concepts,
            kinds,
            parent,
            subtree_end,
            counts,
            needs,
            used_by,
            loose_root,
        }
    }

    fn empty() -> Self {
        let none = Adjacency {
            start: vec![0],
            list: Vec::new(),
        };
        TreeModel {
            concepts: Vec::new(),
            kinds: Vec::new(),
            parent: Vec::new(),
            subtree_end: Vec::new(),
            counts: Vec::new(),
            needs: none.clone(),
            used_by: none,
            loose_root: None,
        }
    }

    pub fn len(&self) -> usize {
        self.kinds.len()
    }

    pub fn is_empty(&self) -> bool {
        self.kinds.is_empty()
    }
}

/// Where each subtree ends and what it holds, children before parents. O(nodes).
fn roll_up(
    kinds: &[NodeKind],
    concepts: &[Option<usize>],
    parent: &[u32],
) -> (Vec<u32>, Vec<[u32; 3]>) {
    let mut end: Vec<u32> = (1_u32..).take(kinds.len()).collect();
    let mut counts: Vec<[u32; 3]> = kinds
        .iter()
        .zip(concepts)
        .map(|(&kind, concept)| {
            [
                concept.is_some(),
                kind == NodeKind::Capability,
                kind == NodeKind::Element,
            ]
            .map(u32::from)
        })
        .collect();
    for (node, &parent) in parent.iter().enumerate().skip(1).rev() {
        let parent = parent as usize;
        let own = end.get(node).copied().unwrap_or(0);
        if let Some(end) = end.get_mut(parent) {
            *end = own.max(*end);
        }
        let own = counts.get(node).copied().unwrap_or([0; 3]);
        if let Some(sum) = counts.get_mut(parent) {
            for (sum, own) in sum.iter_mut().zip(own) {
                *sum += own;
            }
        }
    }
    (end, counts)
}

/// Every stated dependency between two nodes once, none on itself. O(V + E log E).
fn relations(graph: &ConceptGraph<'_>, concepts: &[Option<usize>]) -> (Adjacency, Adjacency) {
    let mut node_of = vec![None; graph.concepts().len()];
    for (node, concept) in (0_u32..).zip(concepts) {
        if let Some(slot) = concept.and_then(|c| node_of.get_mut(c)) {
            *slot = Some(node);
        }
    }
    let node = |concept: usize| node_of.get(concept).copied().flatten();
    let mut pairs: Vec<(u32, u32)> = graph
        .depends_on()
        .iter()
        .filter_map(|&(from, to)| Some((node(from)?, node(to)?)))
        .filter(|(from, to)| from != to)
        .collect();
    pairs.sort_unstable();
    pairs.dedup();
    let needs = Adjacency::of(concepts.len(), &pairs);
    for pair in &mut pairs {
        *pair = (pair.1, pair.0);
    }
    pairs.sort_unstable();
    (needs, Adjacency::of(concepts.len(), &pairs))
}
