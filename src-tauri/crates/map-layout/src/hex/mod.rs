//! The hex board: one capability per tile, a domain as a contiguous region round its title tile,
//! the project at the centre, and empty moat cells between regions that carry every route.
//! Elements count toward the capability holding them. The same graph and kept record always give
//! the same board; only a region that outgrew its room re-seeds it, and that is reported.

mod grid;
mod lattice;
mod place;

use std::collections::{HashMap, HashSet};
use std::ops::Range;

pub use grid::Cell;
pub use lattice::{Lattice, LatticeEdge, LatticeNode, LatticeNodeKind};

use crate::concept_graph::{ConceptGraph, ConceptKind, Containment};
use crate::stop::{Stop, Stopped};
use crate::{Bounds, Point};
use grid::{SQRT3, rings_for};
use place::{Board as Placer, Kept};

/// Re-seedings tried before a board is drawn without the capabilities that found no cell.
const REFLOWS: usize = 12;
/// The largest region radius and cell a kept record may name; a real board of 20,000 concepts stays
/// under a tenth of either. A record past them was not written by a board and is not read.
const KEPT_REG_MAX: u32 = 512;
const KEPT_CELL_MAX: u32 = 4096;

/// The cells an earlier board gave, by concept id. The WebView keeps it per folder.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct BoardRecord<'a> {
    /// The region radius the seeds were spaced for; only a reflow changes it.
    pub reg: u32,
    /// Each domain's title cell.
    pub seeds: Vec<(&'a str, Cell)>,
    /// Each capability's cell, kept for a concept that left so its place stays a hole.
    pub cells: Vec<(&'a str, Cell)>,
}

impl BoardRecord<'_> {
    fn is_a_boards(&self) -> bool {
        let near = |cell: Cell| cell.q.unsigned_abs().max(cell.r.unsigned_abs()) <= KEPT_CELL_MAX;
        self.reg <= KEPT_REG_MAX && self.seeds.iter().chain(&self.cells).all(|&(_, c)| near(c))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TileKind {
    Project,
    Domain,
    Capability,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Tile {
    /// The concept's place in [`ConceptGraph::concepts`].
    pub concept: usize,
    pub kind: TileKind,
    pub cell: Cell,
    pub centre: Point,
    /// The tile of the domain it belongs to, its own for a domain; none for the project.
    pub domain: Option<usize>,
    /// The elements of a capability.
    pub elements: Vec<usize>,
}

impl Tile {
    /// 0, 1 to 2, 3 to 4, 5 to 6, 7 and more elements: how full the tile is drawn.
    pub fn bucket(&self) -> u8 {
        match self.elements.len() {
            0 => 0,
            1..=2 => 1,
            3..=4 => 2,
            5..=6 => 3,
            _ => 4,
        }
    }

    /// Rings from the project's cell, which staggers the arrival.
    pub fn ring(&self) -> u32 {
        self.cell.distance(Cell::CENTRE).unsigned_abs()
    }
}

/// A domain's title tile and its capabilities' tiles.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Region {
    pub domain: usize,
    pub capabilities: Range<usize>,
    /// What the domain holds through any number of steps, so the domains inside it are counted
    /// though they have regions of their own.
    pub capability_count: u32,
    pub element_count: u32,
}

/// The dependencies between two regions, opposite directions merged.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Canal {
    pub from: usize,
    pub to: usize,
    pub count: u32,
    pub two_way: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct HexBoard<'a> {
    /// The project, the domains, then each domain's capabilities.
    pub tiles: Vec<Tile>,
    pub regions: Vec<Region>,
    /// Tiles, an element's end rolled up to its capability.
    pub dependencies: Vec<(usize, usize)>,
    pub canals: Vec<Canal>,
    /// Concepts no domain holds: they have no tile, and no tile counts them.
    pub unplaced: Vec<usize>,
    /// Cell outlines included.
    pub bounds: Bounds,
    /// The kept spacing was too small for some region, so every cell was given afresh.
    pub reflowed: bool,
    pub record: BoardRecord<'a>,
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The board of `graph`, or `None` once `stopped` answers yes. `aspect` is the width over the
/// height of the first room; only a first board of at most six domains reads it. O((V + E) log E)
/// beside the placement's own cost (`place.rs`).
pub fn lay_out_board<'a>(
    graph: &ConceptGraph<'a>,
    kept: Option<&BoardRecord<'a>>,
    aspect: f64,
    stopped: Stopped<'_>,
) -> Option<HexBoard<'a>> {
    let stop = Stop::new(stopped);
    let mut containment = Containment::read(graph);
    let mut capabilities: HashMap<usize, Vec<usize>> = HashMap::new();
    for &capability in &containment.capabilities {
        if let Some(domain) = containment.owner_of(capability) {
            capabilities.entry(domain).or_default().push(capability);
        }
    }
    let of_domain: Vec<Vec<usize>> = containment
        .domains
        .iter()
        .map(|domain| capabilities.remove(domain).unwrap_or_default())
        .collect();
    let counts: Vec<usize> = of_domain.iter().map(Vec::len).collect();
    let widest = counts.iter().copied().max().unwrap_or(0);

    let kept = kept.filter(|record| record.is_a_boards());
    let kept_at = kept.map(|record| kept_places(graph, record, &containment.domains, &of_domain));
    let board = Placer {
        counts: &counts,
        aspect,
        stop: &stop,
    };
    let mut reg = i32::try_from(kept.map_or_else(|| rings_for(widest), |record| record.reg))
        .ok()?
        .max(1);
    let mut placed = board.place(reg, kept_at.as_ref())?;
    let mut reflowed = false;
    for _ in 0..REFLOWS {
        if !placed.homeless {
            break;
        }
        reflowed = true;
        reg += 1;
        placed = board.place(reg, None)?;
    }

    let mut tiles: Vec<Tile> = Vec::new();
    let mut add = |concept, kind, cell: Cell, domain, elements| {
        tiles.push(Tile {
            concept,
            kind,
            cell,
            centre: cell.centre(),
            domain,
            elements,
        });
    };
    if let Some(project) = containment.project {
        add(project, TileKind::Project, Cell::CENTRE, None, Vec::new());
    }
    let first_domain = usize::from(containment.project.is_some());
    for (k, (&domain, &seed)) in containment.domains.iter().zip(&placed.seeds).enumerate() {
        add(
            domain,
            TileKind::Domain,
            seed,
            Some(first_domain + k),
            Vec::new(),
        );
    }
    let mut regions = Vec::with_capacity(of_domain.len());
    let mut next = first_domain + containment.domains.len();
    for (k, ((&domain, members), cells)) in containment
        .domains
        .iter()
        .zip(&of_domain)
        .zip(&placed.cells)
        .enumerate()
    {
        let start = next;
        let mut element_count = containment.elements_of(domain).len();
        for (&capability, &cell) in members.iter().zip(cells) {
            let elements = containment
                .own_elements
                .get_mut(capability)
                .map_or_default(std::mem::take);
            element_count += elements.len();
            add(
                capability,
                TileKind::Capability,
                cell,
                Some(first_domain + k),
                elements,
            );
            next += 1;
        }
        regions.push(Region {
            domain: first_domain + k,
            capabilities: start..next,
            capability_count: u32::try_from(next - start).unwrap_or(u32::MAX),
            element_count: u32::try_from(element_count).unwrap_or(u32::MAX),
        });
    }

    count_inner_domains(&containment, &mut regions);
    let unplaced = outside_every_domain(graph, &containment);

    let mut tile_of: Vec<Option<usize>> = vec![None; graph.concepts().len()];
    for (at, tile) in tiles.iter().enumerate() {
        if let Some(slot) = tile_of.get_mut(tile.concept) {
            *slot = Some(at);
        }
    }
    let dependencies = roll_dependencies(graph, &containment, &tile_of);
    let canals = roll_canals(graph, &tiles, &dependencies);
    Some(HexBoard {
        record: next_record(graph, &tiles, &tile_of, kept.filter(|_| !reflowed), reg),
        bounds: bounds_of(&tiles),
        tiles,
        regions,
        dependencies,
        canals,
        unplaced,
        reflowed,
    })
}

/// Every concept but the projects and the domains that no domain holds, itself or through its
/// capability. O(V).
fn outside_every_domain(graph: &ConceptGraph<'_>, containment: &Containment) -> Vec<usize> {
    let domain_around = |concept: usize| {
        let owner = containment.owner_of(concept)?;
        match graph.kind(owner) {
            Some(ConceptKind::Domain) => Some(owner),
            _ => containment.owner_of(owner),
        }
    };
    (0..graph.concepts().len())
        .filter(|&concept| {
            !matches!(
                graph.kind(concept),
                Some(ConceptKind::Project | ConceptKind::Domain)
            )
        })
        .filter(|&concept| domain_around(concept).is_none())
        .collect()
}

/// Adds to each region what the domains inside its domain hold. O(domains, and the ones around
/// each).
fn count_inner_domains(containment: &Containment, regions: &mut [Region]) {
    let own: Vec<(u32, u32)> = regions
        .iter()
        .map(|region| (region.capability_count, region.element_count))
        .collect();
    for (&domain, (capabilities, elements)) in containment.domains.iter().zip(own) {
        let mut around = containment.owner_of(domain);
        // A circle of domains still ends.
        for _ in 0..containment.domains.len() {
            let Some(outer) = around else { break };
            let at = containment.domains.binary_search(&outer);
            if let Some(region) = at.ok().and_then(|at| regions.get_mut(at)) {
                region.capability_count += capabilities;
                region.element_count += elements;
            }
            around = containment.owner_of(outer);
        }
    }
}

/// The record's cells by domain and capability. O(record + V).
fn kept_places(
    graph: &ConceptGraph<'_>,
    record: &BoardRecord<'_>,
    domains: &[usize],
    of_domain: &[Vec<usize>],
) -> Kept {
    let seeds: HashMap<&str, Cell> = record.seeds.iter().copied().collect();
    let cells: HashMap<&str, Cell> = record.cells.iter().copied().collect();
    let cell_in = |known: &HashMap<&str, Cell>, concept: usize| {
        graph
            .concept(concept)
            .and_then(|c| known.get(c.id).copied())
    };
    Kept {
        seeds: domains
            .iter()
            .map(|&domain| cell_in(&seeds, domain))
            .collect(),
        cells: of_domain
            .iter()
            .map(|members| members.iter().map(|&c| cell_in(&cells, c)).collect())
            .collect(),
    }
}

/// Each stated dependency between two capabilities' tiles once, an element's end rolled up to its
/// capability, in the order of the stated ids. O(E log E).
fn roll_dependencies(
    graph: &ConceptGraph<'_>,
    containment: &Containment,
    tile_of: &[Option<usize>],
) -> Vec<(usize, usize)> {
    let is_capability: HashSet<usize> = containment.capabilities.iter().copied().collect();
    let capability_of = |concept: usize| {
        if is_capability.contains(&concept) {
            return Some(concept);
        }
        containment
            .owner_of(concept)
            .filter(|owner| is_capability.contains(owner))
    };
    let mut stated: Vec<(usize, usize)> = graph.depends_on().to_vec();
    stated.sort_unstable();
    stated.dedup();
    stated.sort_by(|&a, &b| graph.by_joined_ids(a, b));
    let tile = |concept: usize| tile_of.get(capability_of(concept)?).copied().flatten();
    let mut seen = HashSet::new();
    stated
        .into_iter()
        .filter_map(|(from, to)| Some((tile(from)?, tile(to)?)))
        .filter(|&pair| pair.0 != pair.1 && seen.insert(pair))
        .collect()
}

/// The regions' flows, the fullest first. A pair's direction is its first dependency's.
fn roll_canals(
    graph: &ConceptGraph<'_>,
    tiles: &[Tile],
    dependencies: &[(usize, usize)],
) -> Vec<Canal> {
    let domain = |tile: usize| tiles.get(tile).and_then(|t| t.domain);
    let mut canals: Vec<Canal> = Vec::new();
    let mut between: HashMap<(usize, usize), usize> = HashMap::new();
    for &(from, to) in dependencies {
        let (Some(from), Some(to)) = (domain(from), domain(to)) else {
            continue;
        };
        if from == to {
            continue;
        }
        let at = *between
            .entry((from.min(to), from.max(to)))
            .or_insert_with(|| {
                canals.push(Canal {
                    from,
                    to,
                    count: 0,
                    two_way: false,
                });
                canals.len() - 1
            });
        if let Some(canal) = canals.get_mut(at) {
            canal.count += 1;
            canal.two_way |= canal.from != from;
        }
    }
    let concept = |tile: usize| tiles.get(tile).map_or(0, |t| t.concept);
    let ends = |canal: &Canal| (concept(canal.from), concept(canal.to));
    canals.sort_by(|a, b| {
        b.count
            .cmp(&a.count)
            .then_with(|| graph.by_joined_ids(ends(a), ends(b)))
    });
    canals
}

fn bounds_of(tiles: &[Tile]) -> Bounds {
    if tiles.is_empty() {
        return Bounds {
            min_x: -1.0,
            min_y: -1.0,
            max_x: 1.0,
            max_y: 1.0,
        };
    }
    let none = Bounds {
        min_x: f64::INFINITY,
        min_y: f64::INFINITY,
        max_x: f64::NEG_INFINITY,
        max_y: f64::NEG_INFINITY,
    };
    tiles.iter().fold(none, |b, tile| Bounds {
        min_x: b.min_x.min(tile.centre.x - 1.0),
        min_y: b.min_y.min(tile.centre.y - SQRT3 / 2.0),
        max_x: b.max_x.max(tile.centre.x + 1.0),
        max_y: b.max_y.max(tile.centre.y + SQRT3 / 2.0),
    })
}

/// The next record: every tile's cell, and from the one honoured the places of concepts no longer
/// on the board, so a hole stays a hole and a domain that returns finds its region. A place a tile
/// took since is dropped.
fn next_record<'a>(
    graph: &ConceptGraph<'a>,
    tiles: &[Tile],
    tile_of: &[Option<usize>],
    honoured: Option<&BoardRecord<'a>>,
    reg: i32,
) -> BoardRecord<'a> {
    let of_kind = |kind: TileKind| {
        tiles
            .iter()
            .filter(move |tile| tile.kind == kind)
            .filter_map(|tile| Some((graph.concept(tile.concept)?.id, tile.cell)))
    };
    let mut record = BoardRecord {
        reg: reg.unsigned_abs(),
        seeds: of_kind(TileKind::Domain).collect(),
        cells: of_kind(TileKind::Capability).collect(),
    };
    if let Some(before) = honoured {
        let on_board: HashSet<&str> = graph
            .concepts()
            .iter()
            .zip(tile_of)
            .filter(|(_, tile)| tile.is_some())
            .map(|(concept, _)| concept.id)
            .collect();
        let seeded: HashSet<&str> = record.seeds.iter().map(|&(id, _)| id).collect();
        let taken: HashSet<Cell> = tiles.iter().map(|tile| tile.cell).collect();
        record
            .seeds
            .extend(before.seeds.iter().filter(|(id, _)| !seeded.contains(id)));
        record.cells.extend(
            before
                .cells
                .iter()
                .filter(|(id, cell)| !on_board.contains(id) && !taken.contains(cell)),
        );
    }
    record
}
