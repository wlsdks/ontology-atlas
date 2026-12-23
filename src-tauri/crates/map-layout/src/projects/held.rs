//! A folder this session has shown: every concept on the map keeps its place, and only what is new
//! looks for room, past everything any project draws.
//!
//! A new member of a known domain goes to the nearest free place beside it, a new domain of a known
//! project past its own domains and the other projects', and a new project beside them all
//! (`arrange.rs`). Titles are a fixed size on screen, so those already shown may come to lie over
//! one another where the map now shows smaller; opening the folder again clears that.

use std::collections::{HashMap, HashSet};

use super::arrange::{joined, moved};
use super::{
    Ask, Grounds, Loose, ORIGIN, PASSES_MOST, Part, Pass, Piece, Scale, Unseated, in_order,
    settled, shift_cluster, shifted,
};
use crate::cluster::item_reach;
use crate::fit::{Cells, FitFrame, SLOTS_PER_ORPHAN, orphan_slot, title_discs};
use crate::room::{Disc, Keep, Pair, Star, farthest, least_move, leaves_wall_at};
use crate::seed::{golden_angle, hypot};
use crate::stop::Stop;
use crate::{Bounds, Cluster, FlatLayout, LayoutTokens, Pins, Point, direct_item_id};

/// How far over a neighbour a new member may stand before it is moved: a separation ends so near.
const MEMBER_SLACK: f64 = 1.0;
/// Two elements of a fan stand at least this share of their pitch apart.
const ELEMENT_APART: f64 = 0.8;

/// Places tried across the ground round a project for a new domain of it, on each axis.
const TRIED_ACROSS: u32 = 40;
/// The channels a new domain keeps from other projects, widest first, as shares of the usual one:
/// it stands closer to them before it stands apart from its own.
const CHANNEL_SHARES: [f64; 3] = [1.0, 0.6, 0.3];

/// A ground a session showed: where its mark stood, and the pins of its concepts about it.
struct Shown {
    at: Point,
    pins: Pins,
    /// A concept of it is new.
    touched: bool,
}

impl Shown {
    fn holds(&self, id: &str) -> bool {
        self.pins.positions.contains_key(id)
    }

    /// The pins its layout starts from: none when no domain of it was shown, so its first ones stand
    /// as a new project's do.
    fn placed_by(&self, part: &Part<'_>) -> Option<&Pins> {
        let ids = &part.ground.domain_ids;
        (ids.iter().any(|id| self.holds(id))).then_some(&self.pins)
    }
}

fn shown_before(part: &Part<'_>, pins: &Pins) -> Option<Shown> {
    // A member that gained elements comes as a seed, which one project's layout may move.
    let stood = |id: &str| (pins.positions.get(id).or_else(|| pins.seeds.get(id))).copied();
    let at = if let Some(project) = &part.ground.project_id {
        stood(project)?
    } else {
        let stood: Vec<Point> = (part.ground.domain_ids.iter())
            .filter_map(|id| stood(id))
            .collect();
        let count = stood.len() as f64;
        let sum = stood.iter().fold(ORIGIN, |sum, &p| shifted(sum, p));
        (!stood.is_empty()).then(|| Point {
            x: sum.x / count,
            y: sum.y / count,
        })?
    };
    let back = Point { x: -at.x, y: -at.y };
    let positions: HashMap<String, Point> = (part.held.iter())
        .filter_map(|id| Some((id.clone(), shifted(stood(id)?, back))))
        .collect();
    Some(Shown {
        at,
        touched: positions.len() < part.held.len(),
        pins: Pins {
            positions,
            seeds: HashMap::new(),
            compact_titles: pins.compact_titles,
            fitted_at: None,
        },
    })
}

fn grown_by(b: Bounds, by: f64) -> Bounds {
    Bounds {
        min_x: b.min_x - by,
        min_y: b.min_y - by,
        max_x: b.max_x + by,
        max_y: b.max_y + by,
    }
}

/// What is drawn already, in the folder's world: discs, and the boxes of titles and names.
struct Drawn {
    discs: Vec<(Point, f64)>,
    /// The domains, each with the clearance round its centre.
    domains: Vec<(Point, f64)>,
    boxes: Vec<Bounds>,
}

impl Drawn {
    /// The move that takes a member of the domain at `own`, a disc of radius `r` at `from`, to the
    /// nearest place clear of all of it, on the domain's side of every other one where there is such
    /// a place; `None` when it is clear where it is. O(drawn) for a clear one, else see `least_move`.
    fn nearest_clear(&self, own: Point, from: Point, r: f64, stop: &Stop<'_>) -> Option<Point> {
        let leaves = |r: f64, along: Point, gone: f64| {
            let pairs = (self.discs.iter().chain(&self.domains)).map(|&(to, other)| Pair {
                from,
                to,
                keep: r + other,
            });
            let stands = Bounds {
                min_x: from.x - r,
                min_y: from.y - r,
                max_x: from.x + r,
                max_y: from.y + r,
            };
            (self.boxes.iter())
                .filter_map(|&b| leaves_wall_at(stands, b, along, gone))
                .chain(farthest(pairs, along, gone))
                .reduce(f64::max)
        };
        let crosses = |along: Point, gone: f64| {
            let at = Point {
                x: from.x + along.x * gone,
                y: from.y + along.y * gone,
            };
            (self.domains.iter())
                .filter_map(|&(other, _)| crosses_at(own, other, at, along))
                .map(|on| gone + on)
                .reduce(f64::max)
        };
        let still = Point { x: 1.0, y: 0.0 };
        leaves(r - MEMBER_SLACK, still, 0.0)?;
        let beside_own = |along, gone| {
            let past = [leaves(r, along, gone), crosses(along, gone)];
            past.into_iter().flatten().reduce(f64::max)
        };
        least_move(beside_own, stop)
            .or_else(|| least_move(|along, gone| leaves(r, along, gone), stop))
    }
}

/// How much farther `at` must go along `along` to be as near to `own` as to `other`: endless when
/// that way leads off, `None` when it is nearer already. O(1).
fn crosses_at(own: Point, other: Point, at: Point, along: Point) -> Option<f64> {
    let to = Point {
        x: other.x - own.x,
        y: other.y - own.y,
    };
    let middle = Point {
        x: f64::midpoint(own.x, other.x),
        y: f64::midpoint(own.y, other.y),
    };
    let over = (at.x - middle.x) * to.x + (at.y - middle.y) * to.y;
    let back = -(along.x * to.x + along.y * to.y);
    // Rounding of a place just on the line.
    let nearer = over <= 1e-6 * hypot(to.x, to.y);
    (!nearer).then(|| {
        if back > 0.0 {
            over / back
        } else {
            f64::INFINITY
        }
    })
}

fn shift_item(layout: &mut FlatLayout, id: &str, element_ids: &[String], by: Point) {
    let own: HashSet<&str> = std::iter::once(id)
        .chain(element_ids.iter().map(String::as_str))
        .collect();
    for (id, at) in layout.positions.iter_mut().chain(&mut layout.item_at) {
        if own.contains(id.as_str()) {
            *at = shifted(*at, by);
        }
    }
}

/// Puts the elements that were shown back where they stood round a member that kept its place, and
/// each new one in the first free slot of the fan. O(elements + new · slots · elements of its item).
fn hold_elements(layout: &mut FlatLayout, shown: &Shown, tokens: &LayoutTokens) {
    let item_at: HashMap<&str, Point> = (layout.item_at.iter())
        .map(|(id, at)| (id.as_str(), *at))
        .collect();
    let mut to: HashMap<String, Point> = HashMap::new();
    for item in layout.clusters.iter().flat_map(|c| &c.items) {
        let (Some(&at), true) = (item_at.get(item.id.as_str()), shown.holds(&item.id)) else {
            continue;
        };
        let stood = |id: &String| shown.pins.positions.get(id).copied();
        let mut held: Vec<Point> = item.element_ids.iter().filter_map(stood).collect();
        if held.is_empty() {
            continue;
        }
        let count = item.element_ids.len() as f64;
        let room = item_reach(item, tokens).max(tokens.element_hole);
        let hole = tokens.element_hole;
        let area = (room * room - hole * hole) / count;
        let apart = tokens.element_pitch * ELEMENT_APART;
        let mut slots = (0_u32..).map(|j| {
            let j = f64::from(j);
            let r = libm::sqrt(hole * hole + area * (j + 0.5));
            Point {
                x: at.x + libm::cos(j * golden_angle()) * r,
                y: at.y + libm::sin(j * golden_angle()) * r,
            }
        });
        for id in &item.element_ids {
            let place = stood(id).or_else(|| {
                let tried = held.len() * SLOTS_PER_ORPHAN;
                let free =
                    |at: &Point| (held.iter()).all(|p| hypot(p.x - at.x, p.y - at.y) >= apart);
                let place = slots.by_ref().take(tried).find(free)?;
                held.push(place);
                Some(place)
            });
            to.extend(place.map(|place| (id.clone(), place)));
        }
    }
    for (id, at) in &mut layout.positions {
        if let Some(place) = to.get(id) {
            *at = *place;
        }
    }
}

/// A project of the folder that was shown, and its place among the grounds.
struct Kept<'a> {
    k: usize,
    part: &'a Part<'a>,
    shown: Shown,
}

/// What `make_room` reads beside the grounds.
#[derive(Clone, Copy)]
struct Beside<'a> {
    kept: &'a [Kept<'a>],
    loose: &'a Loose,
    frame: FitFrame<'a>,
    scale: Scale,
}

impl Beside<'_> {
    /// Moves what is new in `layouts`, one for each project kept, off everything that was shown and
    /// off one another. O(concepts) when all of it stands clear; else a new member costs what
    /// `nearest_clear` does and a new domain what `Home::nearest` does.
    fn make_room(&self, grounds: &Grounds<'_>, layouts: &mut [FlatLayout]) {
        for (one, layout) in self.kept.iter().zip(&mut *layouts) {
            hold_elements(layout, &one.shown, grounds.input.tokens);
        }
        if !self.kept.iter().any(|one| one.shown.touched) {
            return;
        }
        self.settle_members(grounds, layouts);
        self.settle_domains(grounds, layouts);
    }

    fn mark(&self, one: &Kept<'_>) -> Option<Bounds> {
        let mark = Grounds::mark(one.part, self.frame)?;
        Some(Bounds {
            min_x: -mark.half_width_px * self.scale.names,
            max_x: mark.half_width_px * self.scale.names,
            min_y: mark.top_px * self.scale.names,
            max_y: mark.bottom_px * self.scale.names,
        })
    }

    fn drawn(&self, grounds: &Grounds<'_>, layouts: &[FlatLayout]) -> Drawn {
        let tokens = grounds.input.tokens;
        let mut drawn = Drawn {
            discs: (self.loose.values())
                .map(|&at| (at, tokens.orphan_pitch / 2.0))
                .collect(),
            domains: Vec::new(),
            boxes: Vec::new(),
        };
        for (one, layout) in self.kept.iter().zip(layouts) {
            let at = one.shown.at;
            drawn.boxes.extend(self.mark(one).map(|b| moved(b, at)));
            let held = layout
                .clusters
                .iter()
                .filter(|c| one.shown.holds(&c.domain_id));
            for cluster in held.clone() {
                let title = grounds.title_box(self.frame, &cluster.domain_id, self.scale.members);
                let stands = shifted(cluster.centre, at);
                let r = tokens.domain_clearance.max(title.min_y);
                drawn.domains.push((stands, r));
                drawn.boxes.push(moved(title, stands));
            }
            let reach: HashMap<&str, f64> = (layout.clusters.iter())
                .flat_map(|c| &c.items)
                .filter(|item| one.shown.holds(&item.id))
                .map(|item| (item.id.as_str(), item_reach(item, tokens)))
                .collect();
            drawn
                .discs
                .extend(layout.item_at.iter().filter_map(|(id, p)| {
                    let r = reach.get(id.as_str())?;
                    Some((shifted(*p, at), r + tokens.cap_spacing / 2.0))
                }));
        }
        drawn
    }

    /// Sends each new member of a domain that was shown to the nearest free place.
    fn settle_members(&self, grounds: &Grounds<'_>, layouts: &mut [FlatLayout]) {
        let tokens = grounds.input.tokens;
        let mut drawn = self.drawn(grounds, layouts);
        for (one, layout) in self.kept.iter().zip(layouts) {
            if !one.shown.touched {
                continue;
            }
            let at: HashMap<String, Point> = layout.item_at.iter().cloned().collect();
            let new: Vec<(usize, crate::Item)> = (layout.clusters.iter().enumerate())
                .filter(|(_, c)| one.shown.holds(&c.domain_id))
                .flat_map(|(n, c)| c.items.iter().map(move |item| (n, item.clone())))
                .filter(|(_, item)| !one.shown.holds(&item.id))
                .collect();
            for (n, item) in new {
                if grounds.stop.now() {
                    return;
                }
                let centre = layout.clusters.get(n).map(|c| c.centre);
                let (Some(&stands), Some(centre)) = (at.get(&item.id), centre) else {
                    continue;
                };
                let own = shifted(centre, one.shown.at);
                let from = shifted(stands, one.shown.at);
                let reach = item_reach(&item, tokens);
                let clear = self.frame.cap_disc_px * self.scale.members;
                let r = (reach + tokens.cap_spacing / 2.0).max(clear);
                let by = drawn
                    .nearest_clear(own, from, r, grounds.stop)
                    .unwrap_or(ORIGIN);
                drawn.discs.push((shifted(from, by), r));
                if by != ORIGIN {
                    shift_item(layout, &item.id, &item.element_ids, by);
                    let to = shifted(stands, by);
                    if let Some(cluster) = layout.clusters.get_mut(n) {
                        let far = hypot(to.x - cluster.centre.x, to.y - cluster.centre.y);
                        cluster.footprint = cluster.footprint.max(far + reach);
                    }
                }
            }
        }
    }

    fn star(
        &self,
        grounds: &Grounds<'_>,
        one: &Kept<'_>,
        cluster: &Cluster,
        at: &HashMap<&str, Point>,
    ) -> Star {
        let tokens = grounds.input.tokens;
        let centre = cluster.centre;
        let members = (cluster.items.iter())
            .filter_map(|item| {
                let p = at.get(item.id.as_str())?;
                Some(Disc {
                    offset: Point {
                        x: p.x - centre.x,
                        y: p.y - centre.y,
                    },
                    r: item_reach(item, tokens),
                })
            })
            .collect();
        let title = grounds.title_box(self.frame, &cluster.domain_id, self.scale.names);
        let settled = one.shown.holds(&cluster.domain_id);
        Star::new(centre, settled, members, title_discs(&title), tokens)
    }

    /// Sends each new domain of a project that was shown to a clear place among its own project's:
    /// where its forces put it, else the nearest there is.
    fn settle_domains(&self, grounds: &Grounds<'_>, layouts: &mut [FlatLayout]) {
        let new = |one: &Kept<'_>, c: &Cluster| !one.shown.holds(&c.domain_id);
        let grew =
            |(one, layout): (&Kept<'_>, &FlatLayout)| layout.clusters.iter().any(|c| new(one, c));
        if !self.kept.iter().zip(&*layouts).any(grew) {
            return;
        }
        let mut stands: Vec<Stands> = (self.kept.iter().zip(&*layouts))
            .map(|(one, layout)| {
                let mut stands = Stands::default();
                if let Some(mark) = self.mark(one) {
                    stands.boxes.push(moved(mark, one.shown.at));
                    stands.marks.push(one.shown.at);
                }
                self.stand(grounds, one, layout, |c| !new(one, c), &mut stands);
                stands
            })
            .collect();
        for (n, (one, layout)) in self.kept.iter().zip(layouts).enumerate() {
            if grounds.stop.now() {
                return;
            }
            if !grew((one, layout)) {
                continue;
            }
            self.settle_new(grounds, one, layout, (n, &stands));
            if let Some(own) = stands.get_mut(n) {
                self.stand(grounds, one, layout, |c| new(one, c), own);
            }
        }
    }

    /// Adds what the domains `of` names draw to `stands`, in the folder's world.
    fn stand(
        &self,
        grounds: &Grounds<'_>,
        one: &Kept<'_>,
        layout: &FlatLayout,
        of: impl Fn(&Cluster) -> bool,
        stands: &mut Stands,
    ) {
        let item_at = places_of(layout);
        for cluster in layout.clusters.iter().filter(|c| of(c)) {
            let boxes = grounds.boxes_of(cluster, &item_at, self.frame, self.scale.names);
            stands.boxes.extend(
                boxes
                    .into_iter()
                    .reduce(joined)
                    .map(|b| moved(b, one.shown.at)),
            );
            stands.marks.push(shifted(cluster.centre, one.shown.at));
        }
    }

    /// `settle_domains` for the project `one`, whose place among all of `stands` is `n`.
    fn settle_new(
        &self,
        grounds: &Grounds<'_>,
        one: &Kept<'_>,
        layout: &mut FlatLayout,
        (n, stands): (usize, &[Stands]),
    ) {
        let tokens = grounds.input.tokens;
        let scale = self.scale.names;
        let at = one.shown.at;
        let back = Point { x: -at.x, y: -at.y };
        let others = || (stands.iter().enumerate()).filter(|&(other, _)| other != n);
        let boxes: Vec<Bounds> = (others().flat_map(|(_, s)| &s.boxes))
            .map(|&b| moved(b, back))
            .collect();
        let their_marks: Vec<Point> = (others().flat_map(|(_, s)| &s.marks))
            .map(|&p| shifted(p, back))
            .collect();
        let mut own: Vec<Point> = (stands.get(n).into_iter().flat_map(|s| &s.marks))
            .map(|&p| shifted(p, back))
            .collect();
        let loose = grounds.loose_box(self.loose).map(|b| moved(b, back));
        let channel = grounds.room(scale).channel;
        let walls = CHANNEL_SHARES.map(|share| -> Vec<Bounds> {
            (boxes.iter().map(|&b| grown_by(b, channel * share)))
                .chain(loose)
                .collect()
        });
        let hub = Grounds::mark(one.part, self.frame).map(|mark| {
            let above = self.frame.hub_px.max(-mark.top_px) * scale;
            tokens.hub_clearance.max(above)
        });
        let keeps = walls.each_ref().map(|walls| Keep { hub, walls });
        let [widest, ..] = keeps;
        let mut stars: Vec<Star> = {
            let item_at = places_of(layout);
            let star = |c: &Cluster| self.star(grounds, one, c, &item_at);
            layout.clusters.iter().map(star).collect()
        };
        for k in 0..stars.len() {
            let Some(star) = stars.get(k).filter(|star| !star.settled) else {
                continue;
            };
            if grounds.stop.now() {
                return;
            }
            let from = star.centre;
            let home = Home {
                own: &own,
                others: &their_marks,
            };
            let there = home.away(from).is_some() && star.is_bare(&stars, widest, tokens);
            let to = if there {
                from
            } else {
                (keeps.into_iter())
                    .find_map(|keep| home.nearest(star, &stars, keep, tokens, grounds.stop))
                    // Shut in on every side: past the others, by the least way.
                    .or_else(|| {
                        let by = star.least_clear(&stars, widest, tokens, grounds.stop)?;
                        Some(shifted(from, by))
                    })
                    .unwrap_or(from)
            };
            if let Some(star) = stars.get_mut(k) {
                star.centre = to;
                star.settled = true;
            }
            own.push(to);
            if to != from {
                let by = Point {
                    x: to.x - from.x,
                    y: to.y - from.y,
                };
                shift_cluster(layout, k, by);
            }
        }
    }
}

/// What a project draws, in the folder's world: a box for its mark and one for each domain, since
/// one box round all of it would also take the empty ground between a domain sent far out and the
/// others; and where those marks are.
#[derive(Default)]
struct Stands {
    boxes: Vec<Bounds>,
    marks: Vec<Point>,
}

/// Where a project's new domain may stand among its own: the marks of the project, and those of
/// every other one, about the project's mark.
struct Home<'a> {
    own: &'a [Point],
    others: &'a [Point],
}

impl Home<'_> {
    /// How far `at` is from the nearest of its own marks, `None` when another project's is nearer.
    fn away(&self, at: Point) -> Option<f64> {
        let least = |marks: &[Point]| {
            let far = marks.iter().map(|p| hypot(p.x - at.x, p.y - at.y));
            far.fold(f64::INFINITY, f64::min)
        };
        let away = least(self.own);
        (away <= least(self.others)).then_some(away)
    }

    /// The clear place nearest to one of its own marks, of a grid over the ground round them.
    /// O(walls + `TRIED_ACROSS`² · (marks near it + `is_clear_at`)), asking `stop` once a column.
    fn nearest(
        &self,
        star: &Star,
        stars: &[Star],
        keep: Keep<'_>,
        tokens: &LayoutTokens,
        stop: &Stop<'_>,
    ) -> Option<Point> {
        let round = |p: &Point| Bounds {
            min_x: p.x,
            min_y: p.y,
            max_x: p.x,
            max_y: p.y,
        };
        let of = star.stands();
        let size = (of.max_x - of.min_x).max(of.max_y - of.min_y);
        let over = grown_by(self.own.iter().map(round).reduce(joined)?, 2.0 * size);
        // Only what is near can be in the way or be the nearest.
        let near = grown_by(over, 2.0 * size);
        let reaches = |b: &Bounds| {
            b.min_x < near.max_x
                && b.max_x > near.min_x
                && b.min_y < near.max_y
                && b.max_y > near.min_y
        };
        let walls: Vec<Bounds> = keep.walls.iter().copied().filter(reaches).collect();
        let keep = Keep {
            walls: &walls,
            ..keep
        };
        let others: Vec<Point> = (self.others.iter().copied())
            .filter(|p| reaches(&round(p)))
            .collect();
        let home = Home {
            own: self.own,
            others: &others,
        };
        let part_way = |from: f64, to: f64, k: u32| {
            from + (to - from) * f64::from(k) / f64::from(TRIED_ACROSS - 1)
        };
        let mut best: Option<(f64, Point)> = None;
        for column in 0..TRIED_ACROSS {
            if stop.now() {
                return None;
            }
            for row in 0..TRIED_ACROSS {
                let at = Point {
                    x: part_way(over.min_x, over.max_x, column),
                    y: part_way(over.min_y, over.max_y, row),
                };
                let Some(away) = home.away(at) else { continue };
                if best.is_none_or(|(least, _)| away < least)
                    && star.is_clear_at(at, stars, keep, tokens)
                {
                    best = Some((away, at));
                }
            }
        }
        best.map(|(_, at)| at)
    }
}

/// Each item's place in a ground's picture, by id.
pub(super) fn places_of(layout: &FlatLayout) -> HashMap<&str, Point> {
    let at = layout.item_at.iter().map(|(id, at)| (id.as_str(), *at));
    at.collect()
}

/// Where the concepts in no domain stand: those in `loose` where they are, each other one in the
/// first free slot round them that is clear of `taken`. `None` when none was shown.
/// O(ids + new · slots · taken).
pub(super) fn beside_the_loose(
    ids: &[String],
    loose: &Loose,
    taken: &[(Point, f64)],
    pitch: f64,
    stop: &Stop<'_>,
) -> Option<Vec<Point>> {
    let held: Vec<Point> = ids.iter().filter_map(|id| loose.get(id).copied()).collect();
    let count = held.len() as f64;
    let sum = held.iter().fold(ORIGIN, |sum, &p| shifted(sum, p));
    let centre = (!held.is_empty()).then(|| Point {
        x: sum.x / count,
        y: sum.y / count,
    })?;
    let mut cells = Cells::new(pitch);
    for at in held {
        cells.hold(at);
    }
    let clear =
        |at: Point| (taken.iter()).all(|(p, r)| hypot(p.x - at.x, p.y - at.y) >= r + pitch / 2.0);
    let far = taken.iter().fold(0.0_f64, |far, (p, r)| {
        far.max(hypot(p.x - centre.x, p.y - centre.y) + r)
    });
    let around = (0..ids.len() * SLOTS_PER_ORPHAN).map(|k| orphan_slot(centre, k, pitch));
    let past = Point {
        x: centre.x + far + pitch * (1.0 + (ids.len() as f64).sqrt()) * 2.0,
        y: centre.y,
    };
    // Past everything; as many again, since a place too far out to step from is never free.
    let outside = (0..ids.len() * SLOTS_PER_ORPHAN).map(|k| orphan_slot(past, k, pitch));
    let mut slots = around.chain(outside);
    (ids.iter())
        .map(|id| {
            if let Some(&at) = loose.get(id) {
                return Some(at);
            }
            if stop.now() {
                return None;
            }
            let place = (slots.find(|&at| cells.free(at) && clear(at))).unwrap_or(past);
            cells.hold(place);
            Some(place)
        })
        .collect()
}

/// Every project this session showed stays with all it held, and those it did not show go beside
/// them. `None` when it showed none of them.
pub(super) fn as_shown(grounds: &Grounds<'_>, pins: &Pins, frame: FitFrame<'_>) -> Option<Pass> {
    let count = grounds.parts.len();
    let mut new: Vec<usize> = Vec::new();
    let mut kept: Vec<Kept<'_>> = Vec::with_capacity(count);
    for (k, part) in grounds.parts.iter().enumerate() {
        match shown_before(part, pins) {
            Some(shown) => kept.push(Kept { k, part, shown }),
            None => new.push(k),
        }
    }
    if kept.is_empty() {
        return None;
    }
    let mut bases = grounds.bases(
        &(kept.iter())
            .map(|one| (one.part, one.shown.placed_by(one.part), 1.0))
            .collect::<Vec<_>>(),
    )?;
    for basis in &mut bases {
        basis.shown_stay = true;
    }
    let asks: Vec<Ask<'_>> = (kept.iter().zip(&bases))
        .map(|(one, basis)| Ask {
            part: one.part,
            basis,
            pins: one.shown.placed_by(one.part),
        })
        .collect();
    let mut others = Unseated::new(grounds, &new, frame);
    others.open_shapes();
    let orphans: HashSet<&String> = grounds.input.model.orphan_ids.iter().collect();
    let loose: Loose = (pins.positions.iter())
        .filter(|(id, _)| orphans.contains(id))
        .map(|(id, &at)| (id.clone(), at))
        .collect();
    let loose_box = grounds.loose_box(&loose);
    let area = grounds.input.frame.and_then(|f| f.area_px);
    let same_area = pins.fitted_at.is_some_and(|fitted| {
        fitted.area_width_px == area.map(|a| a.width)
            && fitted.area_height_px == area.map(|a| a.height)
    });
    // Every place is known at the scale it was fitted at, so one pass draws the same picture.
    let passes = if same_area { 1 } else { PASSES_MOST };
    let scale = pins.fitted_at.map_or(1.0, |fitted| fitted.world_per_px);
    settled(scale, passes, |s| {
        let mut layouts = grounds.lay_out(&asks, frame, s)?;
        let beside = Beside {
            kept: &kept,
            loose: &loose,
            frame,
            scale: s,
        };
        beside.make_room(grounds, &mut layouts);
        let mut pieces: Vec<(usize, Piece, Point)> = (kept.iter().zip(layouts))
            .map(|(one, layout)| {
                let piece = grounds.piece(one.part, layout, frame, s.names);
                (one.k, piece, one.shown.at)
            })
            .collect();
        let standing: Vec<Bounds> = (pieces.iter())
            .map(|(_, piece, at)| moved(piece.ground, *at))
            .chain(loose_box)
            .collect();
        let marks: Vec<Point> = kept.iter().map(|one| one.shown.at).collect();
        let made = others.pieces(s)?;
        let arranged = others.arranged(&made, &standing, &marks, grounds.room(s.names))?;
        pieces.extend(others.taken(made, arranged)?);
        Some(grounds.joined_up(in_order(count, pieces)?, &loose, frame, s))
    })
}

/// Every id a pin can hold in a domain: itself, its items and their elements. O(them).
pub(super) fn domain_ids(domain: &crate::Domain) -> impl Iterator<Item = String> {
    let direct = (!domain.direct_element_ids.is_empty()).then(|| direct_item_id(&domain.id));
    std::iter::once(domain.id.clone())
        .chain(direct)
        .chain(domain.capability_ids.iter().cloned())
        .chain(domain.direct_element_ids.iter().cloned())
}
