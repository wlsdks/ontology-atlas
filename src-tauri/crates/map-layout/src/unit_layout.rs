//! The organization map laid out by unit (`docs/specs/2026-12-05-organization-map-questions.md`,
//! the revision where the Map takes the codebase map's stage): every unit a hub with its own
//! documents gathered beside it, the units of one family in one row, families apart, and at rest
//! no line from a hub to its own document passing behind a word or under a mark.
//!
//! 1. **A tile per hub.** A unit's members (the documents whose home it is) stand above its mark
//!    in two columns. Each member takes the side its links outside the tile pull toward (the x
//!    part of the sum of unit vectors from the hub to what they reach); one with no such pull
//!    fills the shorter column, and a column holds at most half the members, or three while
//!    there are three or fewer. The lowest rank (roles) stands nearest the hub, then by rank
//!    and id. Row `i` of a column stands at `(±(c − LEAN·i), −(a + s·i))` about the hub: the
//!    row step `s` clears a mark and a title of the tallest member, the first row `a` clears
//!    the hub's line, and `c` is the least column offset at which every spoke (the straight
//!    segment from the hub to a member) passes every other member's mark by its reach and a
//!    margin. A spoke to row `j` passes row `i < j` at a distance of `(j − i)(c·s + LEAN·a) /
//!    |P_j|`, which tends to `(j − i)·s` as `c` grows, so a `c` exists and is found by growing
//!    it. Titles face outward, and a spoke at the height of a nearer member's title is left of
//!    that member's mark, so no spoke reaches a title. The hub's own title block sits under its
//!    mark, where no spoke goes.
//! 2. **A row per family.** A top-level unit and every unit below it (by `parent`) are one
//!    group: their hubs on one line, the parent in the middle, its children split left and
//!    right by where their links pull (one child alone on the side it pulls to), each child's
//!    own children further out on its side. Neighbouring tiles keep `ROW_GAP` between their
//!    boxes, and any two hubs stand more than twice the larger tile's reach apart, so every
//!    member is nearer its own hub than any other.
//! 3. **Loose groups.** Documents with no home that link one another form a group around the
//!    most linked of them (the least id among equals), laid out as a tile with it as the hub.
//! 4. **Groups placed one at a time.** The most linked group goes first, then always the group
//!    with the most links to those already down. Each tries the spot that makes its links to
//!    placed groups shortest, and spots along every side of each placed group it links to (or
//!    of the whole picture when it links to none), `GROUP_CLEAR` away. A spot is taken only
//!    when its box keeps `GROUP_CLEAR` from every placed box and its hubs keep the reach rule
//!    of step 2 with every placed hub. Its price is the total length of its links to placed
//!    groups, plus `GATHER_COST` per unit of distance from the placed picture's centre (so a
//!    group with no links still gathers), plus `TALL_COST` per unit of width the picture would
//!    fall short of `WIDE_GOAL` times its height (the stage is a landscape window), plus `CROSSING_COST` for each of its links that
//!    crosses a third group's box and each placed link that crosses its box; the cheapest wins,
//!    the first tried among equals. When no spot is free the group goes right of everything.
//! 5. **Lone and unlinked documents.** A document with no home linked only to documents in
//!    groups goes to the nearest free place to the mean of what it links, on rings stepping
//!    out `RING_STEP` at a time, keeping `LONE_CLEAR` from every box, title right or else left.
//!    Documents with no links at all line up under the picture, left to right, wrapping at the
//!    picture's width.
//! 6. **Twice.** Steps 1 to 5 run once with no pulls (every side by balance alone) and again
//!    with the pulls the first run's positions give.
//! 7. **Held positions.** A held document keeps its slot in the fresh layout, so the picture is
//!    the same whether or not anything is held; the fresh layout is then moved by the median
//!    offset between the held documents' fresh and held positions, each held document is put
//!    exactly where it was held, its title on its fresh side or the first of right, left and
//!    under that no other held document covers, and any free document whose mark or title then
//!    overlaps another's moves to the nearest free place (step 5's search).
//!
//! Cost, for N documents, L links, U units, G groups, and m the members of the largest unit:
//! sorting O((N + L) log(N + L)); tiles O(N log N + U·m·log c) (the column offset grows by a
//! tenth a try, each try O(m)); rows O(U log U); placement O(G · (spots · G + PRICED_SPOTS ·
//! (L_g · G + L))) where spots is 1 + 28 per linked placed group, at most O(G² · 28 · G) for a
//! group linked to every other; lone documents O(RING_TRIES) grid probes each, a probe
//! touching the few grid cells a mark or title covers. At 2,000 documents in 200 units, with
//! G ≤ 200 and L ≈ 4,000, that is tens of millions of box and segment tests at most: well under
//! a frame budget's worth of seconds, without a hash-map iteration, a random number or a clock.
//! Every coordinate comes from `+ − × ÷`, `sqrt` (correctly rounded everywhere) and `libm`,
//! so the same input gives the same bytes on every platform, in any input order.

use std::collections::HashMap;
use std::f64::consts::PI;

use crate::seed::by_id;
use crate::{Bounds, Point};

/// The clear space kept between two things inside a tile, in layout units.
const MARGIN: f64 = 6.0;
/// From a mark's reach to its title beside it.
const TITLE_GAP: f64 = 5.0;
/// From a hub's mark's reach to its title block under it.
const BLOCK_GAP: f64 = 8.0;
/// How much further in each row of a column stands than the row under it.
const LEAN: f64 = 10.0;
/// Room between a hub's mark and the nearest member's, beyond their reaches and a margin.
const COLUMN_ROOM: f64 = 20.0;
/// A member pulls to a side when the x part of its outside pull is beyond this.
const SIDE_PULL: f64 = 0.05;
/// The most tries at growing a column's offset; it settles in far fewer (step 1).
const COLUMN_TRIES: u32 = 400;
/// The clear space between two tiles of a row.
const ROW_GAP: f64 = 44.0;
/// The clear space kept between two groups' boxes.
const GROUP_CLEAR: f64 = 80.0;
/// A link that crosses a third group's box costs this much link length.
const CROSSING_COST: f64 = 400.0;
/// Each unit of distance from the placed picture's centre costs this much link length.
const GATHER_COST: f64 = 0.05;
/// The picture should be at least this many times as wide as it is tall, the map's stage being a
/// landscape window; each unit of width it falls short of that after a spot costs `TALL_COST`.
const WIDE_GOAL: f64 = 1.6;
const TALL_COST: f64 = 0.5;
/// A link crosses a box when it passes inside the box shrunk by this much on every side.
const CROSSING_INSET: f64 = 12.0;
/// The cheapest spots by length and gathering, which are then priced for crossings.
const PRICED_SPOTS: usize = 12;
/// Spots tried along each side of a placed group, beyond the first.
const SLIDES: u32 = 6;
/// The clear space a lone document keeps from every box.
const LONE_CLEAR: f64 = 16.0;
/// How far each ring of the free-place search steps out.
const RING_STEP: f64 = 24.0;
/// Places the free-place search tries before the document goes right of everything.
const RING_TRIES: usize = 3000;
/// The clear space around each document in the row of unlinked ones, and above that row.
const SHELF_GAP: f64 = 36.0;
/// The row of unlinked documents wraps at the picture's width, or at this when it is narrower.
const SHELF_WIDTH_MIN: f64 = 1200.0;
/// A cell of the free-place search's grid.
const CELL: f64 = 128.0;
/// A rounding allowance for distances the layout set exactly.
const EPSILON: f64 = 1e-6;
const ORIGIN: Point = Point { x: 0.0, y: 0.0 };

/// How a document stands in the layout.
#[derive(Clone, Debug, PartialEq)]
pub enum UnitPlace {
    /// A unit: a hub, part of `parent` when that names another unit of the input.
    Hub { parent: Option<String> },
    /// Any other document, beside `home` when that names a unit of the input. A lower `rank`
    /// stands nearer the hub.
    Member { home: Option<String>, rank: u8 },
}

/// A title's box, in layout units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TitleSize {
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct UnitLayoutDocument {
    pub id: String,
    pub place: UnitPlace,
    /// How far the mark reaches from its centre, in layout units, every ring it wears included.
    pub mark: f64,
    pub title: TitleSize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct UnitLayoutLink {
    pub from: String,
    pub to: String,
}

#[derive(Clone, Debug, Default)]
pub struct UnitLayoutInput {
    pub documents: Vec<UnitLayoutDocument>,
    /// A link naming an unknown document or its own document is ignored.
    pub links: Vec<UnitLayoutLink>,
    /// Positions already shown, by id; an id that is not a document is ignored.
    pub held: HashMap<String, Point>,
}

/// Where a document's title stands: beside its mark (a member faces away from its hub), or under
/// it (a hub's title block).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TitleSide {
    Right,
    Left,
    Below,
}

#[derive(Clone, Debug, PartialEq)]
pub struct PlacedDocument {
    pub id: String,
    pub at: Point,
    pub title: TitleSide,
}

/// A group as laid out: a top-level unit's family, or a loose group named by its most linked
/// document. Its bounds are the fresh layout's, before held positions.
#[derive(Clone, Debug, PartialEq)]
pub struct PlacedGroup {
    pub id: String,
    pub bounds: Bounds,
}

#[derive(Clone, Debug, PartialEq)]
pub struct UnitLayout {
    /// Every document, by id in the order ids sort in.
    pub documents: Vec<PlacedDocument>,
    /// Families first, by their top-level unit's id, then loose groups by their hub's id.
    pub groups: Vec<PlacedGroup>,
    /// Every mark and title; all zero when there is no document.
    pub extent: Bounds,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
}

impl Rect {
    fn around(at: Point, reach: f64) -> Self {
        Self {
            l: at.x - reach,
            t: at.y - reach,
            r: at.x + reach,
            b: at.y + reach,
        }
    }

    fn moved(self, by: Point) -> Self {
        Self {
            l: self.l + by.x,
            t: self.t + by.y,
            r: self.r + by.x,
            b: self.b + by.y,
        }
    }

    fn union(self, other: Self) -> Self {
        Self {
            l: self.l.min(other.l),
            t: self.t.min(other.t),
            r: self.r.max(other.r),
            b: self.b.max(other.b),
        }
    }

    fn grown(self, by: f64) -> Self {
        Self {
            l: self.l - by,
            t: self.t - by,
            r: self.r + by,
            b: self.b + by,
        }
    }

    fn width(self) -> f64 {
        self.r - self.l
    }

    fn height(self) -> f64 {
        self.b - self.t
    }

    fn centre(self) -> Point {
        Point {
            x: (self.l + self.r) / 2.0,
            y: (self.t + self.b) / 2.0,
        }
    }

    /// The two come closer than `gap` on both axes.
    fn overlaps(self, other: Self, gap: f64) -> bool {
        self.l < other.r + gap
            && other.l < self.r + gap
            && self.t < other.b + gap
            && other.t < self.b + gap
    }

    /// The gap between the two along the axis where they are furthest apart; negative inside.
    fn gap_to(self, other: Self) -> f64 {
        (other.l - self.r)
            .max(self.l - other.r)
            .max(other.t - self.b)
            .max(self.t - other.b)
    }

    fn bounds(self) -> Bounds {
        Bounds {
            min_x: self.l,
            min_y: self.t,
            max_x: self.r,
            max_y: self.b,
        }
    }
}

fn union_all(rects: impl IntoIterator<Item = Rect>) -> Option<Rect> {
    rects.into_iter().reduce(Rect::union)
}

fn plus(a: Point, b: Point) -> Point {
    Point {
        x: a.x + b.x,
        y: a.y + b.y,
    }
}

fn minus(a: Point, b: Point) -> Point {
    Point {
        x: a.x - b.x,
        y: a.y - b.y,
    }
}

fn length(p: Point) -> f64 {
    (p.x * p.x + p.y * p.y).sqrt()
}

/// Where a title stands for a mark of `mark` reach at `at`: beside it `TITLE_GAP` out and
/// centred on its line, or under it `BLOCK_GAP` down and centred on its column. The organization
/// map draws a title in this box; the layout keeps the box clear.
pub fn title_bounds(at: Point, mark: f64, title: TitleSize, side: TitleSide) -> Bounds {
    title_rect(at, mark, title, side).bounds()
}

fn title_rect(at: Point, mark: f64, title: TitleSize, side: TitleSide) -> Rect {
    match side {
        TitleSide::Right => {
            let l = at.x + mark + TITLE_GAP;
            Rect {
                l,
                t: at.y - title.height / 2.0,
                r: l + title.width,
                b: at.y + title.height / 2.0,
            }
        }
        TitleSide::Left => {
            let r = at.x - mark - TITLE_GAP;
            Rect {
                l: r - title.width,
                t: at.y - title.height / 2.0,
                r,
                b: at.y + title.height / 2.0,
            }
        }
        TitleSide::Below => {
            let t = at.y + mark + BLOCK_GAP;
            Rect {
                l: at.x - title.width / 2.0,
                t,
                r: at.x + title.width / 2.0,
                b: t + title.height,
            }
        }
    }
}

/// A document numbered by id order.
struct Doc<'a> {
    id: &'a str,
    hub: bool,
    parent: Option<usize>,
    home: Option<usize>,
    rank: u8,
    mark: f64,
    title: TitleSize,
    held: Option<Point>,
}

impl Doc<'_> {
    fn mark_rect(&self, at: Point) -> Rect {
        Rect::around(at, self.mark)
    }

    fn title_rect(&self, at: Point, side: TitleSide) -> Rect {
        title_rect(at, self.mark, self.title, side)
    }
}

/// Who stands with whom, which no pull changes.
struct Structure {
    /// Each hub's members, by id.
    members: Vec<Vec<usize>>,
    /// Each unit's child units, by id.
    children: Vec<Vec<usize>>,
    /// Top-level units, by id.
    tops: Vec<usize>,
    /// Loose groups: their hub and members, by the hub's id.
    loose: Vec<(usize, Vec<usize>)>,
    lone: Vec<usize>,
    unlinked: Vec<usize>,
}

/// A spot in a tile or group: the document, where it stands about the origin, its title's side.
#[derive(Clone, Copy)]
struct Spot {
    doc: usize,
    at: Point,
    side: TitleSide,
}

struct Tile {
    spots: Vec<Spot>,
    bbox: Rect,
    /// The farthest member's distance from the hub.
    reach: f64,
}

struct GroupPlan {
    id: usize,
    spots: Vec<Spot>,
    /// Each tile's hub and reach.
    hubs: Vec<(Point, f64)>,
    /// The union of its tiles' boxes, about the top hub.
    bbox: Rect,
}

/// One run of steps 1 to 5.
struct Arrangement {
    at: Vec<Point>,
    side: Vec<TitleSide>,
    /// The hub of the tile each document stands in.
    tile_of: Vec<Option<usize>>,
    group_of: Vec<Option<usize>>,
    groups: Vec<(usize, Rect)>,
}

fn break_cycles(docs: &mut [Doc]) {
    // 0 not yet walked, 1 on the current walk, 2 settled.
    let mut state = vec![0_u8; docs.len()];
    for start in 0..docs.len() {
        let mut path: Vec<usize> = Vec::new();
        let mut at = Some(start);
        while let Some(unit) = at {
            match state.get(unit) {
                Some(0) => {}
                Some(1) => {
                    let begins = path.iter().position(|&p| p == unit).unwrap_or(0);
                    let least = path.get(begins..).and_then(|cycle| cycle.iter().min());
                    if let Some(doc) = least.and_then(|&least| docs.get_mut(least)) {
                        doc.parent = None;
                    }
                    break;
                }
                _ => break,
            }
            if let Some(mark) = state.get_mut(unit) {
                *mark = 1;
            }
            path.push(unit);
            at = docs.get(unit).and_then(|doc| doc.parent);
        }
        for walked in path {
            if let Some(mark) = state.get_mut(walked) {
                *mark = 2;
            }
        }
    }
}

fn structure(docs: &[Doc], neighbours: &[Vec<usize>]) -> Structure {
    let count = docs.len();
    let mut members = vec![Vec::new(); count];
    let mut children = vec![Vec::new(); count];
    let mut tops = Vec::new();
    for (at, doc) in docs.iter().enumerate() {
        if doc.hub {
            match doc.parent.and_then(|parent| children.get_mut(parent)) {
                Some(siblings) => siblings.push(at),
                None => tops.push(at),
            }
        } else if let Some(list) = doc.home.and_then(|home| members.get_mut(home)) {
            list.push(at);
        }
    }
    let homeless = |at: usize| {
        docs.get(at)
            .is_some_and(|doc| !doc.hub && doc.home.is_none())
    };
    let mut seen = vec![false; count];
    let (mut loose, mut lone, mut unlinked) = (Vec::new(), Vec::new(), Vec::new());
    for start in 0..count {
        if !homeless(start) || seen.get(start).copied().unwrap_or(true) {
            continue;
        }
        let mut component = vec![start];
        if let Some(flag) = seen.get_mut(start) {
            *flag = true;
        }
        let mut next = 0;
        while let Some(&at) = component.get(next) {
            next += 1;
            for &other in neighbours.get(at).map(Vec::as_slice).unwrap_or(&[]) {
                if homeless(other) && !seen.get(other).copied().unwrap_or(true) {
                    if let Some(flag) = seen.get_mut(other) {
                        *flag = true;
                    }
                    component.push(other);
                }
            }
        }
        component.sort_unstable();
        let degree = |at: usize| neighbours.get(at).map_or(0, Vec::len);
        if component.len() >= 2 {
            let centre = component
                .iter()
                .copied()
                .max_by(|&a, &b| degree(a).cmp(&degree(b)).then(b.cmp(&a)))
                .unwrap_or(start);
            component.retain(|&at| at != centre);
            loose.push((centre, component));
        } else if degree(start) > 0 {
            lone.push(start);
        } else {
            unlinked.push(start);
        }
    }
    loose.sort_by_key(|(centre, _)| *centre);
    Structure {
        members,
        children,
        tops,
        loose,
        lone,
        unlinked,
    }
}

/// The least column offset, from `start`, at which a spoke to any of `rows` rows clears the
/// marks of the others by `need` (step 1).
fn column_offset(start: f64, step: f64, first: f64, rows: usize, need: f64) -> f64 {
    let clears = |c: f64| {
        (0..rows).all(|row| {
            let row = row as f64;
            let reach = length(Point {
                x: c - LEAN * row,
                y: first + step * row,
            });
            c * step + LEAN * first >= need * reach
        })
    };
    let mut c = start;
    for _ in 0..COLUMN_TRIES {
        if clears(c) {
            break;
        }
        c = c * 1.1 + 1.0;
    }
    c
}

fn build_tile(hub: usize, members: &[usize], docs: &[Doc], pull: &[f64]) -> Tile {
    let doc = |at: usize| docs.get(at);
    let pull_of = |at: usize| pull.get(at).copied().unwrap_or(0.0);
    let rank_order = |list: &mut Vec<usize>| {
        list.sort_by(|&a, &b| {
            let rank = |at: usize| doc(at).map_or(u8::MAX, |d| d.rank);
            rank(a).cmp(&rank(b)).then(a.cmp(&b))
        });
    };
    let mut ordered = members.to_vec();
    rank_order(&mut ordered);
    let (mut right, mut left, mut either) = (Vec::new(), Vec::new(), Vec::new());
    for &member in &ordered {
        let pulled = pull_of(member);
        if pulled > SIDE_PULL {
            right.push(member);
        } else if pulled < -SIDE_PULL {
            left.push(member);
        } else {
            either.push(member);
        }
    }
    for member in either {
        if right.len() <= left.len() {
            right.push(member);
        } else {
            left.push(member);
        }
    }
    let cap = 3.max(ordered.len().div_ceil(2));
    for from_right in [true, false] {
        loop {
            let (full, other) = if from_right {
                (&mut right, &mut left)
            } else {
                (&mut left, &mut right)
            };
            if full.len() <= cap {
                break;
            }
            // The weakest pull leaves; the farthest from the hub among equals.
            let weakest = full
                .iter()
                .enumerate()
                .min_by(|(i, &a), (j, &b)| {
                    pull_of(a).abs().total_cmp(&pull_of(b).abs()).then(j.cmp(i))
                })
                .map(|(at, _)| at);
            match weakest {
                Some(at) => {
                    let moved = full.remove(at);
                    other.push(moved);
                }
                None => break,
            }
        }
    }
    rank_order(&mut right);
    rank_order(&mut left);

    let hub_doc = doc(hub);
    let hub_mark = hub_doc.map_or(0.0, |d| d.mark);
    let widest_mark = ordered
        .iter()
        .filter_map(|&m| doc(m))
        .map(|d| d.mark)
        .fold(0.0, f64::max);
    let tallest_title = ordered
        .iter()
        .filter_map(|&m| doc(m))
        .map(|d| d.title.height)
        .fold(0.0, f64::max);
    let step = (2.0 * widest_mark)
        .max(widest_mark + tallest_title / 2.0)
        .max(tallest_title)
        + MARGIN;
    let first = widest_mark.max(tallest_title / 2.0) + MARGIN;
    let rows = right.len().max(left.len());
    let lean_room = LEAN * rows.saturating_sub(1) as f64;
    let c = column_offset(
        hub_mark + widest_mark + MARGIN + COLUMN_ROOM + lean_room,
        step,
        first,
        rows,
        widest_mark + MARGIN,
    );

    let mut spots = vec![Spot {
        doc: hub,
        at: ORIGIN,
        side: TitleSide::Below,
    }];
    let mut reach: f64 = 0.0;
    for (column, sign, side) in [
        (&right, 1.0, TitleSide::Right),
        (&left, -1.0, TitleSide::Left),
    ] {
        for (row, &member) in column.iter().enumerate() {
            let row = row as f64;
            let at = Point {
                x: sign * (c - LEAN * row),
                y: -(first + step * row),
            };
            reach = reach.max(length(at));
            spots.push(Spot {
                doc: member,
                at,
                side,
            });
        }
    }
    let bbox = union_all(spots.iter().filter_map(|spot| {
        let d = doc(spot.doc)?;
        Some(d.mark_rect(spot.at).union(d.title_rect(spot.at, spot.side)))
    }))
    .unwrap_or(Rect::around(ORIGIN, 0.0));
    Tile { spots, bbox, reach }
}

/// Step 2: a top-level unit's family in one row.
fn build_row(
    top: usize,
    tiles: &[Option<Tile>],
    structure: &Structure,
    child_pull: &[f64],
) -> GroupPlan {
    let tile = |unit: usize| tiles.get(unit).and_then(Option::as_ref);
    let area = |unit: usize| tile(unit).map_or(0.0, |t| t.bbox.width() * t.bbox.height());
    let pull_of = |unit: usize| child_pull.get(unit).copied().unwrap_or(0.0);
    let sorted_children = |unit: usize| {
        let mut list = structure.children.get(unit).cloned().unwrap_or_default();
        list.sort_by(|&a, &b| {
            pull_of(a)
                .total_cmp(&pull_of(b))
                .then(area(b).total_cmp(&area(a)))
                .then(a.cmp(&b))
        });
        list
    };
    let mut plan = GroupPlan {
        id: top,
        spots: Vec::new(),
        hubs: Vec::new(),
        bbox: Rect::around(ORIGIN, 0.0),
    };
    let put = |plan: &mut GroupPlan, unit: usize, x: f64| {
        let Some(t) = tile(unit) else {
            return;
        };
        let by = Point { x, y: 0.0 };
        plan.spots.extend(t.spots.iter().map(|spot| Spot {
            at: plus(spot.at, by),
            ..*spot
        }));
        plan.hubs.push((by, t.reach));
    };
    let Some(top_tile) = tile(top) else {
        return plan;
    };
    put(&mut plan, top, 0.0);
    let (mut right_edge, mut left_edge) = (top_tile.bbox.r, top_tile.bbox.l);
    let mut last_right = (0.0, top_tile.reach);
    let mut last_left = (0.0, top_tile.reach);
    let mut bbox = top_tile.bbox;
    let kids = sorted_children(top);
    let count = kids.len();
    for (at, &kid) in kids.iter().enumerate() {
        let rightward = if count == 1 {
            pull_of(kid) >= 0.0
        } else {
            2 * at >= count
        };
        let mut stack = vec![kid];
        while let Some(unit) = stack.pop() {
            let Some(t) = tile(unit) else {
                continue;
            };
            let x = if rightward {
                let x = (right_edge + ROW_GAP - t.bbox.l)
                    .max(last_right.0 + 2.0 * t.reach.max(last_right.1) + MARGIN);
                right_edge = x + t.bbox.r;
                last_right = (x, t.reach);
                x
            } else {
                let x = (left_edge - ROW_GAP - t.bbox.r)
                    .min(last_left.0 - 2.0 * t.reach.max(last_left.1) - MARGIN);
                left_edge = x + t.bbox.l;
                last_left = (x, t.reach);
                x
            };
            put(&mut plan, unit, x);
            bbox = bbox.union(t.bbox.moved(Point { x, y: 0.0 }));
            let mut grandchildren = sorted_children(unit);
            grandchildren.reverse();
            stack.extend(grandchildren);
        }
    }
    plan.bbox = bbox;
    plan
}

/// Whether segment `a`-`b` passes through `rect` (Liang-Barsky clipping).
fn crosses(a: Point, b: Point, rect: Rect) -> bool {
    if rect.l > rect.r || rect.t > rect.b {
        return false;
    }
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let (mut enter, mut leave) = (0.0_f64, 1.0_f64);
    for (p, q) in [
        (-dx, a.x - rect.l),
        (dx, rect.r - a.x),
        (-dy, a.y - rect.t),
        (dy, rect.b - a.y),
    ] {
        if p == 0.0 {
            if q < 0.0 {
                return false;
            }
            continue;
        }
        let ratio = q / p;
        if p < 0.0 {
            if ratio > leave {
                return false;
            }
            enter = enter.max(ratio);
        } else {
            if ratio < enter {
                return false;
            }
            leave = leave.min(ratio);
        }
    }
    true
}

/// A link between two groups, by its ends' places in their groups.
struct GroupLink {
    groups: (usize, usize),
    ends: (Point, Point),
}

/// Step 4: each group's offset.
fn place_groups(plans: &[GroupPlan], links: &[GroupLink]) -> Vec<Point> {
    let count = plans.len();
    let mut links_of: Vec<Vec<usize>> = vec![Vec::new(); count];
    for (at, link) in links.iter().enumerate() {
        for group in [link.groups.0, link.groups.1] {
            if let Some(list) = links_of.get_mut(group) {
                list.push(at);
            }
        }
    }
    let total = |group: usize| links_of.get(group).map_or(0, Vec::len);
    let area = |group: usize| {
        plans
            .get(group)
            .map_or(0.0, |p| p.bbox.width() * p.bbox.height())
    };
    let widest_reach = plans
        .iter()
        .flat_map(|plan| plan.hubs.iter().map(|hub| hub.1))
        .fold(0.0, f64::max);
    let mut offset: Vec<Option<Point>> = vec![None; count];
    let mut to_placed = vec![0_usize; count];
    let mut placed_links: Vec<usize> = Vec::new();
    for _ in 0..count {
        let next = (0..count)
            .filter(|&group| offset.get(group).is_some_and(Option::is_none))
            .max_by(|&a, &b| {
                let linked = |g: usize| to_placed.get(g).copied().unwrap_or(0);
                linked(a)
                    .cmp(&linked(b))
                    .then(total(a).cmp(&total(b)))
                    .then(area(a).total_cmp(&area(b)))
                    .then(b.cmp(&a))
            });
        let Some(next) = next else {
            break;
        };
        let at = best_spot(
            next,
            plans,
            links,
            &links_of,
            &offset,
            &placed_links,
            widest_reach,
        );
        if let Some(slot) = offset.get_mut(next) {
            *slot = Some(at);
        }
        for &link in links_of.get(next).map(Vec::as_slice).unwrap_or(&[]) {
            let Some(l) = links.get(link) else {
                continue;
            };
            let other = if l.groups.0 == next {
                l.groups.1
            } else {
                l.groups.0
            };
            if offset.get(other).is_some_and(Option::is_some) {
                placed_links.push(link);
            } else if let Some(n) = to_placed.get_mut(other) {
                *n += 1;
            }
        }
    }
    offset.into_iter().map(|at| at.unwrap_or(ORIGIN)).collect()
}

fn best_spot(
    next: usize,
    plans: &[GroupPlan],
    links: &[GroupLink],
    links_of: &[Vec<usize>],
    offset: &[Option<Point>],
    placed_links: &[usize],
    widest_reach: f64,
) -> Point {
    let Some(plan) = plans.get(next) else {
        return ORIGIN;
    };
    let placed: Vec<(usize, Point)> = offset
        .iter()
        .enumerate()
        .filter_map(|(group, at)| at.map(|at| (group, at)))
        .collect();
    let world_box = |group: usize, at: Point| plans.get(group).map(|p| p.bbox.moved(at));
    let placed_boxes: Vec<(usize, Rect)> = placed
        .iter()
        .filter_map(|&(group, at)| Some((group, world_box(group, at)?)))
        .collect();
    let Some(picture) = union_all(placed_boxes.iter().map(|(_, rect)| *rect)) else {
        return ORIGIN;
    };
    let offset_of = |group: usize| offset.get(group).copied().flatten();
    // Each of its links to a placed group: its own end about its origin, the other end in place.
    let mine: Vec<(Point, Point, usize)> = links_of
        .get(next)
        .map(Vec::as_slice)
        .unwrap_or(&[])
        .iter()
        .filter_map(|&link| {
            let l = links.get(link)?;
            let (own, other, other_group) = if l.groups.0 == next {
                (l.ends.0, l.ends.1, l.groups.1)
            } else {
                (l.ends.1, l.ends.0, l.groups.0)
            };
            Some((own, plus(other, offset_of(other_group)?), other_group))
        })
        .collect();
    let mut anchors: Vec<usize> = mine.iter().map(|m| m.2).collect();
    anchors.sort_unstable();
    anchors.dedup();
    let anchor_boxes: Vec<Rect> = if anchors.is_empty() {
        vec![picture]
    } else {
        anchors
            .iter()
            .filter_map(|&group| world_box(group, offset_of(group)?))
            .collect()
    };
    let b = plan.bbox;
    let mut spots: Vec<Point> = Vec::new();
    if !mine.is_empty() {
        let n = mine.len() as f64;
        let sum = mine.iter().fold(ORIGIN, |sum, (own, other, _)| {
            plus(sum, minus(*other, *own))
        });
        spots.push(Point {
            x: sum.x / n,
            y: sum.y / n,
        });
    }
    for anchor in &anchor_boxes {
        for slide in 0..=SLIDES {
            let share = f64::from(slide) / f64::from(SLIDES);
            let top = anchor.t - b.height() + (anchor.height() + b.height()) * share;
            let left = anchor.l - b.width() + (anchor.width() + b.width()) * share;
            spots.push(Point {
                x: anchor.r + GROUP_CLEAR - b.l,
                y: top - b.t,
            });
            spots.push(Point {
                x: anchor.l - GROUP_CLEAR - b.r,
                y: top - b.t,
            });
            spots.push(Point {
                x: left - b.l,
                y: anchor.b + GROUP_CLEAR - b.t,
            });
            spots.push(Point {
                x: left - b.l,
                y: anchor.t - GROUP_CLEAR - b.b,
            });
        }
    }
    let hubs_clear = |at: Point| {
        placed.iter().all(|&(group, there)| {
            let Some(other) = plans.get(group) else {
                return true;
            };
            if b.moved(at).gap_to(other.bbox.moved(there)) > 2.0 * widest_reach + MARGIN {
                return true;
            }
            plan.hubs.iter().all(|&(hub, reach)| {
                other.hubs.iter().all(|&(their, their_reach)| {
                    let apart = length(minus(plus(hub, at), plus(their, there)));
                    apart >= 2.0 * reach.max(their_reach) + MARGIN - EPSILON
                })
            })
        })
    };
    let free = |at: Point| {
        let mine = b.moved(at);
        placed_boxes
            .iter()
            .all(|(_, other)| !mine.overlaps(*other, GROUP_CLEAR - EPSILON))
            && hubs_clear(at)
    };
    let centre = picture.centre();
    let base_cost = |at: Point| {
        let lengths: f64 = mine
            .iter()
            .map(|(own, other, _)| length(minus(plus(*own, at), *other)))
            .sum();
        let grown = picture.union(b.moved(at));
        let too_tall = (grown.height() * WIDE_GOAL - grown.width()).max(0.0);
        lengths + GATHER_COST * length(minus(b.moved(at).centre(), centre)) + TALL_COST * too_tall
    };
    let mut priced: Vec<(f64, usize, Point)> = spots
        .iter()
        .enumerate()
        .filter(|(_, &at)| free(at))
        .map(|(order, &at)| (base_cost(at), order, at))
        .collect();
    priced.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    priced.truncate(PRICED_SPOTS);
    let inset = |rect: Rect| rect.grown(-CROSSING_INSET);
    let crossings = |at: Point| {
        let mut count = 0_usize;
        for (own, other, other_group) in &mine {
            let from = plus(*own, at);
            count += placed_boxes
                .iter()
                .filter(|(group, rect)| {
                    *group != *other_group && crosses(from, *other, inset(*rect))
                })
                .count();
        }
        let mine_box = inset(b.moved(at));
        for &link in placed_links {
            let Some(l) = links.get(link) else {
                continue;
            };
            let (Some(a), Some(z)) = (offset_of(l.groups.0), offset_of(l.groups.1)) else {
                continue;
            };
            if crosses(plus(l.ends.0, a), plus(l.ends.1, z), mine_box) {
                count += 1;
            }
        }
        count as f64
    };
    let best = priced
        .into_iter()
        .map(|(cost, order, at)| (cost + CROSSING_COST * crossings(at), order, at))
        .min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    match best {
        Some((_, _, at)) => at,
        // Right of everything, far enough that no hub comes near another.
        None => Point {
            x: picture.r + GROUP_CLEAR + 2.0 * widest_reach + MARGIN - b.l,
            y: picture.t - b.t,
        },
    }
}

/// The boxes a free-place search keeps clear of, in a grid of `CELL` squares.
#[derive(Default)]
struct Grid {
    cells: HashMap<(i64, i64), Vec<usize>>,
    rects: Vec<(usize, Rect)>,
}

impl Grid {
    fn cell(value: f64) -> i64 {
        // A saturating cast: a cell key, never a coordinate.
        libm::floor(value / CELL) as i64
    }

    fn keys(rect: Rect) -> impl Iterator<Item = (i64, i64)> {
        let (l, r) = (Self::cell(rect.l), Self::cell(rect.r));
        let (t, b) = (Self::cell(rect.t), Self::cell(rect.b));
        (l..=r).flat_map(move |x| (t..=b).map(move |y| (x, y)))
    }

    /// Adds `rect` for `owner`, whose own boxes never block it.
    fn insert(&mut self, owner: usize, rect: Rect) {
        let at = self.rects.len();
        self.rects.push((owner, rect));
        for key in Self::keys(rect) {
            self.cells.entry(key).or_default().push(at);
        }
    }

    fn clear(&self, owner: usize, rect: Rect, gap: f64) -> bool {
        Self::keys(rect.grown(gap)).all(|key| {
            self.cells.get(&key).is_none_or(|list| {
                list.iter().all(|&at| {
                    self.rects.get(at).is_none_or(|&(other_owner, other)| {
                        other_owner == owner || !rect.overlaps(other, gap)
                    })
                })
            })
        })
    }
}

/// The nearest place to `from` on rings `RING_STEP` apart where `doc`'s mark and its title on one
/// of `sides` keep `gap` from every box in `grid`; `None` after `RING_TRIES` places.
fn free_place(
    grid: &Grid,
    owner: usize,
    doc: &Doc,
    from: Point,
    sides: &[TitleSide],
    gap: f64,
) -> Option<(Point, TitleSide)> {
    let fits = |at: Point| {
        if !grid.clear(owner, doc.mark_rect(at), gap) {
            return None;
        }
        sides
            .iter()
            .copied()
            .find(|&side| grid.clear(owner, doc.title_rect(at, side), gap))
            .map(|side| (at, side))
    };
    let mut tried = 0_usize;
    let mut ring = 0_u32;
    while tried < RING_TRIES {
        let places = if ring == 0 { 1 } else { 8 * ring };
        for k in 0..places {
            tried += 1;
            let angle = 2.0 * PI * f64::from(k) / f64::from(places);
            let reach = RING_STEP * f64::from(ring);
            let at = Point {
                x: from.x + reach * libm::cos(angle),
                y: from.y + reach * libm::sin(angle),
            };
            if let Some(found) = fits(at) {
                return Some(found);
            }
        }
        ring += 1;
    }
    None
}

/// Right of every box in `grid`, a row's height under the last such place.
struct RightShelf {
    next_y: Option<f64>,
}

impl RightShelf {
    fn place(&mut self, grid: &Grid, doc: &Doc) -> (Point, TitleSide) {
        let all = union_all(grid.rects.iter().map(|(_, rect)| *rect))
            .unwrap_or(Rect::around(ORIGIN, 0.0));
        let half = doc.mark.max(doc.title.height / 2.0);
        let y = self.next_y.unwrap_or(all.t + half);
        self.next_y = Some(y + 2.0 * half + LONE_CLEAR);
        (
            Point {
                x: all.r + LONE_CLEAR + doc.mark,
                y,
            },
            TitleSide::Right,
        )
    }
}

fn arrange(
    docs: &[Doc],
    pairs: &[(usize, usize)],
    neighbours: &[Vec<usize>],
    structure: &Structure,
    pull: &[f64],
    child_pull: &[f64],
) -> Arrangement {
    let count = docs.len();
    let mut tiles: Vec<Option<Tile>> = (0..count).map(|_| None).collect();
    for (at, doc) in docs.iter().enumerate() {
        if doc.hub {
            let members = structure.members.get(at).map(Vec::as_slice).unwrap_or(&[]);
            if let Some(slot) = tiles.get_mut(at) {
                *slot = Some(build_tile(at, members, docs, pull));
            }
        }
    }
    for (centre, members) in &structure.loose {
        if let Some(slot) = tiles.get_mut(*centre) {
            *slot = Some(build_tile(*centre, members, docs, pull));
        }
    }
    let mut plans: Vec<GroupPlan> = structure
        .tops
        .iter()
        .map(|&top| build_row(top, &tiles, structure, child_pull))
        .collect();
    for (centre, _) in &structure.loose {
        if let Some(tile) = tiles.get(*centre).and_then(Option::as_ref) {
            plans.push(GroupPlan {
                id: *centre,
                spots: tile.spots.clone(),
                hubs: vec![(ORIGIN, tile.reach)],
                bbox: tile.bbox,
            });
        }
    }
    let mut tile_of: Vec<Option<usize>> = vec![None; count];
    for (hub, tile) in tiles.iter().enumerate() {
        for spot in tile.iter().flat_map(|t| &t.spots) {
            if let Some(slot) = tile_of.get_mut(spot.doc) {
                *slot = Some(hub);
            }
        }
    }
    let mut group_of: Vec<Option<usize>> = vec![None; count];
    let mut local: Vec<Point> = vec![ORIGIN; count];
    for (group, plan) in plans.iter().enumerate() {
        for spot in &plan.spots {
            if let (Some(g), Some(l)) = (group_of.get_mut(spot.doc), local.get_mut(spot.doc)) {
                *g = Some(group);
                *l = spot.at;
            }
        }
    }
    let links: Vec<GroupLink> = pairs
        .iter()
        .filter_map(|&(a, b)| {
            let (ga, gb) = (group_of.get(a).copied()??, group_of.get(b).copied()??);
            (ga != gb).then(|| GroupLink {
                groups: (ga, gb),
                ends: (
                    local.get(a).copied().unwrap_or(ORIGIN),
                    local.get(b).copied().unwrap_or(ORIGIN),
                ),
            })
        })
        .collect();
    let offsets = place_groups(&plans, &links);

    let mut at = vec![ORIGIN; count];
    let mut side = vec![TitleSide::Right; count];
    let mut groups = Vec::new();
    let mut grid = Grid::default();
    for (plan, &by) in plans.iter().zip(&offsets) {
        for spot in &plan.spots {
            if let (Some(a), Some(s)) = (at.get_mut(spot.doc), side.get_mut(spot.doc)) {
                *a = plus(spot.at, by);
                *s = spot.side;
            }
        }
        let rect = plan.bbox.moved(by);
        grid.insert(usize::MAX, rect);
        groups.push((plan.id, rect));
    }

    // Step 5: lone documents near what they link, then the unlinked in a row under everything.
    let mut shelf = RightShelf { next_y: None };
    for &lone in &structure.lone {
        let Some(doc) = docs.get(lone) else {
            continue;
        };
        let linked: Vec<Point> = neighbours
            .get(lone)
            .map(Vec::as_slice)
            .unwrap_or(&[])
            .iter()
            .filter_map(|&other| at.get(other).copied())
            .collect();
        let n = linked.len().max(1) as f64;
        let sum = linked.iter().fold(ORIGIN, |sum, p| plus(sum, *p));
        let mean = Point {
            x: sum.x / n,
            y: sum.y / n,
        };
        let (place, title) = free_place(
            &grid,
            lone,
            doc,
            mean,
            &[TitleSide::Right, TitleSide::Left],
            LONE_CLEAR,
        )
        .unwrap_or_else(|| shelf.place(&grid, doc));
        grid.insert(lone, doc.mark_rect(place));
        grid.insert(lone, doc.title_rect(place, title));
        if let (Some(a), Some(s)) = (at.get_mut(lone), side.get_mut(lone)) {
            *a = place;
            *s = title;
        }
    }
    let picture = union_all(grid.rects.iter().map(|(_, rect)| *rect));
    let (left, top, width) = picture.map_or((0.0, 0.0, 0.0), |p| (p.l, p.b + SHELF_GAP, p.width()));
    let row_half = structure
        .unlinked
        .iter()
        .filter_map(|&u| docs.get(u))
        .map(|doc| doc.mark.max(doc.title.height / 2.0))
        .fold(0.0, f64::max);
    let wrap = width.max(SHELF_WIDTH_MIN);
    let (mut x, mut row) = (left, 0.0);
    for &unlinked in &structure.unlinked {
        let Some(doc) = docs.get(unlinked) else {
            continue;
        };
        let span = 2.0 * doc.mark + TITLE_GAP + doc.title.width;
        if x > left && x + span > left + wrap {
            x = left;
            row += 1.0;
        }
        let place = Point {
            x: x + doc.mark,
            y: top + row_half + row * (2.0 * row_half + SHELF_GAP),
        };
        if let (Some(a), Some(s)) = (at.get_mut(unlinked), side.get_mut(unlinked)) {
            *a = place;
            *s = TitleSide::Right;
        }
        x += span + SHELF_GAP;
    }
    Arrangement {
        at,
        side,
        tile_of,
        group_of,
        groups,
    }
}

/// Step 6: each member's pull to a side, from the hub to what its links reach outside its tile,
/// and each child unit's, from its parent's hub to what its family's links reach outside the
/// group.
fn pulls(
    docs: &[Doc],
    neighbours: &[Vec<usize>],
    structure: &Structure,
    first: &Arrangement,
) -> (Vec<f64>, Vec<f64>) {
    let at = |doc: usize| first.at.get(doc).copied().unwrap_or(ORIGIN);
    let toward = |from: Point, to: Point| {
        let v = minus(to, from);
        let reach = length(v);
        if reach > 1e-9 {
            v.x / reach
        } else {
            0.0
        }
    };
    let none: &[usize] = &[];
    let mut pull = vec![0.0; docs.len()];
    for (doc, slot) in pull.iter_mut().enumerate() {
        let Some(hub) = first.tile_of.get(doc).copied().flatten() else {
            continue;
        };
        if hub == doc {
            continue;
        }
        let tile = first.tile_of.get(doc).copied().flatten();
        *slot = neighbours
            .get(doc)
            .map_or(none, Vec::as_slice)
            .iter()
            .filter(|&&other| first.tile_of.get(other).copied().flatten() != tile)
            .map(|&other| toward(at(hub), at(other)))
            .sum();
    }
    let mut child_pull = vec![0.0; docs.len()];
    for (unit, slot) in child_pull.iter_mut().enumerate() {
        let Some(parent) = docs.get(unit).and_then(|d| d.parent) else {
            continue;
        };
        let group = first.group_of.get(unit).copied().flatten();
        let mut family = vec![unit];
        let mut next = 0;
        while let Some(&u) = family.get(next) {
            next += 1;
            family.extend(structure.children.get(u).map_or(none, Vec::as_slice));
        }
        let mut sum = 0.0;
        for &u in &family {
            let own = structure.members.get(u).map_or(none, Vec::as_slice);
            for &doc in std::iter::once(&u).chain(own) {
                for &other in neighbours.get(doc).map_or(none, Vec::as_slice) {
                    if first.group_of.get(other).copied().flatten() != group {
                        sum += toward(at(parent), at(other));
                    }
                }
            }
        }
        *slot = sum;
    }
    (pull, child_pull)
}

fn median(mut values: Vec<f64>) -> f64 {
    values.sort_by(f64::total_cmp);
    let half = values.len() / 2;
    match (values.get(half.wrapping_sub(1)), values.get(half)) {
        (Some(&low), Some(&high)) if values.len().is_multiple_of(2) => (low + high) / 2.0,
        (_, Some(&middle)) => middle,
        _ => 0.0,
    }
}

/// Step 7: the fresh layout moved onto the held positions, each held document exactly where it
/// was held, and every free document clear of what then overlaps it.
fn hold(docs: &[Doc], at: &mut [Point], side: &mut [TitleSide]) -> Point {
    let shifts: Vec<Point> = docs
        .iter()
        .zip(at.iter())
        .filter_map(|(doc, fresh)| doc.held.map(|held| minus(held, *fresh)))
        .collect();
    if shifts.is_empty() {
        return ORIGIN;
    }
    let shift = Point {
        x: median(shifts.iter().map(|s| s.x).collect()),
        y: median(shifts.iter().map(|s| s.y).collect()),
    };
    for (doc, place) in docs.iter().zip(at.iter_mut()) {
        *place = doc.held.unwrap_or(plus(*place, shift));
    }
    let mut grid = Grid::default();
    let place_of = |at: &[Point], doc: usize| at.get(doc).copied().unwrap_or(ORIGIN);
    let side_of =
        |side: &[TitleSide], doc: usize| side.get(doc).copied().unwrap_or(TitleSide::Right);
    for (index, doc) in docs.iter().enumerate() {
        if doc.held.is_some() {
            grid.insert(index, doc.mark_rect(place_of(at, index)));
        }
    }
    // A held document's title takes the fresh side unless that lands on another held document,
    // which a fresh side chosen around other neighbours can.
    for (index, doc) in docs.iter().enumerate() {
        if doc.held.is_none() {
            continue;
        }
        let (p, fresh) = (place_of(at, index), side_of(side, index));
        let chosen = [fresh, TitleSide::Right, TitleSide::Left, TitleSide::Below]
            .into_iter()
            .find(|&s| grid.clear(index, doc.title_rect(p, s), 0.0))
            .unwrap_or(fresh);
        grid.insert(index, doc.title_rect(p, chosen));
        if let Some(t) = side.get_mut(index) {
            *t = chosen;
        }
    }
    let mut shelf = RightShelf { next_y: None };
    for (index, doc) in docs.iter().enumerate() {
        if doc.held.is_some() {
            continue;
        }
        let (mut p, mut s) = (place_of(at, index), side_of(side, index));
        if !(grid.clear(index, doc.mark_rect(p), 0.0)
            && grid.clear(index, doc.title_rect(p, s), 0.0))
        {
            (p, s) = free_place(&grid, index, doc, p, &[s], LONE_CLEAR)
                .unwrap_or_else(|| shelf.place(&grid, doc));
        }
        grid.insert(index, doc.mark_rect(p));
        grid.insert(index, doc.title_rect(p, s));
        if let (Some(a), Some(t)) = (at.get_mut(index), side.get_mut(index)) {
            *a = p;
            *t = s;
        }
    }
    shift
}

/// The organization map's positions by unit (module docs, steps 1 to 7).
pub fn layout_by_unit(input: &UnitLayoutInput) -> UnitLayout {
    let mut sorted: Vec<&UnitLayoutDocument> = input.documents.iter().collect();
    sorted.sort_by(|a, b| by_id(&a.id, &b.id));
    sorted.dedup_by(|a, b| a.id == b.id);
    let index: HashMap<&str, usize> = sorted
        .iter()
        .enumerate()
        .map(|(at, doc)| (doc.id.as_str(), at))
        .collect();
    let is_hub = |id: &str| {
        index
            .get(id)
            .and_then(|&at| sorted.get(at))
            .is_some_and(|doc| matches!(doc.place, UnitPlace::Hub { .. }))
    };
    let unit_named = |id: Option<&String>, own: usize| {
        let id = id?;
        let at = *index.get(id.as_str())?;
        (at != own && is_hub(id)).then_some(at)
    };
    let mut docs: Vec<Doc> = sorted
        .iter()
        .enumerate()
        .map(|(at, doc)| {
            let (hub, parent, home, rank) = match &doc.place {
                UnitPlace::Hub { parent } => (true, unit_named(parent.as_ref(), at), None, 0),
                UnitPlace::Member { home, rank } => {
                    (false, None, unit_named(home.as_ref(), at), *rank)
                }
            };
            let usable = |value: f64| {
                if value.is_finite() {
                    value.max(0.0)
                } else {
                    0.0
                }
            };
            Doc {
                id: &doc.id,
                hub,
                parent,
                home,
                rank,
                mark: usable(doc.mark),
                title: TitleSize {
                    width: usable(doc.title.width),
                    height: usable(doc.title.height),
                },
                held: input.held.get(&doc.id).copied(),
            }
        })
        .collect();
    break_cycles(&mut docs);
    let mut pairs: Vec<(usize, usize)> = input
        .links
        .iter()
        .filter_map(|link| {
            let (a, b) = (
                *index.get(link.from.as_str())?,
                *index.get(link.to.as_str())?,
            );
            (a != b).then(|| (a.min(b), a.max(b)))
        })
        .collect();
    pairs.sort_unstable();
    pairs.dedup();
    let mut neighbours: Vec<Vec<usize>> = vec![Vec::new(); docs.len()];
    for &(a, b) in &pairs {
        if let Some(list) = neighbours.get_mut(a) {
            list.push(b);
        }
        if let Some(list) = neighbours.get_mut(b) {
            list.push(a);
        }
    }
    let structure = structure(&docs, &neighbours);
    let none = vec![0.0; docs.len()];
    let first = arrange(&docs, &pairs, &neighbours, &structure, &none, &none);
    let (pull, child_pull) = pulls(&docs, &neighbours, &structure, &first);
    let Arrangement {
        mut at,
        mut side,
        groups,
        ..
    } = arrange(&docs, &pairs, &neighbours, &structure, &pull, &child_pull);
    let shift = hold(&docs, &mut at, &mut side);

    let extent = union_all(
        docs.iter()
            .zip(&at)
            .zip(&side)
            .map(|((doc, &p), &s)| doc.mark_rect(p).union(doc.title_rect(p, s))),
    )
    .map_or(
        Bounds {
            min_x: 0.0,
            min_y: 0.0,
            max_x: 0.0,
            max_y: 0.0,
        },
        Rect::bounds,
    );
    UnitLayout {
        documents: docs
            .iter()
            .zip(at)
            .zip(side)
            .map(|((doc, at), title)| PlacedDocument {
                id: doc.id.to_string(),
                at,
                title,
            })
            .collect(),
        groups: groups
            .into_iter()
            .filter_map(|(id, rect)| {
                Some(PlacedGroup {
                    id: docs.get(id)?.id.to_string(),
                    bounds: rect.moved(shift).bounds(),
                })
            })
            .collect(),
        extent,
    }
}
