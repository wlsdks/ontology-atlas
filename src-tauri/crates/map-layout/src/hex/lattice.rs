//! The board's route lattice: hexagon corners (the gutter), empty cells' centres (the moat) and
//! occupied cells' edge midpoints (terminals, open only to their own route). No edge crosses an
//! occupied face. An edge costs its length times a weight, so the WebView's search under the
//! pointer only adds numbers up. Built once per board.

use std::collections::HashMap;
use std::f64::consts::PI;

use super::Tile;
use super::grid::{Cell, NEIGHBOURS, SQRT3};
use crate::Point;
use crate::seed::hypot;

/// Empty cells kept round the board, so a route can run along its edge.
const MARGIN: i32 = 2;
/// The largest window of cells a lattice is built over, 40 times the window of 20,000 concepts.
/// A board past it is answered without one and draws no route: its lattice would be a reply of more
/// than 100 MB.
const WINDOW_CELLS_MAX: i64 = 1 << 19;
const NONE: u32 = u32::MAX;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LatticeNodeKind {
    Corner,
    Centre,
    Terminal,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LatticeNode {
    pub at: Point,
    pub kind: LatticeNodeKind,
    /// The tiles a terminal opens, two on a seam they share.
    pub tiles: [Option<u32>; 2],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LatticeEdge {
    pub a: u32,
    pub b: u32,
    pub cost: f64,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Lattice {
    pub nodes: Vec<LatticeNode>,
    pub edges: Vec<LatticeEdge>,
    /// Each tile's terminals.
    pub terminals: Vec<Vec<u32>>,
}

/// Corner and midpoint places on a grid of steps ¼ and √3/4, where every lattice node has a place
/// of its own: the cell's centre is `(6q, 4r + 2q)`.
const CORNERS: [(i32, i32); 6] = [(4, 0), (2, 2), (-2, 2), (-4, 0), (-2, -2), (2, -2)];
const MIDPOINTS: [(i32, i32); 6] = [(3, 1), (0, 2), (-3, 1), (-3, -1), (0, -2), (3, -1)];

struct Builder {
    origin: (i32, i32),
    columns: usize,
    /// The node at each place of the grid over the window.
    ids: Vec<u32>,
    lattice: Lattice,
    /// Each node's newest half edge, and for each half edge the one before it and its far end.
    newest: Vec<u32>,
    half_edges: Vec<(u32, u32)>,
}

impl Builder {
    fn node(
        &mut self,
        place: (i32, i32),
        at: impl FnOnce() -> Point,
        kind: LatticeNodeKind,
    ) -> Option<u32> {
        let row = usize::try_from(place.1 - self.origin.1).ok()?;
        let column = usize::try_from(place.0 - self.origin.0).ok()?;
        let slot = self.ids.get_mut(row * self.columns + column)?;
        if *slot == NONE {
            *slot = u32::try_from(self.lattice.nodes.len()).ok()?;
            self.lattice.nodes.push(LatticeNode {
                at: at(),
                kind,
                tiles: [None; 2],
            });
            self.newest.push(NONE);
        }
        Some(*slot)
    }

    fn linked(&self, a: u32, b: u32) -> bool {
        let mut half = self.newest.get(a as usize).copied().unwrap_or(NONE);
        while let Some(&(far, before)) = self.half_edges.get(half as usize) {
            if far == b {
                return true;
            }
            half = before;
        }
        false
    }

    /// Links two nodes once, whichever cell states it first. O(1): a node has at most 12 edges.
    fn link(&mut self, a: Option<u32>, b: Option<u32>, weight: f64) {
        let (Some(a), Some(b)) = (a, b) else { return };
        if self.linked(a, b) {
            return;
        }
        let nodes = &self.lattice.nodes;
        let (Some(from), Some(to)) = (nodes.get(a as usize), nodes.get(b as usize)) else {
            return;
        };
        let length = hypot(from.at.x - to.at.x, from.at.y - to.at.y);
        self.lattice.edges.push(LatticeEdge {
            a,
            b,
            cost: length * weight,
        });
        for (near, far) in [(a, b), (b, a)] {
            let half = u32::try_from(self.half_edges.len()).unwrap_or(NONE);
            if let Some(newest) = self.newest.get_mut(near as usize) {
                self.half_edges.push((far, *newest));
                *newest = half;
            }
        }
    }

    /// Opens terminal `node` to `tile`.
    fn open(&mut self, node: Option<u32>, tile: u32) {
        let Some(node) = node else { return };
        if let Some(terminal) = self.lattice.nodes.get_mut(node as usize)
            && !terminal.tiles.contains(&Some(tile))
            && let Some(free) = terminal.tiles.iter_mut().find(|t| t.is_none())
        {
            *free = Some(tile);
        }
        if let Some(list) = self.lattice.terminals.get_mut(tile as usize)
            && !list.contains(&node)
        {
            list.push(node);
        }
    }
}

const fn place_of(cell: Cell, offset: (i32, i32)) -> (i32, i32) {
    (6 * cell.q + offset.0, 4 * cell.r + 2 * cell.q + offset.1)
}

impl Lattice {
    #[expect(
        clippy::too_many_lines,
        reason = "kept whole until the function-size follow-up splits it"
    )]
    /// O(cells of the board's window). Empty for an empty board and for one past
    /// [`WINDOW_CELLS_MAX`].
    pub fn of(tiles: &[Tile]) -> Self {
        let over = |value: fn(&Tile) -> i32| {
            let least = tiles.iter().map(value).min()?;
            Some((least - MARGIN, tiles.iter().map(value).max()? + MARGIN))
        };
        let (Some((q0, q1)), Some((r0, r1))) = (over(|t| t.cell.q), over(|t| t.cell.r)) else {
            return Self::default();
        };
        let terminals = vec![Vec::new(); tiles.len()];
        if i64::from(q1 - q0 + 1) * i64::from(r1 - r0 + 1) > WINDOW_CELLS_MAX {
            return Self {
                terminals,
                ..Self::default()
            };
        }
        let origin = (6 * q0 - 4, 4 * r0 + 2 * q0 - 2);
        let columns = (6 * (q1 - q0) + 9).unsigned_abs() as usize;
        let rows = (4 * (r1 - r0) + 2 * (q1 - q0) + 5).unsigned_abs() as usize;
        let mut build = Builder {
            origin,
            columns,
            ids: vec![NONE; columns * rows],
            lattice: Self {
                terminals,
                ..Self::default()
            },
            newest: Vec::new(),
            half_edges: Vec::new(),
        };
        let tile_at: HashMap<Cell, u32> = tiles.iter().map(|t| t.cell).zip(0..).collect();
        let in_window = |c: Cell| c.q >= q0 && c.q <= q1 && c.r >= r0 && c.r <= r1;
        let corners: [Point; 6] = std::array::from_fn(|i| on_circle(1.0, i as f64 * PI / 3.0));
        let midpoints: [Point; 6] =
            std::array::from_fn(|i| on_circle(SQRT3 / 2.0, ((i as f64 + 0.5) * PI) / 3.0));

        for q in q0..=q1 {
            for r in r0..=r1 {
                let cell = Cell::new(q, r);
                let centre = cell.centre();
                let from_centre = |by: Point| Point {
                    x: centre.x + by.x,
                    y: centre.y + by.y,
                };
                let here = tile_at.get(&cell).copied();
                let mut corner = [None; 6];
                for ((slot, place), by) in corner.iter_mut().zip(CORNERS).zip(corners) {
                    *slot = build.node(
                        place_of(cell, place),
                        || from_centre(by),
                        LatticeNodeKind::Corner,
                    );
                }
                let next_corner = corner.iter().copied().cycle().skip(1);
                let sides = corner.iter().copied().zip(next_corner).zip(NEIGHBOURS);
                for (((start, end), step), (place, by)) in
                    sides.zip(MIDPOINTS.into_iter().zip(midpoints))
                {
                    let beyond = cell.plus(step);
                    let there = tile_at.contains_key(&beyond);
                    build.link(
                        start,
                        end,
                        match (here.is_some(), there) {
                            (false, false) => 1.0,
                            (true, true) => 1.35,
                            _ => 1.05,
                        },
                    );
                    let Some(tile) = here else { continue };
                    let terminal = build.node(
                        place_of(cell, place),
                        || from_centre(by),
                        LatticeNodeKind::Terminal,
                    );
                    build.open(terminal, tile);
                    let seam = if there { 5.0 } else { 1.9 };
                    build.link(terminal, start, seam);
                    build.link(terminal, end, seam);
                    if !there && in_window(beyond) {
                        let moat = build.node(
                            place_of(beyond, (0, 0)),
                            || beyond.centre(),
                            LatticeNodeKind::Centre,
                        );
                        build.link(terminal, moat, 0.75);
                    }
                }
                if here.is_some() {
                    continue;
                }
                let moat = build.node(place_of(cell, (0, 0)), || centre, LatticeNodeKind::Centre);
                for end in corner {
                    build.link(moat, end, 1.0);
                }
                for step in NEIGHBOURS {
                    let beyond = cell.plus(step);
                    if !tile_at.contains_key(&beyond) && in_window(beyond) {
                        let next = build.node(
                            place_of(beyond, (0, 0)),
                            || beyond.centre(),
                            LatticeNodeKind::Centre,
                        );
                        build.link(moat, next, 0.85);
                    }
                }
            }
        }
        build.lattice
    }
}

fn on_circle(radius: f64, angle: f64) -> Point {
    Point {
        x: radius * libm::cos(angle),
        y: radius * libm::sin(angle),
    }
}
