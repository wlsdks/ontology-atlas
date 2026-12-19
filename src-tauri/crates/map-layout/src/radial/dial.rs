//! An open branch that holds a domain. Its domains stand in two columns facing away from a
//! corridor, up to [`PAIR_DOMAINS`] to a pair of columns and the pairs in a grid; beside each domain
//! its capabilities in rows, and beyond each capability its elements two by two. The project stands
//! above, and what no domain holds on a disc below.

use std::cmp::Reverse;
use std::collections::HashMap;

use libm::{cos, floor, log, sin, sqrt};

use super::number;
use crate::seed::{golden_angle, hypot};
use crate::stop::{Stop, Stopped};
use crate::{Bounds, Point};

/// Lengths below are in pitches.
const COLUMN: f64 = 20.0;
const MEMBER_REACH: f64 = 8.0;
const ROW: f64 = 2.0;
const GROUP_GAP: f64 = 3.0;
const PAIR_COLUMN: f64 = 72.0;
const PAIR_ROW_GAP: f64 = 14.0;
/// Width over height the grid of pairs aims for.
const GRID_ASPECT: f64 = 0.8;
const PAIR_DOMAINS: usize = 12;
/// The elements of a capability start this far beyond it; those of a domain itself at its item.
const ELEMENT_REACH: f64 = 2.5;
const ELEMENT_COLUMN: f64 = 3.0;
/// Two marks closer than this overlap.
const MARK_ROOM: f64 = 0.85;

/// Capabilities shown beside each domain before it is opened.
fn preview_rows(domains: usize) -> usize {
    match domains {
        0..=4 => 6,
        5..=6 => 4,
        7..=12 => 2,
        _ => 1,
    }
}

/// A concept is the place its reply names it by.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DialCapability {
    pub concept: u32,
    pub elements: Vec<u32>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DialDomain {
    pub concept: u32,
    /// The domains that depend on it: the most needed stands first.
    pub dependents: usize,
    /// By id.
    pub capabilities: Vec<DialCapability>,
    /// The elements it holds outside any capability.
    pub elements: Vec<u32>,
}

/// What the branch holds.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct DialGraph {
    pub project: Option<u32>,
    /// In their order round the circle.
    pub domains: Vec<DialDomain>,
    /// In no domain, by id.
    pub loose: Vec<u32>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DialPitches {
    pub pitch: f64,
    /// Between the loose concepts, in pitches.
    pub orphan_pitch: f64,
    /// The loose disc's spiral, `c * pitch * sqrt(k + k0)`.
    pub spiral_c: f64,
    pub spiral_k0: f64,
}

impl DialPitches {
    /// How far from its centre the loose disc's `k`th concept stands.
    fn loose_radius(&self, k: usize) -> f64 {
        self.spiral_c * (self.orphan_pitch * self.pitch) * sqrt(number(k) + self.spiral_k0)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
}

impl Side {
    const fn sign(self) -> f64 {
        match self {
            Side::Left => -1.0,
            Side::Right => 1.0,
        }
    }
}

/// A capability's place beside its domain, or with `None` that of the elements the domain holds
/// itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DialItem {
    pub concept: Option<u32>,
    pub at: Point,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DialCluster {
    pub domain: u32,
    pub chip: Point,
    pub side: Side,
    pub pair: usize,
    /// The middle of the corridor between its pair's columns.
    pub corridor_x: f64,
    pub footprint: f64,
    pub items: Vec<DialItem>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DialOrphans {
    pub centre: Point,
    pub radius: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Dial {
    pub preview_rows: usize,
    pub extent: Bounds,
    /// The most needed domain first.
    pub clusters: Vec<DialCluster>,
    pub orphans: DialOrphans,
    /// The concepts no cluster places: elements, the project and the loose ones.
    pub places: Vec<(u32, Point)>,
}

/// Marks by the pitch-wide cell they stand in, so a new one is compared with its neighbours alone.
struct Marks {
    pitch: f64,
    cells: HashMap<(i64, i64), Vec<Point>>,
}

impl Marks {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a place over a pitch is far below 2^53, and a float cast saturates"
    )]
    fn cell(&self, at: Point) -> (i64, i64) {
        (
            floor(at.x / self.pitch) as i64,
            floor(at.y / self.pitch) as i64,
        )
    }

    fn add(&mut self, at: Point) {
        self.cells.entry(self.cell(at)).or_default().push(at);
    }

    fn taken(&self, at: Point) -> bool {
        let (x, y) = self.cell(at);
        let near = |mark: &Point| hypot(at.x - mark.x, at.y - mark.y) < self.pitch * MARK_ROOM;
        (-1..=1).any(|dx| {
            (-1..=1).any(|dy| {
                let cell = self
                    .cells
                    .get(&(x.saturating_add(dx), y.saturating_add(dy)));
                cell.is_some_and(|marks| marks.iter().any(near))
            })
        })
    }

    /// The first free place from `at` on, stepping outward a pitch at a time, now taken.
    fn settle(&mut self, mut at: Point, side: Side) -> Point {
        while self.taken(at) {
            at.x += side.sign() * self.pitch;
        }
        self.add(at);
        at
    }
}

/// How many columns of pairs bring the grid nearest [`GRID_ASPECT`], the fewest of equals.
fn pair_columns(pairs: usize, pair_height: f64, pitch: f64) -> usize {
    let off = |columns: usize| {
        let rows = number(pairs.div_ceil(columns));
        let width = (number(columns - 1) * PAIR_COLUMN + COLUMN + MEMBER_REACH * 2.0) * pitch;
        let height = rows * pair_height + (rows - 1.0) * PAIR_ROW_GAP * pitch + pitch * 5.0;
        log(width / height / GRID_ASPECT).abs()
    };
    let nearest = (1..=pairs).map(|columns| (columns, off(columns)));
    let nearest = nearest.reduce(|best, next| if next.1 < best.1 { next } else { best });
    nearest.map_or(1, |(columns, _)| columns)
}

/// The columns of one pair: the first half of its domains, then the rest.
fn halves<'d, 'g>(pair: &'d [&'g DialDomain]) -> [&'d [&'g DialDomain]; 2] {
    let (left, right) = pair.split_at(pair.len().div_ceil(2));
    [left, right]
}

/// The smallest interval that holds `values`.
fn span(values: impl Iterator<Item = f64>) -> (f64, f64) {
    values.fold(
        (f64::INFINITY, f64::NEG_INFINITY),
        |(least, most), value| (least.min(value), most.max(value)),
    )
}

/// The branch's domains in their standing order and the sizes that follow from them.
struct Standing<'g> {
    pitch: f64,
    /// The most needed first.
    ranked: Vec<&'g DialDomain>,
    preview: usize,
}

impl Standing<'_> {
    fn row(&self) -> f64 {
        self.pitch * ROW
    }

    /// The rows kept for a domain: its previewed capabilities and what follows them.
    fn rows_of(&self, domain: &DialDomain) -> f64 {
        let least = if self.ranked.len() > 12 { 2 } else { 3 };
        number((self.preview.min(domain.capabilities.len()) + 1).max(least))
    }

    fn column_height(&self, column: &[&DialDomain]) -> f64 {
        let gap = GROUP_GAP * self.pitch;
        let rows = column.iter().fold(0.0, |height, domain| {
            height + self.rows_of(domain) * self.row() + gap
        });
        (rows - gap).max(0.0)
    }

    /// Every domain with its capabilities in rows beside it. O(domains + capabilities).
    fn clusters(&self) -> Vec<DialCluster> {
        let pitch = self.pitch;
        let pairs: Vec<&[&DialDomain]> = self.ranked.chunks(PAIR_DOMAINS).collect();
        let height = (pairs.iter())
            .flat_map(|pair| halves(pair))
            .map(|column| self.column_height(column))
            .fold(pitch * 8.0, f64::max);
        let across = pair_columns(pairs.len(), height, pitch);
        let down = pairs.len().div_ceil(across);
        let alone = self.ranked.len() == 1;
        let mut clusters = Vec::with_capacity(self.ranked.len());
        for (pair, domains) in pairs.into_iter().enumerate() {
            let centre = Point {
                x: (number(pair % across) - (number(across) - 1.0) / 2.0) * PAIR_COLUMN * pitch,
                y: (number(pair / across) - (number(down) - 1.0) / 2.0)
                    * (height + pitch * PAIR_ROW_GAP),
            };
            // The right column starts lower, so no two domains face each other across the corridor.
            let sides = [(Side::Left, 0.0), (Side::Right, GROUP_GAP * pitch / 2.0)];
            for (column, (side, drop)) in halves(domains).into_iter().zip(sides) {
                // One domain alone stands left of the middle and opens rightward.
                let (side, reach) = if alone {
                    (Side::Right, -MEMBER_REACH * pitch / 2.0)
                } else {
                    (side, side.sign() * COLUMN * pitch / 2.0)
                };
                let mut top = centre.y - height / 2.0 + drop;
                for domain in column {
                    let room = self.rows_of(domain) * self.row();
                    let chip = Point {
                        x: centre.x + reach,
                        y: top + room / 2.0,
                    };
                    top += room + GROUP_GAP * pitch;
                    clusters.push(DialCluster {
                        domain: domain.concept,
                        chip,
                        side,
                        pair,
                        corridor_x: centre.x,
                        footprint: self.footprint(domain),
                        items: self.items(domain, chip, side),
                    });
                }
            }
        }
        clusters
    }

    fn footprint(&self, domain: &DialDomain) -> f64 {
        let columns = number((domain.capabilities.len() + 1).div_ceil(self.preview));
        hypot(
            MEMBER_REACH * self.pitch * columns,
            self.rows_of(domain) * self.row() / 2.0,
        )
    }

    /// A domain's capabilities by id and last its own elements, in columns that advance outward.
    fn items(&self, domain: &DialDomain, chip: Point, side: Side) -> Vec<DialItem> {
        let reach = MEMBER_REACH * self.pitch;
        let middle = (self.rows_of(domain) - 1.0) / 2.0;
        let own = (!domain.elements.is_empty()).then_some(None);
        let members = domain.capabilities.iter().map(|c| Some(c.concept));
        let items = members.chain(own).enumerate().map(|(i, concept)| DialItem {
            concept,
            at: Point {
                x: chip.x + side.sign() * (reach + number(i / self.preview) * reach),
                y: chip.y + (number(i % self.preview) - middle) * self.row(),
            },
        });
        items.collect()
    }

    /// The marks of every cluster, the items a preview hides moved outward where one is taken: with
    /// several pairs of columns a long row reaches the next pair. Part way once stopped.
    fn settle_items(&self, clusters: &mut [DialCluster], stop: &Stop<'_>) -> Marks {
        let mut marks = Marks {
            pitch: self.pitch,
            cells: HashMap::new(),
        };
        let shown = if self.ranked.len() > PAIR_DOMAINS {
            self.preview
        } else {
            usize::MAX
        };
        // A domain's own elements stand at their item, which is no mark itself.
        for cluster in clusters.iter() {
            marks.add(cluster.chip);
            for item in cluster.items.iter().take(shown) {
                if item.concept.is_some() {
                    marks.add(item.at);
                }
            }
        }
        for cluster in clusters {
            for item in cluster.items.iter_mut().skip(shown) {
                if stop.now() {
                    return marks;
                }
                if item.concept.is_some() {
                    item.at = marks.settle(item.at, cluster.side);
                }
            }
        }
        marks
    }

    /// Each item's elements two by two beyond it. Part way once stopped; asked at each element, for
    /// one domain may hold them all and a crowded row makes each step over those before it.
    fn elements(
        &self,
        clusters: &[DialCluster],
        marks: &mut Marks,
        stop: &Stop<'_>,
    ) -> Vec<(u32, Point)> {
        let pitch = self.pitch;
        let mut places = Vec::new();
        for (cluster, domain) in clusters.iter().zip(&self.ranked) {
            let sign = cluster.side.sign();
            let held = domain.capabilities.iter().map(|c| c.elements.as_slice());
            let held = held.chain([domain.elements.as_slice()]);
            for (item, elements) in cluster.items.iter().zip(held) {
                let own = item.concept.is_none();
                let start = item.at.x + sign * if own { 0.0 } else { ELEMENT_REACH } * pitch;
                for (i, &element) in elements.iter().enumerate() {
                    if stop.now() {
                        return places;
                    }
                    let drop = match i % 2 {
                        _ if own && elements.len() == 1 => 0.0,
                        0 => -0.5,
                        _ => 0.5,
                    };
                    let at = Point {
                        x: start + sign * number(i / 2) * ELEMENT_COLUMN * pitch,
                        y: item.at.y + drop * pitch,
                    };
                    places.push((element, marks.settle(at, cluster.side)));
                }
            }
        }
        places
    }
}

/// The dial of a branch that holds at least one domain; `None` of one that holds none, and once
/// stopped.
/// O(concepts + domains log domains) beside the steps a taken place costs.
pub fn lay_out_dial(
    graph: &DialGraph,
    pitches: &DialPitches,
    stopped: Stopped<'_>,
) -> Option<Dial> {
    let stop = Stop::new(stopped);
    if graph.domains.is_empty() {
        return None;
    }
    let pitch = pitches.pitch;
    let mut ranked: Vec<&DialDomain> = graph.domains.iter().collect();
    ranked.sort_by_key(|domain| Reverse(domain.dependents));
    let preview = preview_rows(ranked.len());
    let standing = Standing {
        pitch,
        ranked,
        preview,
    };
    let mut clusters = standing.clusters();
    let mut marks = standing.settle_items(&mut clusters, &stop);
    let mut places = standing.elements(&clusters, &mut marks, &stop);
    if stop.now() {
        return None;
    }

    let shown = |cluster: &DialCluster| -> Vec<Point> {
        let items = cluster.items.iter().take(preview).map(|item| item.at);
        std::iter::once(cluster.chip).chain(items).collect()
    };
    let shown_at: Vec<Point> = clusters.iter().flat_map(shown).collect();
    let (min_x, max_x) = span(shown_at.iter().map(|at| at.x));
    let (top, _) = span(shown_at.iter().map(|at| at.y));
    // Where more are hidden than shown, a line below the last says how many.
    let foot = |(cluster, domain): (&DialCluster, &&DialDomain)| {
        let more = domain.capabilities.len() > preview;
        let last = cluster.items.iter().take(preview).next_back();
        last.map_or(cluster.chip, |item| item.at).y + if more { standing.row() } else { 0.0 }
    };
    let (_, bottom) = span(clusters.iter().zip(&standing.ranked).map(foot));
    let bottom = bottom + pitch / 2.0;
    let project_y = top - standing.row() * 2.0;
    if let Some(project) = graph.project {
        let x = f64::midpoint(min_x, max_x);
        places.push((project, Point { x, y: project_y }));
    }
    let orphans = loose_disc(graph.loose.len(), bottom, pitches);
    places.extend(graph.loose.iter().enumerate().map(|(k, &concept)| {
        let (r, angle) = (pitches.loose_radius(k), number(k) * golden_angle());
        let at = Point {
            x: orphans.centre.x + cos(angle) * r,
            y: orphans.centre.y + sin(angle) * r,
        };
        (concept, at)
    }));
    let extent = Bounds {
        min_x,
        min_y: match graph.project {
            Some(_) => project_y - pitch / 2.0,
            None => top - pitch,
        },
        max_x,
        max_y: orphans.centre.y + orphans.radius,
    };
    Some(Dial {
        preview_rows: preview,
        extent,
        clusters,
        orphans,
        places,
    })
}

/// The disc `count` loose concepts stand on, right below `bottom`.
fn loose_disc(count: usize, bottom: f64, pitches: &DialPitches) -> DialOrphans {
    let radius = if count > 0 {
        pitches.loose_radius(count)
    } else {
        0.0
    };
    DialOrphans {
        centre: Point {
            x: 0.0,
            y: bottom + radius,
        },
        radius,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stop::tests::After;

    /// Thirteen domains, the first of which holds `count` elements in one capability.
    fn heavy(count: u32) -> DialGraph {
        let mut graph = DialGraph::default();
        graph.domains.extend((0..13).map(|concept| DialDomain {
            concept,
            ..DialDomain::default()
        }));
        graph.domains[0].capabilities.push(DialCapability {
            concept: 13,
            elements: (14..14 + count).collect(),
        });
        graph
    }

    #[test]
    fn a_dial_stops_inside_its_one_large_domain() {
        let pitches = DialPitches {
            pitch: 34.0,
            orphan_pitch: 0.5,
            spiral_c: 0.61,
            spiral_k0: 4.5,
        };
        let graph = heavy(400);
        let whole = lay_out_dial(&graph, &pitches, &|| false);
        assert_eq!(whole.map(|dial| dial.places.len()), Some(400));
        let after = After::new(40);
        assert_eq!(lay_out_dial(&graph, &pitches, &|| after.ask()), None);
        assert_eq!(after.calls(), 40);
    }
}
