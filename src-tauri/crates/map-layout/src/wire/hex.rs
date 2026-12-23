//! The hex board's own part of a request, and its reply. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/hex-layout-wire.ts`.
//!
//! Request, after the graph: `f64` width over height of the first room; a flag, and with it the
//! record an earlier reply gave: `u32` region radius, then seeds and cells, each a `u32` count and
//! per entry an id and `i32` q, r.
//!
//! Reply, after the shared head: a flag, 1 when the board re-seeded; `f64` min x, min y, max x,
//! max y; `u32` tile count, each a `u32` concept, `u8` kind (0 project, 1 domain, 2 capability),
//! `i32` q, r, `f64` x, y, `u32` tile of its domain or [`NONE`], `u32` ring, `u8` bucket, `u32`
//! count and element concepts; `u32` region count, each `u32` domain tile, first capability tile,
//! capability tile count, and the capabilities and elements the domain holds through any number of
//! steps; `u32` dependency count, each two tiles; `u32` canal count, each two domain tiles, `u32` count and a two-way flag; `u32`
//! count and concepts no domain holds; the next record, in the request's shape
//! and over its ids; then the lattice: `u32` nodes and `u32` edges; columns `f64` x, `f64` y,
//! `u32` first and `u32` second tile a node opens or [`NONE`], `u32` one end and `u32` other end of
//! each edge, `f64` cost; `u8` node kinds (0 corner, 1 centre, 2 terminal); and for each tile a
//! `u32` count and its terminals.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::Instant;

use super::bytes::{Reader, Writer};
use super::{NONE, View, WireError, begin_reply, refuse_too_many};
use crate::concept_graph::{ConceptGraph, ConceptKind};
use crate::hex::{BoardRecord, Cell, HexBoard, Lattice, LatticeNodeKind, TileKind, lay_out_board};
use crate::stop::Stopped;

/// How a board is laid out, whatever its graph; the record names ids of the request's table.
#[derive(Clone, Debug)]
pub struct HexSettings<'a> {
    pub aspect: f64,
    pub kept: Option<BoardRecord<'a>>,
}

fn read_places<'a>(
    read: &mut Reader<'_>,
    table: &'a [String],
) -> Result<Vec<(&'a str, Cell)>, WireError> {
    let count = read.count(4 + 2 * 4)?;
    let mut places = Vec::with_capacity(count);
    for _ in 0..count {
        let place = read.index(table.len())?;
        let id = table
            .get(place)
            .ok_or_else(|| read.refuse("an id is outside the string table"))?;
        places.push((id.as_str(), Cell::new(read.i32()?, read.i32()?)));
    }
    Ok(places)
}

/// Reads the board's part to the end of the request. O(bytes).
pub fn read_hex_settings<'a>(
    read: &mut Reader<'_>,
    table: &'a [String],
) -> Result<HexSettings<'a>, WireError> {
    let aspect = read.f64()?;
    if aspect <= 0.0 {
        return Err(read.refuse("a room without a width"));
    }
    let kept = if read.flag()? {
        Some(BoardRecord {
            reg: read.u32()?,
            seeds: read_places(read, table)?,
            cells: read_places(read, table)?,
        })
    } else {
        None
    };
    read.end()?;
    Ok(HexSettings { aspect, kept })
}

/// The board of `graph`, its reply over `table`, in which each concept has the place `graph` states
/// as its source. A board that panics is `Failed`: it has no simpler picture to fall back on, and
/// the view keeps the one it has drawn.
pub fn answer_hex(
    number: u32,
    graph: &ConceptGraph<'_>,
    settings: &HexSettings<'_>,
    table: &[String],
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let concepts = graph.concepts().iter();
    refuse_too_many(concepts.filter(|c| c.kind == ConceptKind::Domain).count())?;
    catch_unwind(AssertUnwindSafe(|| {
        let started = Instant::now();
        let board = lay_out_board(graph, settings.kept.as_ref(), settings.aspect, stopped)
            .ok_or(WireError::Stopped)?;
        if stopped() {
            return Err(WireError::Stopped);
        }
        let lattice = Lattice::of(&board.tiles);
        let mut out = begin_reply(View::Hex, number, started);
        write_board(&mut out, &board, |concept| {
            graph.concept(concept).map_or(NONE, |c| c.source)
        });
        write_record(&mut out, &board.record, table);
        write_lattice(&mut out, &lattice);
        Ok(out.bytes)
    }))
    .unwrap_or(Err(WireError::Failed))
}

fn write_board(out: &mut Writer, board: &HexBoard<'_>, source: impl Fn(usize) -> u32) {
    out.flag(board.reflowed);
    let b = board.bounds;
    for value in [b.min_x, b.min_y, b.max_x, b.max_y] {
        out.f64(value);
    }
    out.count(board.tiles.len());
    for tile in &board.tiles {
        out.u32(source(tile.concept));
        out.u8(match tile.kind {
            TileKind::Project => 0,
            TileKind::Domain => 1,
            TileKind::Capability => 2,
        });
        out.i32(tile.cell.q);
        out.i32(tile.cell.r);
        out.f64(tile.centre.x);
        out.f64(tile.centre.y);
        match tile.domain {
            Some(domain) => out.count(domain),
            None => out.u32(NONE),
        }
        out.u32(tile.ring());
        out.u8(tile.bucket());
        out.count(tile.elements.len());
        for &element in &tile.elements {
            out.u32(source(element));
        }
    }
    out.count(board.regions.len());
    for region in &board.regions {
        out.count(region.domain);
        out.count(region.capabilities.start);
        out.count(region.capabilities.len());
        out.u32(region.capability_count);
        out.u32(region.element_count);
    }
    out.count(board.dependencies.len());
    for &(from, to) in &board.dependencies {
        out.count(from);
        out.count(to);
    }
    out.count(board.canals.len());
    for canal in &board.canals {
        out.count(canal.from);
        out.count(canal.to);
        out.u32(canal.count);
        out.flag(canal.two_way);
    }
    out.count(board.unplaced.len());
    for &concept in &board.unplaced {
        out.u32(source(concept));
    }
}

fn write_record(out: &mut Writer, record: &BoardRecord<'_>, table: &[String]) {
    let at: HashMap<&str, u32> = table.iter().map(String::as_str).zip(0_u32..).collect();
    out.u32(record.reg);
    for places in [&record.seeds, &record.cells] {
        out.count(places.len());
        for (id, cell) in places {
            out.u32(at.get(id).copied().unwrap_or(NONE));
            out.i32(cell.q);
            out.i32(cell.r);
        }
    }
}

fn write_lattice(out: &mut Writer, lattice: &Lattice) {
    let Lattice {
        nodes,
        edges,
        terminals,
    } = lattice;
    out.count(nodes.len());
    out.count(edges.len());
    for node in nodes {
        out.f64(node.at.x);
    }
    for node in nodes {
        out.f64(node.at.y);
    }
    for node in nodes {
        out.u32(node.tiles[0].unwrap_or(NONE));
    }
    for node in nodes {
        out.u32(node.tiles[1].unwrap_or(NONE));
    }
    for edge in edges {
        out.u32(edge.a);
    }
    for edge in edges {
        out.u32(edge.b);
    }
    for edge in edges {
        out.f64(edge.cost);
    }
    for node in nodes {
        out.u8(match node.kind {
            LatticeNodeKind::Corner => 0,
            LatticeNodeKind::Centre => 1,
            LatticeNodeKind::Terminal => 2,
        });
    }
    for of_tile in terminals {
        out.count(of_tile.len());
        for &node in of_tile {
            out.u32(node);
        }
    }
}
