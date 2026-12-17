//! The hex board and its route lattice against the answers the TypeScript gave before it was
//! deleted (`view_goldens/mod.rs`). Everything a board holds is whole numbers and sums of them, so
//! it is equal to the bit. This test runs on macOS, Windows and Linux, so equality here is also
//! equality between them.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a missing golden or a bad index should fail the test loudly"
)]

mod view_goldens;

use map_layout::hex::{lay_out_board, HexBoard, Lattice, LatticeNodeKind, TileKind};
use view_goldens::{
    read_case, Case, ExpectedCanal, ExpectedLattice, ExpectedRegion, ExpectedTile, Record, CASES,
};

fn never() -> bool {
    false
}

fn digest(words: impl IntoIterator<Item = u64>) -> String {
    let hash = words
        .into_iter()
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, word| {
            (h ^ word).wrapping_mul(0x100_0000_01b3)
        });
    format!("{hash:016x}")
}

/// The lattice as the goldens digest it: nodes, then each node's edges in the order they were
/// linked, then each terminal's tiles and each tile's terminals.
fn lattice_digest(lattice: &Lattice) -> String {
    let tile = |tile: Option<u32>| u64::from(tile.unwrap_or(u32::MAX));
    let mut words: Vec<u64> = Vec::new();
    for node in &lattice.nodes {
        let kind = match node.kind {
            LatticeNodeKind::Corner => 0,
            LatticeNodeKind::Centre => 1,
            LatticeNodeKind::Terminal => 2,
        };
        words.extend([node.at.x.to_bits(), node.at.y.to_bits(), kind]);
    }
    let mut beside: Vec<Vec<[u64; 3]>> = vec![Vec::new(); lattice.nodes.len()];
    for (id, edge) in (0_u64..).zip(&lattice.edges) {
        beside[edge.a as usize].push([u64::from(edge.b), edge.cost.to_bits(), id]);
        beside[edge.b as usize].push([u64::from(edge.a), edge.cost.to_bits(), id]);
    }
    for list in beside {
        words.push(list.len() as u64);
        words.extend(list.into_iter().flatten());
    }
    for node in lattice
        .nodes
        .iter()
        .filter(|node| node.kind == LatticeNodeKind::Terminal)
    {
        words.extend(node.tiles.map(tile));
    }
    for list in &lattice.terminals {
        words.push(list.len() as u64);
        words.extend(list.iter().map(|&node| u64::from(node)));
    }
    digest(words)
}

fn check_board(case: &Case, at: usize) {
    let wanted = &case.boards[at];
    let name = format!("{} board {at}", case.name);
    let graph = case.graph();
    let source = |concept: usize| graph.concepts()[concept].source;
    let kept = wanted.prior.as_ref().map(Record::as_kept);
    let board: HexBoard<'_> = lay_out_board(&graph, kept.as_ref(), wanted.aspect, &never).unwrap();
    let wanted = &wanted.expected;

    let tiles: Vec<ExpectedTile> = board
        .tiles
        .iter()
        .map(|tile| ExpectedTile {
            node: source(tile.concept),
            kind: match tile.kind {
                TileKind::Project => "project",
                TileKind::Domain => "domain",
                TileKind::Capability => "capability",
            }
            .to_string(),
            q: tile.cell.q,
            r: tile.cell.r,
            x: tile.centre.x,
            y: tile.centre.y,
            ring: tile.ring(),
            bucket: tile.bucket(),
            domain: tile.domain,
            elements: tile.elements.iter().map(|&e| source(e)).collect(),
        })
        .collect();
    assert_eq!(tiles, wanted.tiles, "{name}: tiles");
    let regions: Vec<ExpectedRegion> = board
        .regions
        .iter()
        .map(|region| ExpectedRegion {
            domain: region.domain,
            capabilities: region.capabilities.clone().collect(),
            element_count: region.element_count,
        })
        .collect();
    assert_eq!(regions, wanted.regions, "{name}: regions");
    assert_eq!(
        board.dependencies, wanted.dependencies,
        "{name}: dependencies"
    );
    let canals: Vec<ExpectedCanal> = board
        .canals
        .iter()
        .map(|canal| ExpectedCanal {
            from: canal.from,
            to: canal.to,
            count: canal.count,
            two_way: canal.two_way,
        })
        .collect();
    assert_eq!(canals, wanted.canals, "{name}: canals");
    let b = board.bounds;
    assert_eq!(
        [b.min_x, b.max_x, b.min_y, b.max_y],
        wanted.bounds,
        "{name}: bounds"
    );
    assert_eq!(
        (board.record.reg, board.reflowed),
        (wanted.reg, wanted.reflowed),
        "{name}: spacing"
    );
    assert_eq!(Record::of(&board.record), wanted.record, "{name}: record");

    let lattice = Lattice::of(&board.tiles);
    match &wanted.lattice {
        None => assert_eq!(lattice, Lattice::default(), "{name}: lattice"),
        Some(wanted) => {
            let found = ExpectedLattice {
                nodes: lattice.nodes.len(),
                edges: lattice.edges.len(),
                digest: lattice_digest(&lattice),
            };
            assert_eq!(&found, wanted, "{name}: lattice");
        }
    }
}

#[test]
fn every_board_is_the_one_the_typescript_gave() {
    for name in CASES {
        let case = read_case(name);
        assert!(!case.boards.is_empty());
        for at in 0..case.boards.len() {
            check_board(&case, at);
        }
    }
}
