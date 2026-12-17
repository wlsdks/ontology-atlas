//! What a person sees of the tree: every concept once, no crowded fork, a vault that changes moving
//! as little as it can, and a silhouette that keeps its proportions at every size.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad index should fail the test loudly"
)]

mod view_goldens;

use std::collections::HashMap;

use map_layout::concept_graph::{ConceptGraph, ConceptKind, Relation};
use map_layout::tree::{lay_out_tree, NodeKind, TreeLayout, TreeModel};
use view_goldens::{read_case, CASES};

/// Least gap between two capabilities of one crown; measured 29.2 over 2 to 400 siblings.
const CAPABILITY_GAP_FLOOR: f64 = 25.0;

#[derive(Clone, Default)]
struct Vault {
    concepts: Vec<(String, ConceptKind)>,
    relations: Vec<(String, String, Relation)>,
}

impl Vault {
    /// `shape[d][c]` is the element count of capability `c` in domain `d`.
    fn of(shape: &[&[usize]]) -> Self {
        let mut vault = Vault::default();
        vault
            .concepts
            .push(("project:p".into(), ConceptKind::Project));
        for (d, capabilities) in shape.iter().enumerate() {
            vault.add_domain(&format!("domain:{d:02}"), capabilities);
        }
        vault
    }

    fn add(&mut self, id: &str, kind: ConceptKind, holder: &str) {
        self.concepts.push((id.into(), kind));
        self.relations
            .push((holder.into(), id.into(), Relation::Contains));
    }

    fn add_domain(&mut self, domain: &str, capabilities: &[usize]) {
        self.add(domain, ConceptKind::Domain, "project:p");
        for (c, &elements) in capabilities.iter().enumerate() {
            let capability = format!("capability:{domain}/{c:03}");
            self.add(&capability, ConceptKind::Capability, domain);
            for e in 0..elements {
                self.add(
                    &format!("element:{capability}/{e}"),
                    ConceptKind::Element,
                    &capability,
                );
            }
        }
    }

    fn lay_out(&self) -> Tree {
        let graph = ConceptGraph::new(
            self.concepts.iter().map(|(id, kind)| (id.as_str(), *kind)),
            self.relations
                .iter()
                .map(|(a, b, r)| (a.as_str(), b.as_str(), *r)),
        );
        Tree::of(&graph)
    }
}

struct Tree {
    model: TreeModel,
    layout: TreeLayout,
    ids: Vec<Option<String>>,
    node: HashMap<String, usize>,
}

type P = [f64; 3];

fn distance(a: P, b: P) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2])
}

impl Tree {
    fn of(graph: &ConceptGraph<'_>) -> Self {
        let model = TreeModel::of(graph);
        let layout = lay_out_tree(&model, graph, &|| false).unwrap();
        let ids: Vec<Option<String>> = model
            .concepts
            .iter()
            .map(|c| c.map(|c| graph.concepts()[c].id.to_string()))
            .collect();
        let node = ids
            .iter()
            .enumerate()
            .filter_map(|(i, id)| Some((id.clone()?, i)))
            .collect();
        Tree {
            model,
            layout,
            ids,
            node,
        }
    }

    fn at(&self, node: usize) -> P {
        self.layout.position[node].map(f64::from)
    }

    fn concept(&self, id: &str) -> P {
        self.at(self.node[id])
    }

    fn controls(&self, node: usize) -> [P; 2] {
        let [a, b, c, d, e, f] = self.layout.control[node].map(f64::from);
        [[a, b, c], [d, e, f]]
    }

    fn end(&self, node: usize) -> usize {
        self.model.subtree_end[node] as usize
    }

    fn children(&self, node: usize) -> Vec<usize> {
        let mut out = Vec::new();
        let mut child = node + 1;
        while child < self.end(node) {
            out.push(child);
            child = self.end(child);
        }
        out
    }

    fn least_gap(&self, nodes: &[usize]) -> f64 {
        let mut least = f64::INFINITY;
        for (x, &a) in nodes.iter().enumerate() {
            for &b in &nodes[x + 1..] {
                least = least.min(distance(self.at(a), self.at(b)));
            }
        }
        least
    }

    fn of_kind(&self, kind: NodeKind) -> Vec<usize> {
        (0..self.model.len())
            .filter(|&i| self.model.kinds[i] == kind)
            .collect()
    }
}

#[test]
fn every_concept_is_placed_once_and_no_fork_is_crowded() {
    for name in CASES {
        let case = read_case(name);
        let graph = case.graph();
        let tree = Tree::of(&graph);
        assert_eq!(tree.node.len(), graph.concepts().len(), "{name}");
        for node in 0..tree.model.len() {
            let kids = tree.children(node);
            let leaves = kids
                .iter()
                .filter(|&&kid| tree.model.kinds[kid] == NodeKind::Element)
                .count();
            assert!(
                leaves == 0 || leaves == kids.len(),
                "{name}: node {node} mixes branches and leaves"
            );
            assert!(
                leaves > 0 || kids.len() <= 4,
                "{name}: node {node} has {} branches",
                kids.len()
            );
        }
    }
}

#[test]
fn a_vault_with_no_project_grows_from_a_trunk_without_a_concept() {
    let mut vault = Vault::of(&[&[2]]);
    vault.concepts.remove(0);
    let tree = vault.lay_out();
    assert_eq!(
        (tree.model.concepts[0], tree.model.kinds[0]),
        (None, NodeKind::Project)
    );
    assert_eq!(tree.model.counts[0], [4, 1, 2]);
}

#[test]
fn a_dependency_is_listed_from_the_concept_that_states_it_once() {
    let mut vault = Vault::of(&[&[1, 0]]);
    let (element, owner, target) = (
        "element:capability:domain:00/000/0",
        "capability:domain:00/000",
        "capability:domain:00/001",
    );
    for _ in 0..2 {
        vault
            .relations
            .push((element.into(), target.into(), Relation::DependsOn));
    }
    vault
        .relations
        .push((element.into(), element.into(), Relation::DependsOn));
    let tree = vault.lay_out();
    let listed = |of: &map_layout::tree::Adjacency, id: &str| {
        let node = tree.node[id];
        of.list[of.start[node] as usize..of.start[node + 1] as usize].to_vec()
    };
    assert_eq!(
        listed(&tree.model.needs, element),
        [tree.node[target] as u32]
    );
    assert_eq!(
        listed(&tree.model.used_by, target),
        [tree.node[element] as u32]
    );
    assert!(listed(&tree.model.needs, owner).is_empty());
}

#[test]
fn the_tree_does_not_depend_on_the_order_concepts_are_listed_in() {
    let mut vault = Vault::of(&[&[3, 0, 14], &[1, 2], &[5], &[2, 2, 2, 2, 2]]);
    vault
        .concepts
        .push(("capability:loose".into(), ConceptKind::Capability));
    vault.relations.push((
        "capability:loose".into(),
        "domain:01".into(),
        Relation::DependsOn,
    ));
    let mut shuffled = vault.clone();
    shuffled.concepts.reverse();
    shuffled.relations.reverse();
    let (a, b) = (vault.lay_out(), shuffled.lay_out());
    assert_eq!(a.ids, b.ids);
    assert_eq!((a.model, a.layout), (b.model, b.layout));
}

#[test]
fn a_new_element_moves_only_its_own_capability_and_a_new_capability_only_its_domain() {
    let before = Vault::of(&[&[2, 3, 1, 4], &[3, 3], &[4], &[3, 2]]);
    let mut element = before.clone();
    element.add(
        "element:capability:domain:00/001/added",
        ConceptKind::Element,
        "capability:domain:00/001",
    );
    let mut capability = before.clone();
    capability.add(
        "capability:domain:01/added",
        ConceptKind::Capability,
        "domain:01",
    );
    let was = before.lay_out();
    for (after, moved) in [
        (element, "capability:domain:00/001"),
        (capability, "capability:domain:01/"),
    ] {
        let is = after.lay_out();
        for id in was.node.keys().filter(|id| !id.contains(moved)) {
            assert_eq!(is.concept(id), was.concept(id), "{id}");
        }
    }
}

#[test]
fn a_new_domain_turns_each_crown_about_the_trunk_without_bending_it() {
    let mut before = Vault::of(&[&[2, 3, 1, 4, 2], &[3, 3], &[5]]);
    // The first domain tops the dome on the trunk axis, where a hub has no azimuth to turn by.
    before.add_domain("domain:!top", &[1]);
    let mut after = before.clone();
    after.add_domain("domain:!first", &[2, 2]);
    let (was, is) = (before.lay_out(), after.lay_out());
    let in_hub_frame = |tree: &Tree, node: usize, hub: usize| {
        let (p, hub) = (tree.at(node), tree.at(hub));
        let (sin, cos) = hub[2].atan2(hub[0]).sin_cos();
        let d = [p[0] - hub[0], p[1] - hub[1], p[2] - hub[2]];
        [d[0] * cos + d[2] * sin, d[1], -d[0] * sin + d[2] * cos]
    };
    for domain in ["domain:00", "domain:01", "domain:02"] {
        let (hub, hub_after) = (was.node[domain], is.node[domain]);
        for node in hub..was.end(hub) {
            let Some(id) = &was.ids[node] else { continue };
            let off = distance(
                in_hub_frame(&was, node, hub),
                in_hub_frame(&is, is.node[id], hub_after),
            );
            assert!(off < 0.01, "{id} moved {off} in its hub's frame");
        }
    }
}

#[test]
fn the_loose_fork_arrives_without_moving_a_bough() {
    let before = Vault::of(&[&[1, 2][..]; 13]);
    let mut after = before.clone();
    after
        .concepts
        .push(("capability:orphan".into(), ConceptKind::Capability));
    let (was, is) = (before.lay_out(), after.lay_out());
    assert!(was.model.loose_root.is_none() && is.model.loose_root.is_some());
    for d in 0..13 {
        let domain = format!("domain:{d:02}");
        assert_eq!(
            is.controls(is.node[&domain]),
            was.controls(was.node[&domain])
        );
        assert_eq!(is.concept(&domain), was.concept(&domain));
    }
}

#[test]
fn a_vault_with_no_domain_wears_its_concepts_as_a_crown_over_the_trunk() {
    let mut vault = Vault::of(&[]);
    vault.add("capability:c", ConceptKind::Capability, "project:p");
    vault.add("element:held", ConceptKind::Element, "project:p");
    let tree = vault.lay_out();
    let crown = tree.model.loose_root.unwrap() as usize;
    assert_eq!(
        (tree.model.parent[crown], tree.end(crown)),
        (0, tree.model.len())
    );
    let (crown, trunk) = (tree.at(crown), tree.at(0));
    assert!((crown[0] - trunk[0]).abs() < 1e-4 && (crown[2] - trunk[2]).abs() < 1e-4);
    assert!(crown[1] > trunk[1] && tree.concept("element:held")[1] > crown[1]);
}

#[test]
fn the_capabilities_of_one_crown_stay_apart_from_2_to_400_siblings() {
    for siblings in 2..=400 {
        let tree = Vault::of(&[&vec![0; siblings]]).lay_out();
        let gap = tree.least_gap(&tree.of_kind(NodeKind::Capability));
        assert!(
            gap >= CAPABILITY_GAP_FLOOR,
            "{gap} apart at {siblings} siblings"
        );
    }
}

#[test]
fn a_capability_of_300_elements_packs_them_on_one_stem_that_stands_clear_of_its_hub() {
    let (twigs, head) = (
        Vault::of(&[&[12, 0, 0, 0, 0]]).lay_out(),
        Vault::of(&[&[300, 0, 0, 0, 0]]).lay_out(),
    );
    let capability = "capability:domain:00/000";
    let node = head.node[capability];
    let leaves = head.children(node);
    let stem = head.controls(leaves[0]);
    assert!(leaves.len() == 300 && leaves.iter().all(|&leaf| head.controls(leaf) == stem));
    let (least, pitch) = (
        head.least_gap(&leaves),
        f64::from(head.layout.child_pitch[node]),
    );
    assert!(
        pitch <= least && pitch > 0.9 * least,
        "pitch {pitch} of least {least}"
    );
    let width = leaves
        .iter()
        .map(|&leaf| distance(head.at(leaf), stem[1]))
        .fold(0.0, f64::max);
    let reach = |tree: &Tree| distance(tree.concept(capability), tree.concept("domain:00"));
    assert!(reach(&head) - reach(&twigs) >= 0.95 * width);
}

#[test]
fn a_forked_parent_reports_the_spacing_of_its_concepts() {
    fn concept_gap(tree: &Tree, holder: usize) -> f64 {
        let kids = tree.children(holder);
        if tree.model.kinds[kids[0]] != NodeKind::Fork {
            return tree.least_gap(&kids);
        }
        kids.iter()
            .map(|&kid| concept_gap(tree, kid))
            .fold(f64::INFINITY, f64::min)
    }
    let tree = Vault::of(&[&[0; 3], &[0; 4], &[0; 9]]).lay_out();
    for domain in tree.of_kind(NodeKind::Domain) {
        let off = f64::from(tree.layout.child_pitch[domain]) - concept_gap(&tree, domain);
        assert!(off.abs() < 1e-3, "{off}");
    }
}

#[test]
fn reach_grows_along_every_branch_to_one_at_the_farthest_node() {
    let tree = Vault::of(&[&[3, 0, 20], &[1, 2], &[5]]).lay_out();
    let reach = &tree.layout.reach;
    for node in 1..tree.model.len() {
        assert!(reach[node] > reach[tree.model.parent[node] as usize]);
    }
    assert!(reach[0] > 0.0 && reach.iter().copied().fold(0.0, f32::max) == 1.0);
}

#[test]
fn every_subtree_lies_inside_its_sphere_and_the_tree_inside_the_least_one_on_its_axis() {
    for name in ["repo-vault", "loose-ends", "one-head", "ring"] {
        let case = read_case(name);
        let tree = Tree::of(&case.graph());
        for root in 0..tree.model.len() {
            let [x, y, z, radius] = tree.layout.bound[root].map(f64::from);
            for node in root..tree.end(root) {
                for p in [
                    tree.at(node),
                    tree.controls(node)[0],
                    tree.controls(node)[1],
                ] {
                    assert!(
                        distance(p, [x, y, z]) <= radius,
                        "{name}: {node} leaves the sphere of {root}"
                    );
                }
            }
        }
        let sphere = tree.layout.sphere;
        let farthest = |height: f64| {
            (0..tree.model.len())
                .flat_map(|i| [tree.at(i), tree.controls(i)[0], tree.controls(i)[1]])
                .map(|p| distance(p, [0.0, height, 0.0]))
                .fold(height.abs(), f64::max)
        };
        assert!(farthest(sphere.centre[1]) <= sphere.radius);
        assert!([-5.0, 5.0]
            .iter()
            .all(|shift| farthest(sphere.centre[1] + shift) > sphere.radius - 0.5));
    }
}

#[test]
fn trees_of_1_to_40_domains_keep_their_proportions() {
    for domains in [1_usize, 2, 4, 8, 16, 40] {
        let tree = Vault::of(&vec![&[8; 10][..]; domains]).lay_out();
        let height = (0..tree.model.len())
            .map(|i| tree.at(i)[1])
            .fold(0.0, f64::max);
        let trunk_top = tree.at(0)[1];
        let hubs = tree.of_kind(NodeKind::Domain);
        assert!(
            trunk_top <= 0.25 * height,
            "{domains} domains: the bare trunk is too tall"
        );
        assert!(
            hubs.iter().all(|&hub| tree.at(hub)[1] > trunk_top),
            "{domains} domains: a hub hangs low"
        );
        let layout = &tree.layout;
        assert!(layout.width_end[0] <= layout.width_start[0]);
        for node in 1..tree.model.len() {
            assert!(layout.width_start[node] <= layout.width_end[tree.model.parent[node] as usize]);
            assert!(layout.width_end[node] <= layout.width_start[node]);
        }
        if domains == 4 {
            for node in (0..tree.model.len()).filter(|&node| tree.end(node) > node + 1) {
                let into = tree
                    .children(node)
                    .iter()
                    .map(|&kid| f64::from(layout.width_start[kid]).powi(2))
                    .sum::<f64>();
                assert!(
                    (into / f64::from(layout.width_end[node]).powi(2) - 1.0).abs() < 1e-3,
                    "node {node} loses wood"
                );
            }
        }
        if domains == 40 {
            let (mut held, mut strays) = (0_u32, 0_u32);
            for &hub in &hubs {
                for node in (hub + 1..tree.end(hub)).filter(|&node| tree.ids[node].is_some()) {
                    let own = distance(tree.at(node), tree.at(hub));
                    held += 1;
                    strays += u32::from(
                        hubs.iter()
                            .any(|&other| distance(tree.at(node), tree.at(other)) < own),
                    );
                }
            }
            assert!(
                strays * 20 <= held,
                "{strays} of {held} concepts stand nearer another hub"
            );
        }
    }
}

#[test]
fn a_stopped_tree_gives_no_picture() {
    let vault = Vault::of(&[&[1], &[1]]);
    let graph = ConceptGraph::new(
        vault.concepts.iter().map(|(id, kind)| (id.as_str(), *kind)),
        [],
    );
    assert!(lay_out_tree(&TreeModel::of(&graph), &graph, &|| true).is_none());
}
