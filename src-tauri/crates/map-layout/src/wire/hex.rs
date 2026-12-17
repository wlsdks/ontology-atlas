//! One hex board request and its reply. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/hex-layout-wire.ts`.
//!
//! Request, after the shared part (`graph.rs`): `f64` width over height of the first room; a flag,
//! and with it the record an earlier reply gave: `u32` region radius, then seeds and cells, each a
//! `u32` count and per entry a `u32` string and `i32` q, r.
//!
//! Reply, after the shared head: a flag, 1 when the board re-seeded; `f64` min x, min y, max x,
//! max y; `u32` tile count, each a `u32` concept, `u8` kind (0 project, 1 domain, 2 capability),
//! `i32` q, r, `f64` x, y, `u32` tile of its domain or [`NONE`], `u32` ring, `u8` bucket, `u32`
//! count and element concepts; `u32` region count, each `u32` domain tile, first capability tile,
//! capability count and element count; `u32` dependency count, each two tiles; `u32` canal count,
//! each two domain tiles, `u32` count and a two-way flag; the next record, in the request's shape
//! and over its strings; then the lattice: `u32` nodes and `u32` edges; columns `f64` x, `f64` y,
//! `u32` first and `u32` second tile a node opens or [`NONE`], `u32` one end and `u32` other end of
//! each edge, `f64` cost; `u8` node kinds (0 corner, 1 centre, 2 terminal); and for each tile a
//! `u32` count and its terminals.

use std::collections::HashMap;
use std::time::Instant;

use super::bytes::{Reader, Writer};
use super::graph::{begin_reply, read_graph, source, string_of, GraphRequest, NONE};
use super::{View, WireError};
use crate::hex::{lay_out_board, BoardRecord, Cell, HexBoard, Lattice, LatticeNodeKind, TileKind};
use crate::stop::Stopped;

fn read_places<'a>(
    read: &mut Reader<'a>,
    strings: &[&'a str],
) -> Result<Vec<(&'a str, Cell)>, WireError> {
    let count = read.count(4 + 2 * 4)?;
    let mut places = Vec::with_capacity(count);
    for _ in 0..count {
        let id = string_of(read, strings)?;
        places.push((id, Cell::new(read.i32()?, read.i32()?)));
    }
    Ok(places)
}

/// The reply to one request. O(bytes) beside the layout and the lattice.
pub(super) fn answer(request_bytes: &[u8], stopped: Stopped<'_>) -> Result<Vec<u8>, WireError> {
    let mut read = Reader::new(request_bytes);
    let GraphRequest {
        number,
        strings,
        graph,
    } = read_graph(&mut read, View::Hex)?;
    let aspect = read.f64()?;
    if aspect <= 0.0 {
        return Err(read.refuse("a room without a width"));
    }
    let kept = if read.flag()? {
        Some(BoardRecord {
            reg: read.u32()?,
            seeds: read_places(&mut read, &strings)?,
            cells: read_places(&mut read, &strings)?,
        })
    } else {
        None
    };
    read.end()?;
    let started = Instant::now();
    let board = lay_out_board(&graph, kept.as_ref(), aspect, stopped).ok_or(WireError::Stopped)?;
    if stopped() {
        return Err(WireError::Stopped);
    }
    let lattice = Lattice::of(&board.tiles);
    let mut out = begin_reply(View::Hex, number, started);
    write_board(&mut out, &board, |concept| source(&graph, concept));
    write_record(&mut out, &board.record, &strings);
    write_lattice(&mut out, &lattice);
    Ok(out.bytes)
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
}

fn write_record(out: &mut Writer, record: &BoardRecord<'_>, strings: &[&str]) {
    let at: HashMap<&str, u32> = strings.iter().copied().zip(0_u32..).collect();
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
    nodes.iter().for_each(|node| out.f64(node.at.x));
    nodes.iter().for_each(|node| out.f64(node.at.y));
    nodes
        .iter()
        .for_each(|node| out.u32(node.tiles[0].unwrap_or(NONE)));
    nodes
        .iter()
        .for_each(|node| out.u32(node.tiles[1].unwrap_or(NONE)));
    edges.iter().for_each(|edge| out.u32(edge.a));
    edges.iter().for_each(|edge| out.u32(edge.b));
    edges.iter().for_each(|edge| out.f64(edge.cost));
    nodes.iter().for_each(|node| {
        out.u8(match node.kind {
            LatticeNodeKind::Corner => 0,
            LatticeNodeKind::Centre => 1,
            LatticeNodeKind::Terminal => 2,
        });
    });
    for of_tile in terminals {
        out.count(of_tile.len());
        of_tile.iter().for_each(|&node| out.u32(node));
    }
}
