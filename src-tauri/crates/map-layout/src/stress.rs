//! Stress majorization (Gansner, Koren and North, "Graph drawing by stress majorization", 2004)
//! over shortest-path lengths: every pair of nodes is pulled towards the distance the graph puts
//! between them, weighted by the inverse square of that distance, so near pairs count most. A
//! graph of more than `ALL_PAIRS_NODES` nodes keeps each node's own edges and a fixed set of
//! pivots standing in for the rest (Ortmann, Klimenta and Brandes, "A sparse stress model", 2016).
//! The start is pivot MDS (Brandes and Pich, "Eigensolver methods for progressive
//! multidimensional scaling of large data", 2006).
//!
//! Only `+ - * /` and `sqrt` touch a coordinate, each correctly rounded by IEEE 754, so one input
//! gives the same bytes on every OS; every loop runs in node-index order.
#![expect(
    clippy::indexing_slicing,
    reason = "every index is a node this module numbered from the caller's lists; the caller runs a layout inside catch_unwind"
)]

use std::cmp::Ordering;
use std::collections::BinaryHeap;

use crate::Point;

/// Up to this many nodes every pair is a term; above it a node sees its edges and the pivots.
const ALL_PAIRS_NODES: usize = 400;
/// Pivots for the start and for the sparse terms.
const PIVOTS: usize = 64;
/// Power iterations for each of the start's two axes.
const POWER_ITERATIONS: u32 = 120;
/// A pair the graph does not join is kept this share of the longest joined distance apart, at
/// this share of the weight its distance would give.
const UNJOINED_SHARE: f64 = 0.5;
const UNJOINED_WEIGHT: f64 = 0.05;
/// A pair no edge joins is kept this much farther apart than the path between them, so the
/// picture opens between groups and an edge is the shortest distance a node keeps to another.
const SPREAD: f64 = 1.15;

/// One end of an undirected edge: the node it reaches, its length, and how many times the weight
/// its length gives the edge pulls with.
#[derive(Clone, Copy, Debug)]
pub struct Edge {
    pub to: usize,
    pub length: f64,
    pub weight: f64,
}

/// An undirected graph: each node's edges, ascending by the node they reach, each listed at both
/// ends with the same length and weight.
pub struct Graph {
    pub adjacency: Vec<Vec<Edge>>,
    /// The least distance a pair no path joins is kept apart, in pixels: what it is kept at when
    /// no pair is joined at all, so a graph with no edges still spreads.
    pub unjoined_floor: f64,
}

impl Graph {
    /// How far apart a pair no path joins is kept: a share of the longest joined distance, never
    /// less than the floor.
    fn unjoined(&self, rows: &[Vec<f64>]) -> f64 {
        (UNJOINED_SHARE * longest_finite(rows)).max(self.unjoined_floor)
    }
}

impl Graph {
    /// The edge from `a` to `b`, if there is one.
    fn edge(&self, a: usize, b: usize) -> Option<&Edge> {
        let edges = &self.adjacency[a];
        edges
            .binary_search_by_key(&b, |edge| edge.to)
            .ok()
            .map(|at| &edges[at])
    }
}

/// One pull on a node: towards `distance` from node `to`, at `weight`.
#[derive(Clone, Copy)]
struct Term {
    to: usize,
    distance: f64,
    weight: f64,
}

/// Each node's terms: `terms[start[i]..start[i + 1]]`.
struct Terms {
    start: Vec<usize>,
    terms: Vec<Term>,
}

#[derive(PartialEq)]
struct Reached {
    distance: f64,
    node: usize,
}

impl Eq for Reached {}

impl Ord for Reached {
    /// The nearest first, then the lower index, for `BinaryHeap`'s largest-first order.
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .distance
            .total_cmp(&self.distance)
            .then_with(|| other.node.cmp(&self.node))
    }
}

impl PartialOrd for Reached {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Dijkstra from `from`; an unreached node is infinitely far.
fn shortest_paths(graph: &Graph, from: usize) -> Vec<f64> {
    let mut distance = vec![f64::INFINITY; graph.adjacency.len()];
    let mut heap = BinaryHeap::new();
    distance[from] = 0.0;
    heap.push(Reached {
        distance: 0.0,
        node: from,
    });
    while let Some(Reached { distance: at, node }) = heap.pop() {
        if at > distance[node] {
            continue;
        }
        for &Edge {
            to: next, length, ..
        } in &graph.adjacency[node]
        {
            let through = at + length;
            if through < distance[next] {
                distance[next] = through;
                heap.push(Reached {
                    distance: through,
                    node: next,
                });
            }
        }
    }
    distance
}

/// Pivots spread by max-min distance, from the node with the most edges (the lowest index on a
/// tie): each next pivot is the node farthest from every pivot so far.
fn pick_pivots(graph: &Graph, count: usize) -> (Vec<usize>, Vec<Vec<f64>>) {
    let n = graph.adjacency.len();
    let mut first = 0;
    for node in 1..n {
        if graph.adjacency[node].len() > graph.adjacency[first].len() {
            first = node;
        }
    }
    let mut pivots = vec![first];
    let mut rows = vec![shortest_paths(graph, first)];
    let mut nearest: Vec<f64> = rows[0].clone();
    while pivots.len() < count.min(n) {
        let mut next = None;
        let mut far = -1.0;
        for (node, &kept) in nearest.iter().enumerate() {
            // An unreached node is the farthest of all.
            let reach = if kept.is_finite() { kept } else { f64::MAX };
            if reach > far && !pivots.contains(&node) {
                far = reach;
                next = Some(node);
            }
        }
        let Some(next) = next else { break };
        let row = shortest_paths(graph, next);
        for (kept, &d) in nearest.iter_mut().zip(&row) {
            if d < *kept {
                *kept = d;
            }
        }
        pivots.push(next);
        rows.push(row);
    }
    (pivots, rows)
}

fn longest_finite(rows: &[Vec<f64>]) -> f64 {
    rows.iter()
        .flatten()
        .copied()
        .filter(|d| d.is_finite())
        .fold(0.0, f64::max)
}

/// `d` as a target distance and its weight: an unreached pair kept `unjoined` apart, lightly.
fn target(d: f64, unjoined: f64) -> Option<(f64, f64)> {
    if d <= 0.0 {
        return None;
    }
    if d.is_finite() {
        Some((d, 1.0 / (d * d)))
    } else {
        Some((unjoined, UNJOINED_WEIGHT / (unjoined * unjoined)))
    }
}

/// Every pair when the graph is small, else each node's edges and the pivots, a pivot weighted by
/// how many nodes lie nearer it than any other pivot.
fn build_terms(graph: &Graph, pivots: &[usize], pivot_rows: &[Vec<f64>]) -> Terms {
    let n = graph.adjacency.len();
    let mut start = Vec::with_capacity(n + 1);
    let mut terms = Vec::new();
    start.push(0);
    if n <= ALL_PAIRS_NODES {
        let rows: Vec<Vec<f64>> = (0..n).map(|i| shortest_paths(graph, i)).collect();
        let unjoined = graph.unjoined(&rows);
        for (i, row) in rows.iter().enumerate() {
            for (j, &d) in row.iter().enumerate() {
                let (d, factor) = match graph.edge(i, j) {
                    Some(edge) => (d, edge.weight),
                    None => (d * SPREAD, 1.0),
                };
                if let (true, Some((distance, weight))) = (i != j, target(d, unjoined)) {
                    terms.push(Term {
                        to: j,
                        distance,
                        weight: weight * factor,
                    });
                }
            }
            start.push(terms.len());
        }
        return Terms { start, terms };
    }
    let unjoined = graph.unjoined(pivot_rows);
    let mut region = vec![0.0_f64; pivots.len()];
    for node in 0..n {
        let mut best = 0;
        for p in 1..pivots.len() {
            if pivot_rows[p][node] < pivot_rows[best][node] {
                best = p;
            }
        }
        region[best] += 1.0;
    }
    for i in 0..n {
        for edge in &graph.adjacency[i] {
            if let Some((distance, weight)) = target(edge.length, unjoined) {
                terms.push(Term {
                    to: edge.to,
                    distance,
                    weight: weight * edge.weight,
                });
            }
        }
        for (p, &pivot) in pivots.iter().enumerate() {
            if pivot == i || graph.edge(i, pivot).is_some() {
                continue;
            }
            if let Some((distance, weight)) = target(pivot_rows[p][i] * SPREAD, unjoined) {
                terms.push(Term {
                    to: pivot,
                    distance,
                    weight: weight * region[p],
                });
            }
        }
        start.push(terms.len());
    }
    Terms { start, terms }
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

/// Pivot MDS: the double-centred squared pivot distances, projected on the two leading
/// eigenvectors of their k×k product. `None` when the graph is too small or too symmetric to give
/// two axes.
fn pivot_mds(graph: &Graph, pivot_rows: &[Vec<f64>]) -> Option<Vec<Point>> {
    let n = graph.adjacency.len();
    let k = pivot_rows.len();
    if k < 3 {
        return None;
    }
    let unjoined = graph.unjoined(pivot_rows);
    // c[i][p]: node i against pivot p.
    let mut c: Vec<Vec<f64>> = (0..n)
        .map(|i| {
            pivot_rows
                .iter()
                .map(|row| {
                    let d = if row[i].is_finite() { row[i] } else { unjoined };
                    d * d
                })
                .collect()
        })
        .collect();
    let column_mean: Vec<f64> = (0..k)
        .map(|p| c.iter().map(|row| row[p]).sum::<f64>() / n as f64)
        .collect();
    let grand = column_mean.iter().sum::<f64>() / k as f64;
    for row in &mut c {
        let row_mean = row.iter().sum::<f64>() / k as f64;
        for (p, value) in row.iter_mut().enumerate() {
            *value = -0.5 * (*value - row_mean - column_mean[p] + grand);
        }
    }
    let product: Vec<Vec<f64>> = (0..k)
        .map(|p| {
            (0..k)
                .map(|q| c.iter().map(|row| row[p] * row[q]).sum())
                .collect()
        })
        .collect();
    let mut axes: Vec<Vec<f64>> = Vec::new();
    for axis in 0..2 {
        let mut v: Vec<f64> = (0..k)
            .map(|p| 1.0 + ((p * 7 + axis * 3) % 11) as f64 / 11.0)
            .collect();
        for _ in 0..POWER_ITERATIONS {
            for found in &axes {
                let along = dot(&v, found);
                for (value, f) in v.iter_mut().zip(found) {
                    *value -= along * f;
                }
            }
            let mut next: Vec<f64> = product.iter().map(|row| dot(row, &v)).collect();
            let norm = libm::sqrt(dot(&next, &next));
            if norm < 1e-12 {
                return None;
            }
            for value in &mut next {
                *value /= norm;
            }
            v = next;
        }
        axes.push(v);
    }
    let points: Vec<Point> = c
        .iter()
        .map(|row| Point {
            x: dot(row, &axes[0]),
            y: dot(row, &axes[1]),
        })
        .collect();
    Some(points)
}

/// The scale that best fits `points`' distances to the terms' targets.
fn fit_scale(points: &[Point], terms: &Terms) -> f64 {
    let (mut along, mut squared) = (0.0, 0.0);
    for (i, at) in points.iter().enumerate() {
        for term in &terms.terms[terms.start[i]..terms.start[i + 1]] {
            let other = points[term.to];
            let (dx, dy) = (at.x - other.x, at.y - other.y);
            let shown = libm::sqrt(dx * dx + dy * dy);
            along += term.weight * term.distance * shown;
            squared += term.weight * shown * shown;
        }
    }
    if squared > 0.0 {
        along / squared
    } else {
        1.0
    }
}

/// Where each node starts: pivot MDS scaled to the targets, or `fallback` when it gives no plane.
/// A small offset per node from `fallback` keeps two nodes the start puts together apart.
pub struct Start<'a> {
    pub fallback: &'a [Point],
}

/// The nodes' positions: `fixed` nodes stay at `start`, the others settle by stress majorization
/// for at most `rounds` sweeps, or until no node moves more than `settled` in one.
pub struct Run<'a> {
    pub graph: &'a Graph,
    pub fixed: &'a [bool],
    pub start: Start<'a>,
    pub rounds: u32,
    pub settled: f64,
}

/// Rotates `points` (by a unit complex `(cos, sin)`, mirrored first when `mirror`) about the
/// origin.
pub(crate) fn turn(at: Point, (cos, sin): (f64, f64), mirror: bool) -> Point {
    let y = if mirror { -at.y } else { at.y };
    Point {
        x: at.x * cos - y * sin,
        y: at.x * sin + y * cos,
    }
}

/// The rotation, mirrored or not, that best lays `free` onto `held` after both are centred.
pub(crate) fn align(free: &[Point], held: &[Point]) -> Option<(Point, Point, (f64, f64), bool)> {
    let count = free.len() as f64;
    let centre = |points: &[Point]| Point {
        x: points.iter().map(|p| p.x).sum::<f64>() / count,
        y: points.iter().map(|p| p.y).sum::<f64>() / count,
    };
    let (from, to) = (centre(free), centre(held));
    let mut best: Option<((f64, f64), bool, f64)> = None;
    for mirror in [false, true] {
        // The sum of conj(a)·b over centred pairs gives the best rotation's direction.
        let (mut re, mut im) = (0.0, 0.0);
        for (a, b) in free.iter().zip(held) {
            let ay = if mirror {
                -(a.y - from.y)
            } else {
                a.y - from.y
            };
            let (ax, bx, by) = (a.x - from.x, b.x - to.x, b.y - to.y);
            re += ax * bx + ay * by;
            im += ax * by - ay * bx;
        }
        let norm = libm::sqrt(re * re + im * im);
        let rotation = if norm > 1e-12 {
            (re / norm, im / norm)
        } else {
            (1.0, 0.0)
        };
        if best.is_none_or(|(_, _, score)| norm > score) {
            best = Some((rotation, mirror, norm));
        }
    }
    best.map(|(rotation, mirror, _)| (from, to, rotation, mirror))
}

/// The nodes' settled positions: pivot MDS, turned onto the held nodes when there are any, then
/// stress majorization with the held nodes fixed.
pub fn stress_layout(run: &Run) -> Vec<Point> {
    let n = run.graph.adjacency.len();
    if n == 0 {
        return Vec::new();
    }
    let (pivots, pivot_rows) = pick_pivots(run.graph, PIVOTS);
    let terms = build_terms(run.graph, &pivots, &pivot_rows);
    let fallback = run.start.fallback;
    let mut points: Vec<Point> = match pivot_mds(run.graph, &pivot_rows) {
        Some(mut points) => {
            let scale = fit_scale(&points, &terms);
            for (at, nudge) in points.iter_mut().zip(fallback) {
                at.x = at.x * scale + nudge.x * 1e-3;
                at.y = at.y * scale + nudge.y * 1e-3;
            }
            points
        }
        None => fallback.to_vec(),
    };
    let held: Vec<usize> = (0..n).filter(|&i| run.fixed[i]).collect();
    if !held.is_empty() {
        let free: Vec<Point> = held.iter().map(|&i| points[i]).collect();
        let shown: Vec<Point> = held.iter().map(|&i| fallback[i]).collect();
        if let Some((from, to, rotation, mirror)) = align(&free, &shown) {
            for at in &mut points {
                let turned = turn(
                    Point {
                        x: at.x - from.x,
                        y: at.y - from.y,
                    },
                    rotation,
                    mirror,
                );
                *at = Point {
                    x: turned.x + to.x,
                    y: turned.y + to.y,
                };
            }
        }
        for &i in &held {
            points[i] = fallback[i];
        }
    }
    settle(&terms, &mut points, run);
    points
}

/// Gauss-Seidel sweeps of stress majorization in index order: each free node moves to the
/// weighted mean of where each of its terms would put it.
fn settle(terms: &Terms, points: &mut [Point], run: &Run) {
    let n = points.len();
    for _ in 0..run.rounds {
        let mut moved: f64 = 0.0;
        for i in 0..n {
            if run.fixed[i] {
                continue;
            }
            let at = points[i];
            let (mut x, mut y, mut total) = (0.0, 0.0, 0.0);
            for term in &terms.terms[terms.start[i]..terms.start[i + 1]] {
                let other = points[term.to];
                let (dx, dy) = (at.x - other.x, at.y - other.y);
                let shown = libm::sqrt(dx * dx + dy * dy);
                let (ux, uy) = if shown > 1e-9 {
                    (dx / shown, dy / shown)
                } else {
                    let nudge = run.start.fallback[i];
                    let length = libm::sqrt(nudge.x * nudge.x + nudge.y * nudge.y).max(1e-9);
                    (nudge.x / length, nudge.y / length)
                };
                x += term.weight * (other.x + term.distance * ux);
                y += term.weight * (other.y + term.distance * uy);
                total += term.weight;
            }
            if total > 0.0 {
                let next = Point {
                    x: x / total,
                    y: y / total,
                };
                moved = moved.max((next.x - at.x).abs().max((next.y - at.y).abs()));
                points[i] = next;
            }
        }
        if moved < run.settled {
            break;
        }
    }
}
