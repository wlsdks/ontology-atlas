//! Discs packed in the rest pose's screen plane, each with a title box standing on it.
#![expect(
    clippy::indexing_slicing,
    reason = "every place is a cluster's own, and each list here is as long as the clusters"
)]

use std::collections::HashMap;
use std::f64::consts::PI;

/// Candidate positions round each placed cluster.
const DIRECTIONS: usize = 24;
const ALL_BLOCKED: u32 = (1 << DIRECTIONS) - 1;
/// A touching candidate steps this share further out, so rounding never counts it as overlapping.
const CLEAR_EPSILON: f64 = 1e-9;
/// A quarter of the pack's box holding less than this share of the clusters' area reads as a hole.
const BARE_QUARTER_SHARE: f64 = 0.05;
const QUARTER_SAMPLES: usize = 32;
/// Three or more clusters in a box this many times as wide as tall stand in one row; two side by
/// side stay under it.
const FLAT_ASPECT: f64 = 2.8;
const FLAT_MIN_CLUSTERS: usize = 3;

/// A cluster as the packer sees it: its disc and, when it has one, the title box standing on it.
#[derive(Clone, Copy)]
pub(super) struct Footprint {
    pub reach: f64,
    /// The title box's half width; the loose group has no title.
    pub half_title: Option<f64>,
    /// The title's lowest foot above the centre: on a far cluster's smaller drawn disc.
    pub title_base: f64,
}

pub(super) struct Pack {
    pub shapes: Vec<Footprint>,
    pub at: Vec<[f64; 2]>,
}

struct Box2 {
    x: [f64; 2],
    y: [f64; 2],
}

impl Box2 {
    fn distance_squared(&self, px: f64, py: f64) -> f64 {
        let nx = px.max(self.x[0]).min(self.x[1]);
        let ny = py.max(self.y[0]).min(self.y[1]);
        (px - nx) * (px - nx) + (py - ny) * (py - ny)
    }

    /// Where a ray from the origin along `u` leaves the box, or negative infinity when it misses.
    fn exit(&self, u: [f64; 2]) -> f64 {
        let (mut enters, mut leaves) = (f64::NEG_INFINITY, f64::INFINITY);
        for ([low, high], along) in [(self.x, u[0]), (self.y, u[1])] {
            if along.abs() < 1e-12 {
                if low > 0.0 || high < 0.0 {
                    return f64::NEG_INFINITY;
                }
                continue;
            }
            let (a, b) = (low / along, high / along);
            enters = enters.max(a.min(b));
            leaves = leaves.min(a.max(b));
        }
        if leaves >= enters.max(0.0) {
            leaves
        } else {
            f64::NEG_INFINITY
        }
    }

    /// Where a ray leaves the box widened by `r` on every side with rounded corners.
    fn rounded_exit(&self, r: f64, u: [f64; 2]) -> f64 {
        let wide = Self {
            x: [self.x[0] - r, self.x[1] + r],
            y: self.y,
        };
        let tall = Self {
            x: self.x,
            y: [self.y[0] - r, self.y[1] + r],
        };
        let mut exit = wide.exit(u).max(tall.exit(u));
        for x in self.x {
            for y in self.y {
                exit = exit.max(disc_exit(x, y, r, u));
            }
        }
        exit
    }
}

/// Where a ray from the origin along unit `u` leaves a disc, or negative infinity when it misses.
fn disc_exit(x: f64, y: f64, r: f64, u: [f64; 2]) -> f64 {
    let along = x * u[0] + y * u[1];
    let inside = along * along - (x * x + y * y) + r * r;
    if inside < 0.0 {
        f64::NEG_INFINITY
    } else {
        along + libm::sqrt(inside)
    }
}

/// The room two clusters leave one another: `gap` between their discs, between either title box
/// (`band` tall, on its disc) and the other disc, and between the two titles.
#[derive(Clone, Copy)]
struct Room {
    gap: f64,
    band: f64,
}

impl Room {
    /// Whether cluster `c`, `(dx, dy)` from cluster `q`, leaves that room.
    fn clears(self, dx: f64, dy: f64, c: Footprint, q: Footprint) -> bool {
        let Self { gap, band } = self;
        let squared = |v: f64| v * v;
        if dx * dx + dy * dy < squared(c.reach + q.reach + gap) {
            return false;
        }
        if let Some(half) = c.half_title {
            let title = Box2 {
                x: [dx - half, dx + half],
                y: [dy + c.title_base, dy + c.reach + band],
            };
            if title.distance_squared(0.0, 0.0) < squared(q.reach + gap) {
                return false;
            }
        }
        if let Some(half) = q.half_title {
            let title = Box2 {
                x: [-half, half],
                y: [q.title_base, q.reach + band],
            };
            if title.distance_squared(dx, dy) < squared(c.reach + gap) {
                return false;
            }
        }
        let (Some(c_half), Some(q_half)) = (c.half_title, q.half_title) else {
            return true;
        };
        !(dx.abs() < c_half + q_half + gap
            && dy + c.title_base < q.reach + band + gap
            && dy + c.reach + band > q.title_base - gap)
    }

    /// How far from `q` along unit `u` cluster `c` first clears it: the farthest exit of the
    /// regions [`Self::clears`] forbids, each convex, so a ray leaves each once. O(1).
    fn touching_distance(self, u: [f64; 2], c: Footprint, q: Footprint) -> f64 {
        let Self { gap, band } = self;
        let mut t = c.reach + q.reach + gap;
        if let Some(half) = c.half_title {
            let title = Box2 {
                x: [-half, half],
                y: [-c.reach - band, -c.title_base],
            };
            t = t.max(title.rounded_exit(q.reach + gap, u));
        }
        if let Some(half) = q.half_title {
            let title = Box2 {
                x: [-half, half],
                y: [q.title_base, q.reach + band],
            };
            t = t.max(title.rounded_exit(c.reach + gap, u));
        }
        if let (Some(c_half), Some(q_half)) = (c.half_title, q.half_title) {
            let half = c_half + q_half + gap;
            let titles = Box2 {
                x: [-half, half],
                y: [
                    q.title_base - c.reach - band - gap,
                    q.reach + band - c.title_base + gap,
                ],
            };
            t = t.max(titles.exit(u));
        }
        t * (1.0 + CLEAR_EPSILON)
    }
}

/// The placed clusters in a uniform grid, which keeps each validity test O(1).
struct Placed<'s> {
    shapes: &'s [Footprint],
    room: Room,
    at: Vec<[f64; 2]>,
    cell: [f64; 2],
    cells: HashMap<[i64; 2], Vec<usize>>,
    /// Neighbouring candidates are mostly blocked by the same disc, so it is tried first.
    blocker: Option<usize>,
}

impl Placed<'_> {
    fn cell_of(&self, [x, y]: [f64; 2]) -> [i64; 2] {
        [
            libm::floor(x / self.cell[0]) as i64,
            libm::floor(y / self.cell[1]) as i64,
        ]
    }

    fn insert(&mut self, cluster: usize, at: [f64; 2]) {
        self.at[cluster] = at;
        self.cells
            .entry(self.cell_of(at))
            .or_default()
            .push(cluster);
    }

    fn is_clear(&mut self, cluster: usize, at: [f64; 2]) -> bool {
        let clears = |q: usize| {
            let (dx, dy) = (at[0] - self.at[q][0], at[1] - self.at[q][1]);
            self.room
                .clears(dx, dy, self.shapes[cluster], self.shapes[q])
        };
        if self.blocker.is_some_and(|q| !clears(q)) {
            return false;
        }
        let [gx, gy] = self.cell_of(at);
        for x in gx - 1..=gx + 1 {
            for y in gy - 1..=gy + 1 {
                let near = self.cells.get(&[x, y]).into_iter().flatten();
                if let Some(&blocker) = near.into_iter().find(|&&q| !clears(q)) {
                    self.blocker = Some(blocker);
                    return false;
                }
            }
        }
        true
    }
}

/// The first of `order` at the origin and each next one touching a placed disc where it lies
/// nearest the origin under `aspect`. O(k² · [`DIRECTIONS`]) for k discs.
pub(super) fn pack_discs(
    shapes: &[Footprint],
    order: &[usize],
    gap: f64,
    band: f64,
    aspect: f64,
) -> Vec<[f64; 2]> {
    let half = |s: &Footprint| s.half_title.unwrap_or(0.0);
    let widest = shapes.iter().map(|s| s.reach.max(half(s)));
    let widest = widest.fold(0.0, f64::max);
    let room = Room { gap, band };
    let mut placed = Placed {
        shapes,
        room,
        at: vec![[0.0; 2]; shapes.len()],
        cell: [2.0 * widest + gap, 2.0 * widest + band + gap],
        cells: HashMap::new(),
        blocker: None,
    };
    let directions: [[f64; 2]; DIRECTIONS] = std::array::from_fn(|d| {
        let angle = (d as f64 * 2.0 * PI) / DIRECTIONS as f64;
        [libm::cos(angle), libm::sin(angle)]
    });
    // Touching distances depend only on the two footprints, which repeat with the radius.
    let mut kinds: HashMap<u64, usize> = HashMap::new();
    let kind: Vec<usize> = shapes
        .iter()
        .map(|s| {
            let next = kinds.len();
            *kinds.entry(s.reach.to_bits()).or_insert(next)
        })
        .collect();
    let mut touching: HashMap<(usize, usize), [f64; DIRECTIONS]> = HashMap::new();
    // A candidate blocked for a radius stays blocked for it, since placing only adds discs.
    let mut blocked = vec![(None::<f64>, 0_u32); shapes.len()];

    let Some((&first, rest)) = order.split_first() else {
        return placed.at;
    };
    placed.insert(first, [0.0; 2]);
    for (k, &c) in rest.iter().enumerate() {
        let mut best = [0.0; 2];
        let mut best_score = f64::INFINITY;
        for &p in &order[..=k] {
            if blocked[p].0 != Some(shapes[c].reach) {
                blocked[p] = (Some(shapes[c].reach), 0);
            }
            if blocked[p].1 == ALL_BLOCKED {
                continue;
            }
            let [px, py] = placed.at[p];
            let farthest = shapes[p].reach
                + shapes[c].reach
                + half(&shapes[p])
                + half(&shapes[c])
                + 2.0 * band
                + gap;
            let centre = libm::sqrt((px * px) / (aspect * aspect) + py * py);
            let nearest = (centre - farthest).max(0.0);
            if nearest * nearest >= best_score {
                continue;
            }
            let round = *touching.entry((kind[p], kind[c])).or_insert_with(|| {
                directions.map(|u| room.touching_distance(u, shapes[c], shapes[p]))
            });
            for (d, (u, t)) in directions.iter().zip(round).enumerate() {
                if blocked[p].1 & (1 << d) != 0 {
                    continue;
                }
                let at = [px + u[0] * t, py + u[1] * t];
                let score = (at[0] * at[0]) / (aspect * aspect) + at[1] * at[1];
                if score >= best_score {
                    continue;
                }
                if placed.is_clear(c, at) {
                    best = at;
                    best_score = score;
                } else {
                    blocked[p].1 |= 1 << d;
                }
            }
        }
        placed.insert(c, best);
    }
    placed.at
}

/// Two titled clusters side by side with the loose group in the notch under them: between them it
/// would hold them apart, and the wider they stand the smaller a whole turn lets them draw. O(1).
pub(super) fn pack_pair_over_loose(
    shapes: &[Footprint],
    order: &[usize],
    gap: f64,
    band: f64,
) -> Vec<[f64; 2]> {
    let mut at = vec![[0.0; 2]; shapes.len()];
    let &[loose, a, b] = order else {
        return at;
    };
    let apart = Room { gap, band }.touching_distance([1.0, 0.0], shapes[b], shapes[a]);
    let from_a = shapes[a].reach + shapes[loose].reach + gap;
    let from_b = shapes[b].reach + shapes[loose].reach + gap;
    let along = (apart * apart + from_a * from_a - from_b * from_b) / (2.0 * apart);
    let under = libm::sqrt((from_a * from_a - along * along).max(0.0));
    at[b] = [apart, 0.0];
    at[loose] = [along, -under * (1.0 + CLEAR_EPSILON)];
    at
}

#[derive(Clone, Copy)]
pub(super) struct Reading {
    /// The titled clusters stand in one flat row or leave a quarter of their box bare.
    pub poorly: bool,
    /// The share of the clusters' area in the barest quarter.
    pub barest_quarter: f64,
}

/// Disc area per quarter is sampled on a grid: O([`QUARTER_SAMPLES`]² · k).
pub(super) fn reads_poorly(pack: &Pack) -> Reading {
    let titled = || {
        let all = pack.shapes.iter().zip(&pack.at);
        all.filter(|(shape, _)| shape.half_title.is_some())
            .map(|(shape, &[x, y])| (shape.reach, x, y))
    };
    let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    for (r, x, y) in titled() {
        low = [low[0].min(x - r), low[1].min(y - r)];
        high = [high[0].max(x + r), high[1].max(y + r)];
    }
    let (wide, tall) = (high[0] - low[0], high[1] - low[1]);
    let sample = |step: usize| (step as f64 + 0.5) / QUARTER_SAMPLES as f64;
    let mut held = [0_u32; 4];
    for row in 0..QUARTER_SAMPLES {
        let y = low[1] + sample(row) * tall;
        for column in 0..QUARTER_SAMPLES {
            let x = low[0] + sample(column) * wide;
            let mut discs = titled();
            if discs.any(|(r, cx, cy)| (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) {
                let right = usize::from(column * 2 >= QUARTER_SAMPLES);
                let upper = usize::from(row * 2 >= QUARTER_SAMPLES);
                held[right + 2 * upper] += 1;
            }
        }
    }
    let all: u32 = held.iter().sum();
    let barest = held.iter().copied().min().unwrap_or(0);
    let barest_quarter = if all == 0 {
        0.25
    } else {
        f64::from(barest) / f64::from(all)
    };
    let flat = titled().count() >= FLAT_MIN_CLUSTERS && wide > FLAT_ASPECT * tall;
    Reading {
        poorly: flat || barest_quarter < BARE_QUARTER_SHARE,
        barest_quarter,
    }
}
