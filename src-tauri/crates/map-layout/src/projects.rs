//! A folder of several projects: each stands on its own ground, laid out about its own mark as it
//! would be alone, with an empty channel between any two.
//!
//! A first project that holds most of the folder keeps the picture it has alone and the others go
//! beside it; otherwise each ground takes the shape that shows the whole largest. A project of one
//! or two domains holds them close, and those projects stand together in one block. What a session
//! already showed keeps its place (`held.rs`), and what is new has room at one scale (`reserve.rs`).
//!
//! A folder just opened has its scale found as one project's is (`fit.rs`): the grounds are laid out
//! at a scale, arranged as boxes, and laid out again at the scale that arrangement shows. Cost: at
//! most `SHAPES + PASSES_MOST + MEMBER_PASSES` layouts of each ground for each set of titles beside
//! the arranging (`arrange.rs`); a save takes one of each ground already shown, and at most
//! `MARK_PASSES` more where it writes a project over domains on the map (`stood.rs`).

mod arrange;
mod held;
mod reserve;
mod stood;
#[cfg(test)]
mod tests;
mod walls;

use std::collections::{HashMap, HashSet};

use crate::cluster::item_reach;
use crate::fit::{
    FitFrame, GraphBasis, LayoutInput, Placing, aspect_of, fallback_title, graph_basis, lay_out,
    map_in_order, orphan_corner, orphan_slot, place_graphs,
};
use crate::seed::{by_id, hypot};
use crate::seeded::seeded_flat_layout;
use crate::stop::Stop;
use crate::{
    AreaPx, Bounds, CapabilityDependency, Cluster, DialModel, FittedScales, FlatLayout, Frame,
    Ground, LayoutTokens, Pins, Point, Title, grow,
};
use arrange::{
    Arranged, Room, SEATED_MOST, Small, arrange, arrange_small, joined, moved, shown_in,
};
use held::{as_shown, beside_the_loose, domain_ids, places_of, point_box};

const ORIGIN: Point = Point { x: 0.0, y: 0.0 };
/// The most domains a project holds close to its mark.
const SMALL_DOMAINS: usize = 2;
/// The channel is at most this share of the area's width.
const CHANNEL_OF_AREA: f64 = 0.1;
/// The shapes a ground is tried in, as multiples of the area's aspect; the first is the usual one.
const SHAPES: [f64; 3] = [1.0, 0.5, 2.0];
/// Scales tried once every ground has its shape.
const PASSES_MOST: usize = 5;
/// Members are taken off names only where the map shows at most this many times smaller than those
/// were kept clear at.
const MEMBERS_WITHIN: f64 = 2.0;
/// Passes that take members off names a picture had no room for.
const MEMBER_PASSES: usize = 2;
/// The scale found may show the map this much smaller than the names were kept clear at.
const SCALE_MARGIN: f64 = 1.02;
const HOLDS_WITHIN: f64 = 1.1;
/// Two scales of which one is at most this many times the other show about the same picture.
const SCALES_ALIKE: f64 = 1.25;
/// How much more a scale tried between two others may cost and still be taken: it shows larger.
const COSTS_ALIKE: f64 = 1.03;
/// The names nearly have their room where the map shows at most this many times smaller.
const NEARLY_HOLDS: f64 = 1.5;
/// A steeper answer to a larger scale means the names alone outgrow the area.
const OUTGROWN_SLOPE: f64 = 0.9;
/// The full captions are kept until the name rows alone show the map this much larger.
const COMPACT_TITLE_GAIN: f64 = 1.25;

/// One project's part of the model, or that of the domains in none.
struct Part<'a> {
    ground: &'a Ground,
    model: DialModel,
    /// Every concept of it a pin can hold: its domains, their items and the elements of those.
    held: HashSet<String>,
}

impl Part<'_> {
    fn is_small(&self) -> bool {
        self.ground.domain_ids.len() <= SMALL_DOMAINS
    }
}

/// The model cut into its grounds. A relation between two of them is in neither: it pulls on no
/// ground's shape. O(model).
fn parts_of(model: &DialModel) -> Vec<Part<'_>> {
    let mut at_domain: HashMap<&str, usize> = HashMap::new();
    for (k, ground) in model.grounds.iter().enumerate() {
        at_domain.extend(ground.domain_ids.iter().map(|id| (id.as_str(), k)));
    }
    let mut parts: Vec<Part<'_>> = (model.grounds.iter())
        .map(|ground| Part {
            ground,
            model: DialModel {
                project_id: ground.project_id.clone(),
                ..DialModel::default()
            },
            held: HashSet::new(),
        })
        .collect();
    let mut at_capability: HashMap<&str, usize> = HashMap::new();
    for domain in &model.domains {
        let Some(&k) = at_domain.get(domain.id.as_str()) else {
            continue;
        };
        at_capability.extend(domain.capability_ids.iter().map(|id| (id.as_str(), k)));
        if let Some(part) = parts.get_mut(k) {
            part.held.extend(domain_ids(domain));
            part.model.domains.push(domain.clone());
        }
    }
    for capability in &model.capabilities {
        let at = at_capability.get(capability.id.as_str());
        if let Some(part) = at.and_then(|&k| parts.get_mut(k)) {
            part.held.extend(capability.element_ids.iter().cloned());
            part.model.capabilities.push(capability.clone());
        }
    }
    let shared = |a: &str, b: &str| {
        let k = at_domain.get(a)?;
        (at_domain.get(b) == Some(k)).then_some(*k)
    };
    for flow in &model.flows {
        if let Some(part) = shared(&flow.a, &flow.b).and_then(|k| parts.get_mut(k)) {
            part.model.flows.push(flow.clone());
        }
    }
    for dependency in &model.capability_dependencies {
        let CapabilityDependency {
            from_domain,
            to_domain,
            ..
        } = dependency;
        if let Some(part) = shared(from_domain, to_domain).and_then(|k| parts.get_mut(k)) {
            part.model.capability_dependencies.push(dependency.clone());
        }
    }
    parts
}

/// A ground laid out about its mark, and the box it takes at the scale it was laid out for.
struct Piece {
    layout: FlatLayout,
    ground: Bounds,
}

/// A ground to lay out: from its pins, or as new without any.
#[derive(Clone, Copy)]
struct Ask<'a> {
    part: &'a Part<'a>,
    basis: &'a GraphBasis<'a>,
    pins: Option<&'a Pins>,
}

/// World units per px one pass is laid out at.
#[derive(Clone, Copy)]
struct Scale {
    /// What names keep clear of one another at.
    names: f64,
    /// What members keep clear of names at: larger where the map shows smaller than its names need.
    members: f64,
}

/// What every pass over the grounds reads.
struct Grounds<'a> {
    input: &'a LayoutInput<'a>,
    parts: &'a [Part<'a>],
    area: AreaPx,
    stop: &'a Stop<'a>,
}

impl<'a> Grounds<'a> {
    fn room(&self, world_per_px: f64) -> Room {
        let tokens = self.input.tokens;
        let widest = (self.input.frame.and_then(|f| f.area_px))
            .map_or(f64::INFINITY, |area| area.width * CHANNEL_OF_AREA);
        let channel = tokens.project_channel_px.min(widest);
        Room {
            area: self.area,
            channel: channel * world_per_px,
            air: tokens.project_block_air_px * world_per_px,
        }
    }

    /// A project's name, caption and disc about its mark, in screen px.
    fn mark(part: &Part<'_>, frame: FitFrame<'_>) -> Option<Title> {
        let project = part.ground.project_id.as_ref()?;
        let title = frame.titles.and_then(|titles| titles.get(project));
        Some(title.copied().unwrap_or(Title {
            half_width_px: frame.hub_px,
            top_px: -frame.hub_px,
            bottom_px: frame.hub_px,
        }))
    }

    fn basis(&self, part: &'a Part<'a>, pins: Option<&Pins>, shape: f64) -> GraphBasis<'a> {
        let aspect = aspect_of(Some(self.area), self.input.tokens) * shape;
        let order = &part.ground.domain_ids;
        let mut basis = graph_basis(
            &part.model,
            order,
            self.input.tokens,
            pins,
            aspect,
            self.stop,
        );
        if pins.is_none() && part.is_small() && part.ground.project_id.is_some() {
            // Only the side of its mark each domain goes to: `hold_close` finds how far.
            let away = self.input.tokens.hub_clearance;
            for (k, domain) in basis.domains.iter_mut().enumerate() {
                let to = side_of(k, order.len());
                domain.outward = libm::atan2(to.y, to.x);
                let at = Point {
                    x: to.x * away,
                    y: to.y * away,
                };
                basis.centres.insert(domain.id.to_string(), at);
            }
        }
        basis
    }

    /// What each of `asks` starts from, a part with its pins and the shape it is spread to, on as many
    /// threads as the layout has; `None` once stopped.
    fn bases(&self, asks: &[(&'a Part<'a>, Option<&Pins>, f64)]) -> Option<Vec<GraphBasis<'a>>> {
        let made = map_in_order(
            asks,
            self.input.threads,
            self.stop,
            |&(part, pins, shape)| self.basis(part, pins, shape),
        );
        (!self.stop.seen()).then_some(made)
    }

    /// Each ground of `asks` about its own mark at one scale, all of them over the same threads.
    fn lay_out(
        &self,
        asks: &[Ask<'_>],
        frame: FitFrame<'_>,
        scale: Scale,
    ) -> Option<Vec<FlatLayout>> {
        #[cfg(test)]
        tests::LAID_OUT.with(|count| count.set(count.get() + asks.len()));
        let framed = |part: &Part<'_>| FitFrame {
            hub_px: Self::mark(part, frame).map_or(0.0, |m| frame.hub_px.max(-m.top_px)),
            ..frame
        };
        let placings: Vec<Placing<'_>> = (asks.iter())
            .map(|ask| Placing {
                basis: ask.basis,
                pins: ask.pins,
                frame: framed(ask.part),
                world_per_px: scale.names,
                member_world_per_px: scale.members,
            })
            .collect();
        let (tokens, threads) = (self.input.tokens, self.input.threads);
        let mut layouts = place_graphs(&placings, tokens, threads, self.stop)?;
        for (ask, layout) in asks.iter().zip(&mut layouts) {
            if ask.pins.is_none() && ask.part.is_small() {
                match Self::mark(ask.part, frame) {
                    Some(mark) => self.hold_close(layout, mark, frame, scale.names),
                    None => centre(layout),
                }
            }
        }
        Some(layouts)
    }

    fn piece(
        &self,
        part: &Part<'_>,
        layout: FlatLayout,
        frame: FitFrame<'_>,
        world_per_px: f64,
    ) -> Piece {
        let ground = self.ground_of(part, &layout, frame, world_per_px);
        Piece { layout, ground }
    }

    /// `lay_out`, each ground with its box.
    fn pieces(&self, asks: &[Ask<'_>], frame: FitFrame<'_>, scale: Scale) -> Option<Vec<Piece>> {
        let layouts = self.lay_out(asks, frame, scale)?;
        let pieces = (asks.iter().zip(layouts))
            .map(|(ask, layout)| self.piece(ask.part, layout, frame, scale.names));
        Some(pieces.collect())
    }

    fn title(&self, frame: FitFrame<'_>, domain: &str) -> Title {
        let title = frame.titles.and_then(|titles| titles.get(domain)).copied();
        title.unwrap_or_else(|| fallback_title(self.input.tokens))
    }

    /// World units per px a map of what `pins` hold shows, its domains named as in `frame`: 1
    /// without a window. O(pins).
    fn shown_by(&self, pins: &Pins, frame: FitFrame<'_>) -> f64 {
        let area = self.input.frame.and_then(|f| f.area_px);
        let Some((area, places)) = area.zip(round_pins(pins)) else {
            return 1.0;
        };
        let mut shown = 1.0;
        for _ in 0..PASSES_MOST {
            let named = self.input.model.domains.iter().filter_map(|domain| {
                let at = *pins.positions.get(&domain.id)?;
                Some(moved(self.title_box(frame, &domain.id, shown), at))
            });
            let next = shown_in(area, named.fold(places, joined));
            if next <= shown {
                break;
            }
            shown = next;
        }
        shown
    }

    /// A domain's title about its centre, in world units.
    fn title_box(&self, frame: FitFrame<'_>, domain: &str, world_per_px: f64) -> Bounds {
        let title = self.title(frame, domain);
        Bounds {
            min_x: -title.half_width_px * world_per_px,
            max_x: title.half_width_px * world_per_px,
            min_y: title.top_px * world_per_px,
            max_y: title.bottom_px * world_per_px,
        }
    }

    /// The boxes a domain covers, in world units about the ground's origin: its disc, its title and
    /// each item with its elements, which `item_at` places. O(its items).
    fn boxes_of(
        &self,
        cluster: &Cluster,
        item_at: &HashMap<&str, Point>,
        frame: FitFrame<'_>,
        world_per_px: f64,
    ) -> Vec<Bounds> {
        let round = |at: Point, r: f64| Bounds {
            min_x: at.x - r,
            min_y: at.y - r,
            max_x: at.x + r,
            max_y: at.y + r,
        };
        let title = self.title_box(frame, &cluster.domain_id, world_per_px);
        let at = cluster.centre;
        // The title begins under the disc, a hair further out than the disc reaches.
        let mut boxes = vec![round(at, title.min_y.max(0.0)), moved(title, at)];
        boxes.extend(cluster.items.iter().filter_map(|item| {
            let at = item_at.get(item.id.as_str())?;
            Some(round(*at, item_reach(item, self.input.tokens)))
        }));
        boxes
    }

    /// The box round everything a ground draws: its mark and name, its domains, titles and members.
    /// O(domains + items).
    fn ground_of(
        &self,
        part: &Part<'_>,
        layout: &FlatLayout,
        frame: FitFrame<'_>,
        world_per_px: f64,
    ) -> Bounds {
        let mark = Self::mark(part, frame).map(|mark| Bounds {
            min_x: -mark.half_width_px * world_per_px,
            max_x: mark.half_width_px * world_per_px,
            min_y: mark.top_px * world_per_px,
            max_y: mark.bottom_px * world_per_px,
        });
        let item_at = places_of(layout);
        (layout.clusters.iter())
            .flat_map(|cluster| self.boxes_of(cluster, &item_at, frame, world_per_px))
            .chain(mark)
            .reduce(joined)
            .unwrap_or(Bounds {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 0.0,
                max_y: 0.0,
            })
    }

    /// Brings a small project's domains as near its mark as they may stand: `project_held_px` from
    /// centre to centre, then outward until everything of theirs is half that clear of the mark and
    /// its name. O(items).
    fn hold_close(
        &self,
        layout: &mut FlatLayout,
        mark: Title,
        frame: FitFrame<'_>,
        world_per_px: f64,
    ) {
        let near = self.input.tokens.project_held_px * world_per_px;
        let disc = mark.bottom_px * world_per_px;
        let above = mark.top_px * world_per_px;
        let half = mark.half_width_px * world_per_px;
        let of_mark = [
            Bounds {
                min_x: -disc,
                min_y: -disc,
                max_x: disc,
                max_y: disc,
            },
            Bounds {
                min_x: -half,
                min_y: above,
                max_x: half,
                max_y: -disc,
            },
        ];
        let count = layout.clusters.len();
        for k in 0..count {
            let to = side_of(k, count);
            let Some(cluster) = layout.clusters.get(k) else {
                return;
            };
            let from = cluster.centre;
            let sideways = to.x != 0.0;
            // How far along `to` a body may first stand, measured from the domain's own centre.
            let mut away = near;
            for body in self.boxes_of(cluster, &places_of(layout), frame, world_per_px) {
                let body = moved(
                    body,
                    Point {
                        x: -from.x,
                        y: -from.y,
                    },
                );
                let inner = if to.x < 0.0 {
                    -body.max_x
                } else if sideways {
                    body.min_x
                } else {
                    body.min_y
                };
                if sideways {
                    // Two domains never share the ground over or under the mark.
                    away = away.max(near / 2.0 - inner);
                }
                for held in of_mark {
                    let (beside, reach) = if sideways {
                        (
                            body.min_y < held.max_y + near / 2.0
                                && body.max_y > held.min_y - near / 2.0,
                            held.max_x,
                        )
                    } else {
                        (
                            body.min_x < held.max_x + near / 2.0
                                && body.max_x > held.min_x - near / 2.0,
                            held.max_y,
                        )
                    };
                    if beside {
                        away = away.max(reach + near / 2.0 - inner);
                    }
                }
            }
            shift_cluster(
                layout,
                k,
                Point {
                    x: to.x * away - from.x,
                    y: to.y * away - from.y,
                },
            );
        }
    }
}

/// The side of its mark the `k`th of a small project's `count` domains goes to: one below, two left
/// and right.
fn side_of(k: usize, count: usize) -> Point {
    match (count, k) {
        (2, 0) => Point { x: -1.0, y: 0.0 },
        (2, _) => Point { x: 1.0, y: 0.0 },
        _ => Point { x: 0.0, y: 1.0 },
    }
}

fn shifted(p: Point, by: Point) -> Point {
    Point {
        x: p.x + by.x,
        y: p.y + by.y,
    }
}

fn shift_cluster(layout: &mut FlatLayout, k: usize, by: Point) {
    let Some(cluster) = layout.clusters.get_mut(k) else {
        return;
    };
    cluster.centre = shifted(cluster.centre, by);
    let mut ids: HashSet<&str> = HashSet::from([cluster.domain_id.as_str()]);
    for item in &cluster.items {
        ids.insert(&item.id);
        ids.extend(item.element_ids.iter().map(String::as_str));
    }
    for (id, at) in layout.positions.iter_mut().chain(&mut layout.item_at) {
        if ids.contains(id.as_str()) {
            *at = shifted(*at, by);
        }
    }
}

/// Stands a ground without a mark about the middle of its domains.
fn centre(layout: &mut FlatLayout) {
    let count = layout.clusters.len().max(1) as f64;
    let sum = (layout.clusters.iter()).fold(ORIGIN, |sum, c| shifted(sum, c.centre));
    let by = Point {
        x: -sum.x / count,
        y: -sum.y / count,
    };
    for k in 0..layout.clusters.len() {
        shift_cluster(layout, k, by);
    }
}

/// The concepts in no domain where they already stand, by id.
type Loose = HashMap<String, Point>;

/// A picture of every ground at one scale.
struct Pass {
    scale: Scale,
    shown: f64,
    /// Each ground's picture and its mark's place.
    pieces: Vec<(Piece, Point)>,
    loose: Vec<(String, Point)>,
    crowded: Vec<String>,
    extent: Bounds,
}

impl Pass {
    /// What the pass costs a reader: how small it shows the map, more where its names need more room
    /// than it gives them.
    fn cost(&self) -> f64 {
        let short = self.shown / (self.scale.names * HOLDS_WITHIN);
        self.shown.max(self.scale.names) * short.max(1.0)
    }

    fn holds(&self) -> bool {
        self.shown <= self.scale.names * HOLDS_WITHIN
    }

    /// The whole folder as one layout, each ground's concepts together.
    fn into_layout(self, area: Option<AreaPx>, compact_titles: bool) -> FlatLayout {
        let mut out = FlatLayout {
            positions: Vec::new(),
            item_at: Vec::new(),
            clusters: Vec::new(),
            orphan_ids: Vec::with_capacity(self.loose.len()),
            crowded: self.crowded,
            extent: self.extent,
            compact_titles,
            fitted_at: Some(FittedScales {
                world_per_px: self.scale.names,
                member_world_per_px: self.scale.members,
                area_width_px: area.map(|a| a.width),
                area_height_px: area.map(|a| a.height),
            }),
        };
        for (piece, by) in self.pieces {
            let FlatLayout {
                positions,
                item_at,
                clusters,
                ..
            } = piece.layout;
            out.positions
                .extend(positions.into_iter().map(|(id, at)| (id, shifted(at, by))));
            out.item_at
                .extend(item_at.into_iter().map(|(id, at)| (id, shifted(at, by))));
            out.clusters.extend(clusters.into_iter().map(|mut c| {
                c.centre = shifted(c.centre, by);
                c
            }));
        }
        for (id, at) in self.loose {
            out.orphan_ids.push(id.clone());
            out.positions.push((id, at));
        }
        out
    }
}

/// The scale the next pass is laid out at, or `None` once the last one holds or no scale would.
fn next_scale(last: &Pass, before: Option<(f64, f64)>) -> Option<f64> {
    let last_at = last.scale.names;
    if last.shown <= last_at * SCALE_MARGIN {
        return None;
    }
    let Some((at, shown)) = before else {
        return Some(last.shown * SCALE_MARGIN);
    };
    let slope = ((last.shown - shown) / (last_at - at).max(1e-6)).max(0.0);
    let fixed = (last.shown - slope * last_at) / (1.0 - slope);
    (slope < OUTGROWN_SLOPE).then(|| last.shown.max(fixed) * SCALE_MARGIN)
}

/// A scale halfway, as an eye compares sizes, from the best one tried towards the farther of its two
/// neighbours: where no scale gives the names all their room, one between may show the map larger by
/// more than its names lose. `None` once both are near.
fn between(tried: &[f64], best: f64) -> Option<f64> {
    let below = (tried.iter().copied())
        .filter(|&s| s < best)
        .reduce(f64::max);
    let above = (tried.iter().copied())
        .filter(|&s| s > best)
        .reduce(f64::min);
    let gap = |to: f64| best.max(to) / best.min(to);
    let to = [below, above]
        .into_iter()
        .flatten()
        .reduce(|a, b| if gap(b) > gap(a) { b } else { a })?;
    (gap(to) > SCALES_ALIKE).then(|| libm::sqrt(to * best))
}

/// The pass that costs a reader least of those `lay_out_at` makes from `scale` on, its members then
/// taken off the names where those got less room than they need.
fn settled(
    scale: f64,
    most: usize,
    mut lay_out_at: impl FnMut(Scale) -> Option<Pass>,
) -> Option<Pass> {
    let mut best: Option<Pass> = None;
    let mut before = None;
    let mut next = Some(scale);
    let mut tried: Vec<f64> = Vec::with_capacity(most);
    for k in 0..most {
        let looking = next.is_some();
        let names = next.or_else(|| {
            let best = best.as_ref().filter(|best| !best.holds())?;
            between(&tried, best.scale.names)
        });
        let Some(names) = names else { break };
        let members = names;
        let pass = lay_out_at(Scale { names, members })?;
        tried.push(names);
        next = next_scale(&pass, before).filter(|_| looking);
        // The first scale is a guess, so no slope is read from it.
        before = (k > 0).then_some((names, pass.shown));
        let costs_less = best.as_ref().is_none_or(|b| {
            // Of two that cost about the same and nearly hold, the one that shows the map larger.
            let nearly = !looking && pass.shown < names * NEARLY_HOLDS;
            pass.cost() < b.cost() * if nearly { COSTS_ALIKE } else { 1.0 }
        });
        if costs_less {
            best = Some(pass);
        }
    }
    let best = best?;
    // Far short of the room for its names, a picture would only grow with its members off them.
    if best.holds() || most == 1 || best.shown > best.scale.names * MEMBERS_WITHIN {
        return Some(best);
    }
    // Members off the names take more room, so a second pass gives the names less.
    let (mut names, members) = (best.scale.names, best.shown);
    let mut clear: Option<Pass> = None;
    for _ in 0..MEMBER_PASSES {
        let pass = lay_out_at(Scale { names, members })?;
        let grew = pass.shown / best.shown;
        if clear.as_ref().is_none_or(|b| pass.shown < b.shown) {
            clear = Some(pass);
        }
        if grew <= SCALE_MARGIN {
            break;
        }
        names /= grew * grew;
    }
    clear
}

impl Grounds<'_> {
    /// Joins grounds that have their places into one pass, and stands the concepts in no domain:
    /// where `loose` has them, else in the roomiest corner of the whole.
    fn joined_up(
        &self,
        pieces: Vec<(Piece, Point)>,
        loose: &Loose,
        frame: FitFrame<'_>,
        scale: Scale,
    ) -> Pass {
        let tokens = self.input.tokens;
        let mut extent = (pieces.iter())
            .map(|(piece, at)| moved(piece.ground, *at))
            .reduce(joined)
            .unwrap_or(Bounds {
                min_x: 0.0,
                min_y: 0.0,
                max_x: 0.0,
                max_y: 0.0,
            });
        let mut ids = self.input.model.orphan_ids.clone();
        ids.sort_by(|a, b| by_id(a, b));
        let mut placed = Vec::with_capacity(ids.len());
        if !ids.is_empty() {
            let pitch = tokens.orphan_pitch;
            let marks = (pieces.iter().zip(self.parts)).filter_map(|((_, at), part)| {
                let mark = Self::mark(part, frame)?;
                let disc = (mark.bottom_px * scale.names).max(tokens.domain_clearance / 2.0);
                Some((*at, disc))
            });
            let taken: Vec<(Point, f64)> = (pieces.iter())
                .flat_map(|(piece, by)| {
                    let reach: HashMap<&str, f64> = (piece.layout.clusters.iter())
                        .flat_map(|c| &c.items)
                        .map(|item| (item.id.as_str(), item_reach(item, tokens)))
                        .collect();
                    let items = piece.layout.item_at.iter().map(move |(id, at)| {
                        let r = reach.get(id.as_str()).copied().unwrap_or(0.0);
                        (shifted(*at, *by), r)
                    });
                    let domains = (piece.layout.clusters.iter())
                        .map(|c| (shifted(c.centre, *by), tokens.domain_clearance / 2.0));
                    items.chain(domains).collect::<Vec<_>>()
                })
                .chain(marks)
                .collect();
            if let Some(places) = beside_the_loose(&ids, loose, &taken, pitch, self.stop) {
                for &at in &places {
                    grow(&mut extent, at, pitch);
                }
                placed = ids.into_iter().zip(places).collect();
            } else {
                let radius = pitch * libm::sqrt(ids.len() as f64);
                let marks = (pieces.iter().zip(self.parts))
                    .filter(|(_, part)| part.ground.project_id.is_some())
                    .map(|((_, at), _)| (*at, frame.hub_px * scale.names));
                let stars: Vec<(Point, f64)> = (pieces.iter())
                    .flat_map(|(piece, by)| {
                        (piece.layout.clusters.iter())
                            .map(|c| (shifted(c.centre, *by), c.footprint))
                    })
                    .chain(marks)
                    .collect();
                let centre = orphan_corner(&extent, &stars, radius, tokens.cluster_gap);
                grow(&mut extent, centre, radius + pitch);
                placed.extend(
                    ids.into_iter()
                        .enumerate()
                        .map(|(k, id)| (id, orphan_slot(centre, k, pitch))),
                );
            }
        }
        // Without an area nothing is fitted: a world unit is a px.
        let area = self.input.frame.and_then(|f| f.area_px);
        Pass {
            scale,
            shown: area.map_or(1.0, |area| shown_in(area, extent).max(1.0)),
            pieces,
            loose: placed,
            crowded: Vec::new(),
            extent,
        }
    }

    /// The box the concepts already standing in no domain take. O(them).
    fn loose_box(&self, loose: &Loose) -> Option<Bounds> {
        let pitch = self.input.tokens.orphan_pitch;
        (loose.values())
            .map(|at| Bounds {
                min_x: at.x - pitch,
                min_y: at.y - pitch,
                max_x: at.x + pitch,
                max_y: at.y + pitch,
            })
            .reduce(joined)
    }

    /// Which grounds get a seat of their own, the rest standing in the block. `new` are the grounds
    /// that have no place yet, in the projects' order.
    fn split(&self, new: &[usize]) -> (Vec<usize>, Vec<usize>) {
        let mut seated = 0;
        new.iter().partition(|&&k| {
            let large = self.parts.get(k).is_some_and(|part| !part.is_small());
            seated += usize::from(large);
            large && seated <= SEATED_MOST
        })
    }

    fn small(&self, k: usize, ground: Bounds) -> Small {
        let wide = |part: &Part<'_>| part.ground.domain_ids.len() >= SMALL_DOMAINS;
        Small {
            ground,
            wide: self.parts.get(k).is_some_and(wide),
        }
    }
}

/// The grounds without a place, laid out in every shape still open to them.
struct Unseated<'a> {
    grounds: &'a Grounds<'a>,
    large: Vec<usize>,
    small: Vec<usize>,
    /// Each large ground's shapes still tried, by their place in `SHAPES`.
    shapes: Vec<Vec<usize>>,
    bases: HashMap<(usize, usize), GraphBasis<'a>>,
    frame: FitFrame<'a>,
}

impl<'a> Unseated<'a> {
    fn new(grounds: &'a Grounds<'a>, new: &[usize], frame: FitFrame<'a>) -> Self {
        let (large, small) = grounds.split(new);
        Self {
            shapes: vec![vec![0]; large.len()],
            grounds,
            large,
            small,
            bases: HashMap::new(),
            frame,
        }
    }

    fn open_shapes(&mut self) {
        for shapes in &mut self.shapes {
            *shapes = (0..SHAPES.len()).collect();
        }
    }

    /// Every open shape of the large grounds and the small grounds, at one scale.
    fn pieces(&mut self, scale: Scale) -> Option<(Vec<Vec<Piece>>, Vec<Piece>)> {
        let large = (self.large.iter().zip(&self.shapes))
            .flat_map(|(&k, shapes)| shapes.iter().map(move |&shape| (k, shape)));
        let keys: Vec<(usize, usize)> = large.chain(self.small.iter().map(|&k| (k, 0))).collect();
        let part = |k: usize| self.grounds.parts.get(k);
        let fresh: Vec<(usize, usize)> = (keys.iter().copied())
            .filter(|key| !self.bases.contains_key(key))
            .collect();
        let asks = (fresh.iter())
            .map(|&(k, shape)| Some((part(k)?, None, *SHAPES.get(shape)?)))
            .collect::<Option<Vec<_>>>()?;
        let bases = self.grounds.bases(&asks)?;
        self.bases.extend(fresh.into_iter().zip(bases));
        let asks = (keys.iter())
            .map(|key| {
                Some(Ask {
                    part: part(key.0)?,
                    basis: self.bases.get(key)?,
                    pins: None,
                })
            })
            .collect::<Option<Vec<_>>>()?;
        let made = self.grounds.pieces(&asks, self.frame, scale)?;
        let mut made = made.into_iter();
        let large = (self.shapes.iter())
            .map(|shapes| made.by_ref().take(shapes.len()).collect())
            .collect();
        Some((large, made.collect()))
    }

    /// Where the grounds of `made` go beside `standing`; with nothing standing, every one is small.
    fn arranged(
        &self,
        (large, small): &(Vec<Vec<Piece>>, Vec<Piece>),
        standing: &[Bounds],
        marks: &[Point],
        room: Room,
    ) -> Option<Arranged> {
        let in_block: Vec<Small> = (self.small.iter().zip(small))
            .map(|(&k, piece)| self.grounds.small(k, piece.ground))
            .collect();
        if standing.is_empty() {
            return arrange_small(&in_block, room);
        }
        let boxes: Vec<Vec<Bounds>> = (large.iter())
            .map(|shapes| shapes.iter().map(|piece| piece.ground).collect())
            .collect();
        arrange(standing, marks, &boxes, &in_block, room, self.grounds.stop)
    }

    /// Each ground's piece in the shape it took and its mark's place, by the ground; from now on
    /// only that shape is tried.
    fn taken(
        &mut self,
        (large, small): (Vec<Vec<Piece>>, Vec<Piece>),
        arranged: Arranged,
    ) -> Option<Vec<(usize, Piece, Point)>> {
        let mut out = Vec::with_capacity(large.len() + small.len());
        for (n, (mut shapes, (shape, at))) in large.into_iter().zip(arranged.large).enumerate() {
            out.push((*self.large.get(n)?, shapes.swap_remove(shape), at));
            let open = self.shapes.get_mut(n)?;
            *open = vec![*open.get(shape)?];
        }
        let small = self.small.iter().zip(small).zip(arranged.small);
        out.extend(small.map(|((&k, piece), at)| (k, piece, at)));
        Some(out)
    }
}

/// Pieces in the grounds' order; `None` when one is missing.
fn in_order(
    count: usize,
    pieces: impl IntoIterator<Item = (usize, Piece, Point)>,
) -> Option<Vec<(Piece, Point)>> {
    let mut slots: Vec<Option<(Piece, Point)>> = (0..count).map(|_| None).collect();
    for (k, piece, at) in pieces {
        *slots.get_mut(k)? = Some((piece, at));
    }
    slots.into_iter().collect()
}

/// The picture the first project has alone, the concepts in no domain taken out of it.
struct Alone {
    layout: FlatLayout,
    loose: Loose,
}

impl Alone {
    fn of(grounds: &Grounds<'_>) -> Option<Self> {
        let part = grounds.parts.first()?;
        let input = grounds.input;
        let model = DialModel {
            orphan_ids: input.model.orphan_ids.clone(),
            ..part.model.clone()
        };
        let mut layout = lay_out(
            &LayoutInput {
                model: &model,
                order: &part.ground.domain_ids,
                pins: None,
                ..*input
            },
            grounds.stop,
        );
        let ids: HashSet<String> = std::mem::take(&mut layout.orphan_ids).into_iter().collect();
        let (loose, positions) = std::mem::take(&mut layout.positions)
            .into_iter()
            .partition(|(id, _)| ids.contains(id));
        layout.positions = positions;
        let loose: Vec<(String, Point)> = loose;
        Some(Self {
            layout,
            loose: loose.into_iter().collect(),
        })
    }
}

/// A folder no session has shown whose first project leads: it stands as it does alone, the
/// concepts in no domain with it, and the others go beside it.
fn beside_the_first(grounds: &Grounds<'_>, alone: &Alone, frame: FitFrame<'_>) -> Option<Pass> {
    let count = grounds.parts.len();
    let part = grounds.parts.first()?;
    let loose = grounds.loose_box(&alone.loose);
    let mut others = Unseated::new(grounds, &(1..count).collect::<Vec<_>>(), frame);
    others.open_shapes();
    let scale = alone.layout.fitted_at.map_or(1.0, |f| f.world_per_px);
    settled(scale, PASSES_MOST, |s| {
        let main = Piece {
            ground: grounds.ground_of(part, &alone.layout, frame, s.names),
            layout: alone.layout.clone(),
        };
        let standing: Vec<Bounds> = [main.ground].into_iter().chain(loose).collect();
        let made = others.pieces(s)?;
        let arranged = others.arranged(&made, &standing, &[ORIGIN], grounds.room(s.names))?;
        let mut pieces = others.taken(made, arranged)?;
        pieces.push((0, main, ORIGIN));
        Some(grounds.joined_up(in_order(count, pieces)?, &alone.loose, frame, s))
    })
}

/// A folder no session has shown whose projects are alike in size: the grounds take the shapes that
/// show the whole largest together, chosen once the usual ones have given the scale.
fn side_by_side(grounds: &Grounds<'_>, frame: FitFrame<'_>) -> Option<Pass> {
    let count = grounds.parts.len();
    let nowhere = Loose::new();
    if grounds.parts.iter().all(Part::is_small) {
        let mut all = Unseated::new(grounds, &(0..count).collect::<Vec<_>>(), frame);
        return settled(1.0, PASSES_MOST, |s| {
            let made = all.pieces(s)?;
            let arranged = all.arranged(&made, &[], &[], grounds.room(s.names))?;
            let pieces = in_order(count, all.taken(made, arranged)?)?;
            Some(grounds.joined_up(pieces, &nowhere, frame, s))
        });
    }
    let part = grounds.parts.first()?;
    let bases = grounds.bases(&SHAPES.map(|shape| (part, None, shape)))?;
    let mut others = Unseated::new(grounds, &(1..count).collect::<Vec<_>>(), frame);
    let mut open: Vec<usize> = vec![0];
    let mut passes = 0;
    settled(1.0, 1 + PASSES_MOST, |s| {
        if passes == 1 {
            open = (0..SHAPES.len()).collect();
            others.open_shapes();
        }
        passes += 1;
        let made = others.pieces(s)?;
        let asks = (open.iter())
            .map(|&shape| {
                Some(Ask {
                    part,
                    basis: bases.get(shape)?,
                    pins: None,
                })
            })
            .collect::<Option<Vec<_>>>()?;
        let mains = grounds.pieces(&asks, frame, s)?;
        let mut best: Option<(usize, Piece, Arranged)> = None;
        for (&shape, main) in open.iter().zip(mains) {
            let arranged =
                others.arranged(&made, &[main.ground], &[ORIGIN], grounds.room(s.names))?;
            let shown = |a: &Arranged| shown_in(grounds.area, a.extent);
            if (best.as_ref()).is_none_or(|(.., b)| shown(&arranged) < shown(b) - 1e-6) {
                best = Some((shape, main, arranged));
            }
        }
        let (shape, main, arranged) = best?;
        open = vec![shape];
        let mut pieces = others.taken(made, arranged)?;
        pieces.push((0, main, ORIGIN));
        Some(grounds.joined_up(in_order(count, pieces)?, &nowhere, frame, s))
    })
}

/// The box round every place `pins` hold. O(pins).
fn round_pins(pins: &Pins) -> Option<Bounds> {
    let places = pins.positions.values();
    places.map(|&at| point_box(at)).reduce(joined)
}

/// Whether the middle, where the only project of a folder stands, lies among what `pins` hold with
/// room for its mark and lines at the size a map of them shows. O(pins).
fn middle_is_free(input: &LayoutInput<'_>, pins: &Pins) -> bool {
    let Some(b) = round_pins(pins) else {
        return true;
    };
    let frame = FitFrame::of(input.frame);
    let shown = frame.area.map_or(1.0, |area| shown_in(area, b).max(1.0));
    let clear = input.tokens.hub_clearance.max(frame.hub_px * shown);
    let among = b.min_x <= 0.0 && b.max_x >= 0.0 && b.min_y <= 0.0 && b.max_y >= 0.0;
    among && (pins.positions.values()).all(|at| hypot(at.x, at.y) >= clear)
}

/// Whether the folder is laid out here: it holds several projects, or a session showed its one
/// project, or a domain of a folder without any. A first project written after its domains is too
/// unless they left the middle its mark takes free.
pub(crate) fn stands_beside(input: &LayoutInput<'_>) -> bool {
    let shown = |pins: &Pins| match &input.model.project_id {
        Some(project) => pins.positions.contains_key(project) || !middle_is_free(input, pins),
        None => (input.model.domains.iter()).any(|d| pins.positions.contains_key(&d.id)),
    };
    !input.model.grounds.is_empty() || input.pins.is_some_and(shown)
}

/// Lays out a folder [`stands_beside`] names; `None` once `stop` answered yes.
pub(crate) fn lay_out_projects(input: &LayoutInput<'_>, stop: &Stop<'_>) -> Option<FlatLayout> {
    let one;
    let model = if input.model.grounds.is_empty() {
        one = DialModel {
            grounds: vec![Ground {
                project_id: input.model.project_id.clone(),
                domain_ids: input.order.to_vec(),
            }],
            ..input.model.clone()
        };
        &one
    } else {
        input.model
    };
    let input = &LayoutInput { model, ..*input };
    let area = input.frame.and_then(|f| f.area_px);
    let grounds = &Grounds {
        input,
        parts: &parts_of(model),
        area: area.unwrap_or(AreaPx {
            width: input.tokens.aspect,
            height: 1.0,
        }),
        stop,
    };
    let full = FitFrame::of(input.frame);
    let rows = input.frame.and_then(|f| f.compact_titles.as_ref());
    let rows = rows.map(|titles| FitFrame {
        titles: Some(titles),
        ..full
    });
    if let Some(pins) = input.pins {
        let compact =
            pins.compact_titles || (rows.is_some() && grounds.captions_outgrow(full, pins));
        let frame = rows.filter(|_| compact).unwrap_or(full);
        if let Some(pass) = as_shown(grounds, pins, frame) {
            return Some(pass.into_layout(area, compact));
        }
    }
    if model.first_leads {
        let alone = Alone::of(grounds)?;
        let compact = alone.layout.compact_titles;
        let frame = rows.filter(|_| compact).unwrap_or(full);
        return Some(beside_the_first(grounds, &alone, frame)?.into_layout(area, compact));
    }
    let with_captions = side_by_side(grounds, full)?;
    let Some(rows) = rows else {
        return Some(with_captions.into_layout(area, false));
    };
    let names_alone = side_by_side(grounds, rows)?;
    let captions =
        with_captions.holds() && with_captions.cost() <= names_alone.cost() * COMPACT_TITLE_GAIN;
    Some(if captions {
        with_captions.into_layout(area, false)
    } else {
        names_alone.into_layout(area, true)
    })
}

/// Every ground where its forces would start, in one row a channel apart, the concepts in no domain
/// with the last. O(what the seeded layout of each costs).
pub(crate) fn seeded_projects(
    model: &DialModel,
    tokens: &LayoutTokens,
    frame: Option<&Frame>,
) -> FlatLayout {
    let mut parts = parts_of(model);
    if let Some(last) = parts.last_mut() {
        last.model.orphan_ids.clone_from(&model.orphan_ids);
    }
    let mut out: Option<FlatLayout> = None;
    for part in parts {
        let mut next = seeded_flat_layout(&part.model, &part.ground.domain_ids, tokens, frame);
        let Some(row) = &mut out else {
            out = Some(next);
            continue;
        };
        let by = Point {
            x: row.extent.max_x + tokens.project_channel_px - next.extent.min_x,
            y: 0.0,
        };
        for (_, at) in next.positions.iter_mut().chain(&mut next.item_at) {
            *at = shifted(*at, by);
        }
        for cluster in &mut next.clusters {
            cluster.centre = shifted(cluster.centre, by);
        }
        row.extent = joined(row.extent, moved(next.extent, by));
        row.positions.append(&mut next.positions);
        row.item_at.append(&mut next.item_at);
        row.clusters.append(&mut next.clusters);
        row.orphan_ids.append(&mut next.orphan_ids);
    }
    out.unwrap_or_else(|| seeded_flat_layout(&DialModel::default(), &[], tokens, frame))
}
