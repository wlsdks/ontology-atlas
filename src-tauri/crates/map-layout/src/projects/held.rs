//! A folder this session has shown: every concept on the map keeps its place, and only what is new
//! looks for room, past everything any project draws.
//!
//! A new member of a known domain goes to the nearest free place beside it, a new domain of a known
//! project past its own domains and the other projects', and a new project beside them all
//! (`arrange.rs`). Titles are a fixed size on screen, so those already shown may come to lie over
//! one another where the map now shows smaller; opening the folder again clears that.

use std::collections::{HashMap, HashSet};

use super::arrange::{joined, moved};
use super::stood::{MARK_AIR_PX, stood};
use super::walls::Walls;
use super::{
    Ask, Grounds, Loose, ORIGIN, Part, Pass, Piece, SCALE_MARGIN, Scale, Unseated, in_order,
    shift_cluster, shifted,
};
use crate::cluster::item_reach;
use crate::fit::{Cells, FitFrame, SLOTS_PER_ORPHAN, aspect_of, orphan_slot, title_discs};
use crate::room::{Disc, Pair, Star, farthest, least_move, leaves_wall_at};
use crate::seed::{golden_angle, hypot};
use crate::stop::Stop;
use crate::{Bounds, Cluster, FlatLayout, LayoutTokens, Pins, Point, direct_item_id};

/// How far over a neighbour a new member may stand before it is moved: a separation ends so near.
pub(super) const MEMBER_SLACK: f64 = 1.0;
/// Two elements of a fan stand at least this share of their pitch apart.
pub(super) const ELEMENT_APART: f64 = 0.8;

/// Layouts more a save takes at most until a mark over domains already here stands clear at the scale
/// its map shows: each reads the scale the one before showed.
const MARK_PASSES: usize = 4;
/// Places tried across the ground round a project for a new domain of it, on each axis.
const TRIED_ACROSS: usize = 40;
/// The channels a new domain keeps from other projects, widest first, as shares of the usual one:
/// it stands closer to them before it stands apart from its own.
const CHANNEL_SHARES: [f64; 3] = [1.0, 0.6, 0.3];
/// Side of the cells what the projects draw is filed by, in channels.
const STANDS_CELL: f64 = 3.0;

/// A ground a session showed: where its mark stood, and the pins of its concepts about it.
struct Shown {
    at: Point,
    pins: Pins,
    /// Its domains laid out again about where they stood, which may move as a whole to have room.
    settling: HashSet<String>,
    /// A concept of it is new.
    touched: bool,
}

impl Shown {
    fn holds(&self, id: &str) -> bool {
        self.pins.positions.contains_key(id)
    }

    /// Whether the domain `id` stands where it was shown, whatever comes.
    fn stays(&self, id: &str) -> bool {
        self.holds(id) && !self.settling.contains(id)
    }

    /// The pins its layout starts from: none when no domain of it was shown, so its first ones stand
    /// as a new project's do.
    fn placed_by(&self, part: &Part<'_>) -> Option<&Pins> {
        let ids = &part.ground.domain_ids;
        (ids.iter().any(|id| self.holds(id))).then_some(&self.pins)
    }
}

/// `asked` are the pins as they came: a domain both pinned and a seed in them is settling.
fn shown_before(part: &Part<'_>, pins: &Pins, asked: Option<&Pins>) -> Option<Shown> {
    let stood = |id: &str| pins.positions.get(id).copied();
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
        settling: (part.ground.domain_ids.iter())
            .filter(|&id| {
                asked.is_some_and(|p| p.seeds.contains_key(id) && p.positions.contains_key(id))
            })
            .cloned()
            .collect(),
        touched: positions.len() < part.held.len(),
        pins: Pins {
            positions,
            seeds: HashMap::new(),
            compact_titles: pins.compact_titles,
            ..Pins::default()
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
    /// The names drawn beside the marks, which a new member stays off while there is other room.
    names: Vec<Bounds>,
}

impl Drawn {
    /// The move that takes a member of the domain at `own`, a disc of radius `r` at `from`, to the
    /// nearest place clear of all of it, on the domain's side of every other one where there is such
    /// a place; `None` when it is clear where it is. O(drawn) for a clear one, else see `least_move`.
    fn nearest_clear(
        &self,
        own: Point,
        from: Point,
        r: f64,
        names: &[Bounds],
        stop: &Stop<'_>,
    ) -> Option<Point> {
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
            (self.boxes.iter().chain(names))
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
    /// World units per px the map shows, as far as what stood before tells: a project's disc is drawn at that size,
    /// so in a large folder it covers more than the room its name is given.
    shown: f64,
    names: &'a [Bounds],
}

impl Beside<'_> {
    /// How far a disc of `px` stands from the mark of `one` to be drawn clear of it, `None` where
    /// the frame gives the mark no size of its own.
    fn off_mark(&self, one: &Kept<'_>, px: f64) -> Option<f64> {
        let project = one.part.ground.project_id.as_ref()?;
        let mark = self.frame.titles?.get(project)?;
        Some((mark.bottom_px + px + MARK_AIR_PX) * self.shown)
    }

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

    /// The shown domains `make_room` left crowded: a member that is new, or gained elements, stands
    /// over another member or a title, or nearer another domain than its own.
    /// O(such members · (items + domains)).
    fn crowded(&self, grounds: &Grounds<'_>, layouts: &[FlatLayout]) -> Vec<String> {
        let tokens = grounds.input.tokens;
        let mut members: Vec<(&str, &crate::Item, Point, f64)> = Vec::new();
        let mut centres: Vec<(&str, Point)> = Vec::new();
        let mut grown: Vec<usize> = Vec::new();
        for (one, layout) in self.kept.iter().zip(layouts) {
            let at = places_of(layout);
            for cluster in &layout.clusters {
                centres.push((&cluster.domain_id, shifted(cluster.centre, one.shown.at)));
                for item in &cluster.items {
                    let Some(&stands) = at.get(item.id.as_str()) else {
                        continue;
                    };
                    let kept = one.shown.holds(&item.id)
                        && item.element_ids.iter().all(|id| one.shown.holds(id));
                    if !kept && one.shown.holds(&cluster.domain_id) {
                        grown.push(members.len());
                    }
                    let stands = shifted(stands, one.shown.at);
                    members.push((&cluster.domain_id, item, stands, item_reach(item, tokens)));
                }
            }
        }
        let away = |a: Point, b: Point| hypot(a.x - b.x, a.y - b.y);
        let titles: Vec<Bounds> = (centres.iter())
            .map(|&(id, at)| moved(grounds.title_box(self.frame, id, self.scale.names), at))
            .collect();
        let mut out: Vec<String> = Vec::new();
        for &(domain, item, at, r) in grown.iter().filter_map(|&k| members.get(k)) {
            if out.iter().any(|id| id == domain) {
                continue;
            }
            let own = centres.iter().find(|(id, _)| *id == domain);
            let near = own.map_or(f64::INFINITY, |&(_, centre)| away(at, centre));
            let over_member = (members.iter()).any(|&(_, other, to, reach)| {
                other.id != item.id && away(at, to) < r + reach - MEMBER_SLACK
            });
            if over_member
                || titles
                    .iter()
                    .any(|title| over_box(at, r - MEMBER_SLACK, title))
                || centres
                    .iter()
                    .any(|&(_, other)| away(at, other) < near - MEMBER_SLACK)
            {
                out.push(domain.to_string());
            }
        }
        out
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
            names: self.names.to_vec(),
        };
        for (one, layout) in self.kept.iter().zip(layouts) {
            let at = one.shown.at;
            drawn.boxes.extend(self.mark(one).map(|b| moved(b, at)));
            let off = self.off_mark(one, self.frame.cap_disc_px);
            drawn.discs.extend(off.map(|r| (at, r)));
            let held = layout
                .clusters
                .iter()
                .filter(|c| one.shown.stays(&c.domain_id));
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
                .filter(|(_, c)| one.shown.stays(&c.domain_id))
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
                let ground = layout.clusters.get(n).map_or(0.0, |c| c.footprint) + 2.0 * r;
                let clear_of = |names| drawn.nearest_clear(own, from, r, names, grounds.stop);
                let inside =
                    |by: &Point| hypot(from.x + by.x - own.x, from.y + by.y - own.y) <= ground;
                let by = clear_of(&drawn.names)
                    .filter(inside)
                    .or_else(|| clear_of(&[]))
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
        let settled = one.shown.stays(&cluster.domain_id);
        Star::new(centre, settled, members, title_discs(&title), tokens)
    }

    /// Sends each new domain of a project that was shown to a clear place among its own project's:
    /// where its forces put it, else the nearest there is. A settling one goes the least way.
    fn settle_domains(&self, grounds: &Grounds<'_>, layouts: &mut [FlatLayout]) {
        let new = |one: &Kept<'_>, c: &Cluster| !one.shown.stays(&c.domain_id);
        let grew =
            |(one, layout): (&Kept<'_>, &FlatLayout)| layout.clusters.iter().any(|c| new(one, c));
        if !self.kept.iter().zip(&*layouts).any(grew) {
            return;
        }
        let mut stands = Stands::new(grounds.room(self.scale.names).channel, self.kept.len());
        for (n, (one, layout)) in self.kept.iter().zip(&*layouts).enumerate() {
            if let Some(mark) = self.mark(one) {
                stands.put(n, moved(mark, one.shown.at), one.shown.at);
            }
            self.stand(grounds, (n, one), layout, |c| !new(one, c), &mut stands);
        }
        for (n, (one, layout)) in self.kept.iter().zip(layouts).enumerate() {
            if grounds.stop.now() {
                return;
            }
            if !grew((one, layout)) {
                continue;
            }
            self.settle_new(grounds, (n, one), layout, &stands);
            self.stand(grounds, (n, one), layout, |c| new(one, c), &mut stands);
        }
    }

    /// Adds what the domains `of` names draw to `stands`, in the folder's world.
    fn stand(
        &self,
        grounds: &Grounds<'_>,
        (n, one): (usize, &Kept<'_>),
        layout: &FlatLayout,
        of: impl Fn(&Cluster) -> bool,
        stands: &mut Stands,
    ) {
        let item_at = places_of(layout);
        for cluster in layout.clusters.iter().filter(|c| of(c)) {
            let boxes = grounds.boxes_of(cluster, &item_at, self.frame, self.scale.names);
            if let Some(whole) = boxes.into_iter().reduce(joined) {
                let at = shifted(cluster.centre, one.shown.at);
                stands.put(n, moved(whole, one.shown.at), at);
            }
        }
    }

    /// `settle_domains` for the project `one`, the `n`th of those kept. O(new domains · what stands
    /// near them and `Home::nearest`), and all that stands for one shut in on every side.
    fn settle_new(
        &self,
        grounds: &Grounds<'_>,
        (n, one): (usize, &Kept<'_>),
        layout: &mut FlatLayout,
        stands: &Stands,
    ) {
        let tokens = grounds.input.tokens;
        let scale = self.scale.names;
        let at = one.shown.at;
        let back = Point { x: -at.x, y: -at.y };
        let mut own: Vec<Point> = (stands.own.get(n).into_iter().flatten())
            .map(|&p| shifted(p, back))
            .collect();
        let loose = grounds.loose_box(self.loose).map(|b| moved(b, back));
        let channel = grounds.room(scale).channel;
        let mark = Grounds::mark(one.part, self.frame);
        let off = mark.and_then(|mark| self.off_mark(one, mark.bottom_px));
        let off = off.unwrap_or(0.0);
        let hub = mark.map(|mark| {
            let above = self.frame.hub_px.max(-mark.top_px) * scale;
            // A star keeps its own clearance from the hub too.
            (tokens.hub_clearance.max(above)).max(off - tokens.domain_clearance)
        });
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
                stands,
                n,
                at,
                loose,
                hub,
                aspect: aspect_of(Some(grounds.area), tokens),
            };
            let there = hypot(from.x, from.y) >= off
                && !home.another_is_nearer(from, least_away(&own, from))
                && !home.on_walls(star.stands(), channel)
                && star.is_bare(&stars, hub, tokens);
            let to = if there {
                from
            } else {
                let nearest = || home.nearest(star, &stars, channel, tokens, grounds.stop);
                let past_all = || {
                    let walls = |along, gone| home.leaves_walls(star, channel, along, gone);
                    let by = star.least_clear(&stars, hub, walls, tokens, grounds.stop)?;
                    Some(shifted(from, by))
                };
                let settling = (layout.clusters.get(k))
                    .is_some_and(|c| one.shown.settling.contains(&c.domain_id));
                // A new domain shut in on every side goes past the others too.
                let to = if settling {
                    past_all().or_else(nearest)
                } else {
                    nearest().or_else(past_all)
                };
                to.unwrap_or(from)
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

fn over_box(at: Point, r: f64, b: &Bounds) -> bool {
    // Not `clamp`, which panics on the box of a place that is no number.
    let x = at.x - at.x.max(b.min_x).min(b.max_x);
    let y = at.y - at.y.max(b.min_y).min(b.max_y);
    hypot(x, y) < r
}

/// Half the side of the box a mark is filed as.
const MARK_HALF: f64 = 0.5;
/// Rounding two boxes that stand exactly a channel apart may be out by.
const TOUCHES: f64 = 1e-6;

pub(super) fn point_box(p: Point) -> Bounds {
    Bounds {
        min_x: p.x,
        min_y: p.y,
        max_x: p.x,
        max_y: p.y,
    }
}

fn least_away(marks: &[Point], at: Point) -> f64 {
    let far = marks.iter().map(|p| hypot(p.x - at.x, p.y - at.y));
    far.fold(f64::INFINITY, f64::min)
}

/// What the projects draw, in the folder's world, each under its place among them: a box for a mark
/// and one for each domain, since one box round all of a project would also take the empty ground
/// between a domain sent far out and the others; and where those marks are.
struct Stands {
    boxes: Walls,
    marks: Walls,
    /// Each project's own marks.
    own: Vec<Vec<Point>>,
}

impl Stands {
    fn new(channel: f64, projects: usize) -> Self {
        let cell = (channel * STANDS_CELL).max(1.0);
        Self {
            boxes: Walls::new(cell),
            marks: Walls::new(cell),
            own: vec![Vec::new(); projects],
        }
    }

    fn put(&mut self, n: usize, draws: Bounds, mark: Point) {
        self.boxes.file(n, draws);
        self.marks.file(n, grown_by(point_box(mark), MARK_HALF));
        if let Some(own) = self.own.get_mut(n) {
            own.push(mark);
        }
    }
}

/// Where a project's new domain may stand among its own, about the project's mark.
struct Home<'a> {
    /// The marks of the project.
    own: &'a [Point],
    stands: &'a Stands,
    /// The project's place in `stands`, and its mark's in the folder's world.
    n: usize,
    at: Point,
    loose: Option<Bounds>,
    hub: Option<f64>,
    /// The window's width over its height.
    aspect: f64,
}

impl Home<'_> {
    /// Whether a mark of another project stands nearer to `at` than `away`. O(marks within it).
    fn another_is_nearer(&self, at: Point, away: f64) -> bool {
        let at = shifted(at, self.at);
        let within = grown_by(point_box(at), away + MARK_HALF);
        self.stands.marks.over(within).any(|(other, mark)| {
            let (x, y) = (
                f64::midpoint(mark.min_x, mark.max_x),
                f64::midpoint(mark.min_y, mark.max_y),
            );
            other != self.n && hypot(x - at.x, y - at.y) < away
        })
    }

    /// Whether `stands` reaches within `channel` of what another project draws, or into the concepts
    /// in no domain. O(boxes near it).
    fn on_walls(&self, stands: Bounds, channel: f64) -> bool {
        let of = grown_by(moved(stands, self.at), channel - TOUCHES);
        let over = |b: Bounds| {
            b.min_x < stands.max_x
                && b.max_x > stands.min_x
                && b.min_y < stands.max_y
                && b.max_y > stands.min_y
        };
        self.stands.boxes.over(of).any(|(other, _)| other != self.n) || self.loose.is_some_and(over)
    }

    /// How far a move of `star` along `along` that has gone `gone` must go to leave the walls it
    /// stands on, a `channel` round those of other projects. O(boxes near it).
    fn leaves_walls(&self, star: &Star, channel: f64, along: Point, gone: f64) -> Option<f64> {
        let stands = moved(star.stands(), self.at);
        let by = Point {
            x: along.x * gone,
            y: along.y * gone,
        };
        let others = self.stands.boxes.over(grown_by(moved(stands, by), channel));
        (others.filter(|&(other, _)| other != self.n))
            .map(|(_, b)| grown_by(b, channel))
            .chain(self.loose.map(|b| moved(b, self.at)))
            .filter_map(|wall| leaves_wall_at(stands, wall, along, gone))
            .reduce(f64::max)
    }

    /// Which places of `grid` a star that stands as `of` about its centre could not take for the
    /// walls within `reach`: each keeps it from a rectangle of them. O(walls near + places).
    fn walled(&self, grid: &Grid, of: Bounds, near: &[Bounds], reach: f64) -> Vec<bool> {
        let mut blocked = Blocked::new();
        for wall in near.iter().map(|&b| grown_by(b, reach)).chain(self.loose) {
            blocked.add(
                grid.x.between(wall.min_x - of.max_x, wall.max_x - of.min_x),
                grid.y.between(wall.min_y - of.max_y, wall.max_y - of.min_y),
            );
        }
        blocked.places()
    }

    /// The clear place nearest to its project's mark, of a grid over the ground round its own, as wide
    /// a share of `channel` from what other projects draw as there is a place for. Nearest is measured
    /// in the window's shape, and never to a domain: each new one would stand past the last, and the
    /// project stretch in one line. The places are tried from the nearest, so it ends at the first
    /// clear one. O(walls near + places tried · (marks near each + `is_clear_at`)) after sorting
    /// `TRIED_ACROSS`² of them, asking `stop` once in `TRIED_ACROSS`.
    fn nearest(
        &self,
        star: &Star,
        stars: &[Star],
        channel: f64,
        tokens: &LayoutTokens,
        stop: &Stop<'_>,
    ) -> Option<Point> {
        let back = Point {
            x: -star.centre.x,
            y: -star.centre.y,
        };
        let of = moved(star.stands(), back);
        let size = (of.max_x - of.min_x).max(of.max_y - of.min_y);
        let round = self.own.iter().copied().map(point_box).reduce(joined)?;
        let over = grown_by(round, 2.0 * size);
        let grid = Grid {
            x: Axis::new(over.min_x, over.max_x),
            y: Axis::new(over.min_y, over.max_y),
        };
        let to_mark = Point {
            x: -self.at.x,
            y: -self.at.y,
        };
        let near: Vec<Bounds> = (self.stands.boxes)
            .over(moved(grown_by(over, 2.0 * size + channel), self.at))
            .filter(|&(other, _)| other != self.n)
            .map(|(_, b)| moved(b, to_mark))
            .collect();
        let keeps = self.hub.map_or(0.0, |hub| hub + tokens.domain_clearance);
        let mut tried: Vec<(f64, usize, Point)> = (grid.places().enumerate())
            .filter(|(_, at)| hypot(at.x, at.y) >= keeps)
            .map(|(k, at)| (hypot(at.x / self.aspect, at.y), k, at))
            .collect();
        tried.sort_by(|one, other| one.0.total_cmp(&other.0));
        // Whatever the channel, a place nearer to another project or over its own is none.
        let mut open: Vec<Option<bool>> = vec![None; TRIED_ACROSS * TRIED_ACROSS];
        for share in CHANNEL_SHARES {
            let walled = self.walled(&grid, of, &near, channel * share);
            for (n, &(_, k, at)) in tried.iter().enumerate() {
                if n % TRIED_ACROSS == 0 && stop.now() {
                    return None;
                }
                let Some(open) = open.get_mut(k).filter(|_| walled.get(k) == Some(&false)) else {
                    continue;
                };
                let is_open = *open.get_or_insert_with(|| {
                    !self.another_is_nearer(at, least_away(self.own, at))
                        && star.is_clear_at(at, stars, self.hub, tokens)
                });
                if is_open {
                    return Some(at);
                }
            }
        }
        None
    }
}

/// `TRIED_ACROSS` places from one end of a line to the other.
struct Axis {
    at: Vec<f64>,
}

impl Axis {
    fn new(from: f64, to: f64) -> Self {
        let last = (TRIED_ACROSS - 1) as f64;
        Self {
            at: (0..TRIED_ACROSS)
                .map(|k| from + (to - from) * k as f64 / last)
                .collect(),
        }
    }

    /// The places past `from` and before `to`, as `(first, one past the last)`.
    fn between(&self, from: f64, to: f64) -> (usize, usize) {
        let first = self.at.partition_point(|&at| at <= from + TOUCHES);
        let end = self.at.partition_point(|&at| at < to - TOUCHES);
        (first, end.max(first))
    }
}

/// The places tried for a new domain, a column at a time.
struct Grid {
    x: Axis,
    y: Axis,
}

impl Grid {
    fn places(&self) -> impl Iterator<Item = Point> {
        let column = |&x: &f64| self.y.at.iter().map(move |&y| Point { x, y });
        self.x.at.iter().flat_map(column)
    }
}

/// How many rectangles of a grid begin and end at each place, which summed up says how many cover it.
struct Blocked {
    steps: Vec<i64>,
}

impl Blocked {
    const SIDE: usize = TRIED_ACROSS + 1;

    fn new() -> Self {
        Self {
            steps: vec![0; Self::SIDE * Self::SIDE],
        }
    }

    fn add(&mut self, columns: (usize, usize), rows: (usize, usize)) {
        for (column, by) in [(columns.0, 1), (columns.1, -1)] {
            for (row, sign) in [(rows.0, by), (rows.1, -by)] {
                if let Some(step) = self.steps.get_mut(column * Self::SIDE + row) {
                    *step += sign;
                }
            }
        }
    }

    /// Whether any covers each place, a column at a time.
    fn places(self) -> Vec<bool> {
        let mut out = Vec::with_capacity(TRIED_ACROSS * TRIED_ACROSS);
        let mut before = vec![0; Self::SIDE];
        for column in self.steps.chunks(Self::SIDE).take(TRIED_ACROSS) {
            let mut down = 0;
            for (step, over) in column.iter().zip(&mut before).take(TRIED_ACROSS) {
                down += step;
                *over += down;
                out.push(*over > 0);
            }
        }
        out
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
/// them. `None` when it showed none of them. A mark that comes over domains already here is drawn as
/// large as the map shows it once all is placed, so such a save is laid out again at that scale.
pub(super) fn as_shown(grounds: &Grounds<'_>, pins: &Pins, frame: FitFrame<'_>) -> Option<Pass> {
    let mut shown = grounds.shown_by(pins, frame);
    let mut pass = placed_at(grounds, pins, frame, shown)?;
    for _ in 0..MARK_PASSES {
        if !pass.1 || pass.0.shown <= shown {
            break;
        }
        shown = pass.0.shown * SCALE_MARGIN;
        pass = placed_at(grounds, pins, frame, shown)?;
    }
    Some(pass.0)
}

/// [`as_shown`] on a map of `shown` world units per px, and whether a mark came over its domains.
fn placed_at(
    grounds: &Grounds<'_>,
    pins: &Pins,
    frame: FitFrame<'_>,
    shown: f64,
) -> Option<(Pass, bool)> {
    let (pins, seated) = stood(grounds, pins, frame, shown);
    let pins = &*pins;
    let count = grounds.parts.len();
    let mut new: Vec<usize> = Vec::new();
    let mut kept: Vec<Kept<'_>> = Vec::with_capacity(count);
    for (k, part) in grounds.parts.iter().enumerate() {
        match shown_before(part, pins, grounds.input.pins) {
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
    // One scale for all that is new, whatever the map shows at: see `reserve.rs`.
    let room = grounds.reserve(frame);
    let scale = Scale {
        names: room,
        members: room,
    };
    let mut layouts = grounds.lay_out(&asks, frame, scale)?;
    let beside = Beside {
        kept: &kept,
        loose: &loose,
        frame,
        scale,
        shown,
        names: &pins.names,
    };
    beside.make_room(grounds, &mut layouts);
    let crowded = beside.crowded(grounds, &layouts);
    let mut pieces: Vec<(usize, Piece, Point)> = (kept.iter().zip(layouts))
        .map(|(one, layout)| {
            let piece = grounds.piece(one.part, layout, frame, room);
            (one.k, piece, one.shown.at)
        })
        .collect();
    let standing: Vec<Bounds> = (pieces.iter())
        .map(|(_, piece, at)| moved(piece.ground, *at))
        .chain(loose_box)
        .collect();
    let marks: Vec<Point> = kept.iter().map(|one| one.shown.at).collect();
    let made = others.pieces(scale)?;
    let arranged = others.arranged(&made, &standing, &marks, grounds.room(room))?;
    pieces.extend(others.taken(made, arranged)?);
    let mut pass = grounds.joined_up(in_order(count, pieces)?, &loose, frame, scale);
    pass.crowded = crowded;
    let area = grounds.input.frame.and_then(|f| f.area_px);
    let fitted = pins.fitted_at.filter(|fitted| {
        fitted.area_width_px == area.map(|a| a.width)
            && fitted.area_height_px == area.map(|a| a.height)
    });
    let at = fitted.map(|fitted| fitted.world_per_px);
    Some((grounds.framed(pass, frame, at), seated))
}

/// Every id a pin can hold in a domain: itself, its items and their elements. O(them).
pub(super) fn domain_ids(domain: &crate::Domain) -> impl Iterator<Item = String> {
    let direct = (!domain.direct_element_ids.is_empty()).then(|| direct_item_id(&domain.id));
    std::iter::once(domain.id.clone())
        .chain(direct)
        .chain(domain.capability_ids.iter().cloned())
        .chain(domain.direct_element_ids.iter().cloned())
}
