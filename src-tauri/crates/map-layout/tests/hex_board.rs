//! What a person relies on when their folder changes under a hex board: nothing that stands moves,
//! holes stay, and only a region that outgrew its room re-seeds the board, which is reported.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad index should fail the test loudly"
)]

mod view_goldens;

use std::collections::{HashMap, HashSet};

use map_layout::concept_graph::{ConceptGraph, ConceptKind, Relation};
use map_layout::hex::{BoardRecord, Cell, HexBoard, Lattice, TileKind, lay_out_board};
use view_goldens::read_case;

const BESIDE: [(i32, i32); 6] = [(1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)];

#[derive(Clone, Default)]
struct Vault {
    concepts: Vec<(String, ConceptKind)>,
    relations: Vec<(String, String, Relation)>,
}

impl Vault {
    /// `counts[d]` capabilities in domain `d`, under one project.
    fn of(counts: &[usize]) -> Self {
        let mut vault = Self::default();
        vault
            .concepts
            .push(("project:p".into(), ConceptKind::Project));
        for (d, &count) in counts.iter().enumerate() {
            let domain = format!("domain:{d:02}");
            vault.concepts.push((domain.clone(), ConceptKind::Domain));
            vault
                .relations
                .push(("project:p".into(), domain.clone(), Relation::Contains));
            for c in 0..count {
                vault.add_capability(&format!("capability:{d:02}-{c:03}"), &domain);
            }
        }
        vault
    }

    fn add_capability(&mut self, id: &str, domain: &str) {
        self.concepts.push((id.into(), ConceptKind::Capability));
        self.relations
            .push((domain.into(), id.into(), Relation::Contains));
    }

    fn depend(&mut self, from: &str, to: &str) {
        self.relations
            .push((from.into(), to.into(), Relation::DependsOn));
    }

    fn without(&self, gone: &str) -> Self {
        let mut vault = self.clone();
        vault.concepts.retain(|(id, _)| id != gone);
        vault
    }

    fn graph(&self) -> ConceptGraph<'_> {
        ConceptGraph::new(
            self.concepts.iter().map(|(id, kind)| (id.as_str(), *kind)),
            self.relations
                .iter()
                .map(|(a, b, r)| (a.as_str(), b.as_str(), *r)),
        )
    }
}

fn never() -> bool {
    false
}

fn board<'a>(graph: &ConceptGraph<'a>, kept: Option<&BoardRecord<'a>>) -> HexBoard<'a> {
    lay_out_board(graph, kept, 1.35, &never).unwrap()
}

fn cells<'a>(graph: &ConceptGraph<'a>, board: &HexBoard<'_>) -> HashMap<&'a str, Cell> {
    let tiles = board.tiles.iter();
    tiles
        .map(|tile| (graph.concepts()[tile.concept].id, tile.cell))
        .collect()
}

fn owned(record: &BoardRecord<'_>) -> Vec<(String, Cell)> {
    let all = record.seeds.iter().chain(&record.cells);
    all.map(|(id, cell)| ((*id).to_string(), *cell)).collect()
}

#[test]
fn every_concept_has_its_own_cell_and_regions_stand_apart() {
    for name in ["repo-vault", "synth-2000", "spiral", "many-domains"] {
        let case = read_case(name);
        let graph = case.graph();
        let board = board(&graph, None);
        let region_of: HashMap<Cell, usize> = board
            .tiles
            .iter()
            .filter_map(|tile| Some((tile.cell, tile.domain?)))
            .collect();
        let placed: HashSet<Cell> = board.tiles.iter().map(|tile| tile.cell).collect();
        assert_eq!(
            placed.len(),
            board.tiles.len(),
            "{name}: two tiles on one cell"
        );
        for tile in board.tiles.iter().filter(|tile| tile.domain.is_some()) {
            let beside: Vec<Option<&usize>> = BESIDE
                .iter()
                .map(|(q, r)| region_of.get(&Cell::new(tile.cell.q + q, tile.cell.r + r)))
                .collect();
            let own = tile.domain.as_ref();
            assert!(
                beside.iter().all(|at| at.is_none() || *at == own),
                "{name}: regions touch"
            );
            if tile.kind == TileKind::Capability {
                assert!(
                    beside.contains(&own),
                    "{name}: a capability stands off its region"
                );
            }
        }
    }
}

#[test]
fn the_board_does_not_depend_on_the_order_concepts_are_listed_in() {
    let vault = Vault::of(&[4, 2, 9, 1, 3]);
    let mut shuffled = vault.clone();
    shuffled.concepts.reverse();
    shuffled.relations.reverse();
    let (a, b) = (vault.graph(), shuffled.graph());
    assert_eq!(cells(&a, &board(&a, None)), cells(&b, &board(&b, None)));
}

/// The map says how many it leaves out, so one no domain holds is never just missing.
#[test]
fn a_concept_no_domain_holds_is_named_instead_of_only_missing() {
    let mut vault = Vault::of(&[1]);
    for (id, kind) in [
        ("capability:loose", ConceptKind::Capability),
        ("element:held", ConceptKind::Element),
        ("element:in-loose", ConceptKind::Element),
        ("element:loose", ConceptKind::Element),
    ] {
        vault.concepts.push((id.into(), kind));
    }
    for (holder, held) in [
        ("project:p", "capability:loose"),
        ("capability:00-000", "element:held"),
        ("capability:loose", "element:in-loose"),
    ] {
        vault
            .relations
            .push((holder.into(), held.into(), Relation::Contains));
    }
    let graph = vault.graph();
    let board = board(&graph, None);
    let unplaced: Vec<&str> = board
        .unplaced
        .iter()
        .map(|&concept| graph.concepts()[concept].id)
        .collect();
    assert_eq!(
        unplaced,
        ["capability:loose", "element:in-loose", "element:loose"]
    );
    assert_eq!(board.tiles.len(), 3);
}

#[test]
fn of_several_projects_none_takes_the_centre_or_counts_as_left_out() {
    let mut vault = Vault::of(&[2, 3]);
    let has_project =
        |board: &HexBoard<'_>| board.tiles.iter().any(|t| t.kind == TileKind::Project);
    let (tiles_alone, project_alone) = {
        let graph = vault.graph();
        let alone = board(&graph, None);
        (alone.tiles.len(), has_project(&alone))
    };
    assert!(project_alone);

    vault
        .concepts
        .push(("project:q".into(), ConceptKind::Project));
    let graph = vault.graph();
    let several = board(&graph, None);
    assert!(!has_project(&several));
    assert_eq!(several.tiles.len(), tiles_alone - 1);
    assert!(several.unplaced.is_empty());
}

#[test]
fn a_new_capability_or_domain_moves_no_other_tile() {
    let vault = Vault::of(&[6, 3, 5]);
    let graph = vault.graph();
    let first = board(&graph, None);
    let mut more = vault.clone();
    // Ids that sort first: laid out afresh, each would shift a whole region.
    more.add_capability("capability:!", "domain:01");
    more.concepts.push(("domain:!".into(), ConceptKind::Domain));
    more.add_capability("capability:!!", "domain:!");
    let graph_after = more.graph();
    let kept = first.record.clone();
    let second = board(&graph_after, Some(&kept));
    let after = cells(&graph_after, &second);
    for (id, cell) in cells(&graph, &first) {
        assert_eq!(after[id], cell, "{id} moved");
    }
    assert!(!second.reflowed);
    assert_eq!(second.tiles.len(), first.tiles.len() + 3);
}

#[test]
fn a_hole_stays_a_hole_until_a_new_capability_of_its_region_fills_it() {
    let vault = Vault::of(&[6, 3]);
    let graph = vault.graph();
    let first = board(&graph, None);
    let hole = cells(&graph, &first)["capability:00-000"];

    let fewer = vault.without("capability:00-000");
    let graph_fewer = fewer.graph();
    let second = board(&graph_fewer, Some(&first.record));
    assert!(second.tiles.iter().all(|tile| tile.cell != hole));
    assert!(owned(&second.record).contains(&("capability:00-000".into(), hole)));

    let mut later = fewer.clone();
    later.add_capability("capability:00-zzz", "domain:00");
    let graph_later = later.graph();
    let third = board(&graph_later, Some(&second.record));
    assert_eq!(cells(&graph_later, &third)["capability:00-zzz"], hole);
    let kept = owned(&third.record);
    assert!(
        !kept.contains(&("capability:00-000".into(), hole)),
        "two concepts keep one cell"
    );
}

#[test]
fn a_region_that_outgrows_its_room_reseeds_the_board_once_and_says_so() {
    let small = Vault::of(&[3, 3, 3]);
    let graph = small.graph();
    let first = board(&graph, None);
    let grown = Vault::of(&[3, 60, 3]);
    let graph_grown = grown.graph();
    let second = board(&graph_grown, Some(&first.record));
    assert!(second.reflowed && second.record.reg > first.record.reg);
    assert_eq!(second.tiles.len(), 1 + 3 + 66);
    let again = board(&graph_grown, Some(&second.record));
    assert!(!again.reflowed);
    assert_eq!(again.tiles, second.tiles);
}

#[test]
fn opposite_dependencies_between_two_regions_are_one_canal() {
    let mut vault = Vault::of(&[2, 2, 1]);
    vault.depend("capability:01-000", "capability:00-000");
    vault.depend("capability:00-001", "capability:01-001");
    vault.depend("capability:00-000", "capability:00-001");
    vault.depend("capability:02-000", "capability:00-000");
    let graph = vault.graph();
    let board = board(&graph, None);
    let id = |tile: usize| graph.concepts()[board.tiles[tile].concept].id;
    let canals: Vec<_> = board
        .canals
        .iter()
        .map(|c| (id(c.from), id(c.to), c.count, c.two_way))
        .collect();
    assert_eq!(
        canals,
        [
            ("domain:00", "domain:01", 2, true),
            ("domain:02", "domain:00", 1, false)
        ]
    );
    assert_eq!(board.dependencies.len(), 4);
}

#[test]
fn a_record_no_board_wrote_is_not_read() {
    let vault = Vault::of(&[3, 3]);
    let graph = vault.graph();
    let fresh = board(&graph, None);
    let far = BoardRecord {
        reg: 2,
        seeds: vec![("domain:00", Cell::new(i32::MAX, i32::MIN))],
        cells: Vec::new(),
    };
    let wide = BoardRecord {
        reg: u32::MAX,
        ..BoardRecord::default()
    };
    for record in [far, wide] {
        assert_eq!(board(&graph, Some(&record)), fresh);
    }
}

#[test]
fn a_stopped_board_gives_no_picture() {
    let vault = Vault::of(&[3, 3]);
    assert!(lay_out_board(&vault.graph(), None, 1.35, &|| true).is_none());
}

#[test]
fn no_lattice_edge_crosses_a_tile() {
    let case = read_case("ring");
    let graph = case.graph();
    let board = board(&graph, None);
    let lattice = Lattice::of(&board.tiles);
    assert!(!lattice.edges.is_empty());
    for edge in &lattice.edges {
        let (a, b) = (
            &lattice.nodes[edge.a as usize],
            &lattice.nodes[edge.b as usize],
        );
        let middle = (f64::midpoint(a.at.x, b.at.x), f64::midpoint(a.at.y, b.at.y));
        for tile in &board.tiles {
            let off = (middle.0 - tile.centre.x).hypot(middle.1 - tile.centre.y);
            assert!(off > 0.7, "an edge runs over a tile's face");
        }
    }
}
