//! The organization map laid out by unit (`docs/specs/2026-12-05-organization-map-questions.md`,
//! the revisions where the Map takes the codebase map's stage and where families stack into
//! bands): every unit a hub with its own documents gathered beside it, the units of one family in
//! one band, families apart, the picture near the stage's landscape shape, and at rest no line
//! from a hub to its own document passing behind a word or under a mark.
//!
//! 1. **A tile per hub.** A unit's members (the documents whose home it is) stand above its mark
//!    in two columns. Each member takes the side its links outside the tile pull toward (the x
//!    part of the sum of unit vectors from the hub to what they reach); one with no such pull
//!    fills the shorter column, and a column holds at most half the members rounded up, or two
//!    while there are fewer than four. The lowest rank (roles) stands nearest the hub, then by
//!    rank and id. Row `i` of a column stands at `(±(c − LEAN·i), −h_i)` about the hub: the
//!    first row `h_0` clears the hub's line by its own members' marks and titles, and each next
//!    row is only as much higher as the two members it stacks in either column need (a mark or
//!    half a title, whichever is more, each). `c` is the least column offset at which every
//!    spoke (the straight segment from the hub to a member) passes every nearer member of its
//!    column by that member's mark and a margin: the spoke to `P_j` passes `P_i` at
//!    `|P_i × P_j| / |P_j|`, checked for every pair, and the distance grows without bound with
//!    `c`, so a `c` exists and is found by growing it. Titles face outward, and a spoke at the
//!    height of a nearer member's title is left of that member's mark, so no spoke reaches a
//!    title. The hub's own title block sits under its mark, where no spoke goes.
//! 2. **A band per family.** A top-level unit and every unit below it (by `parent`) are one
//!    group. Its first row holds the parent at the origin with its children split left and right
//!    by where their links pull (one child alone on the side it pulls to), each child's own
//!    children further out on its side (a chain). A tile goes as near its neighbour as their
//!    boxes allow: each of its boxes (the box round every mark, which holds every spoke, and each
//!    title) keeps `ROW_GAP` across from every placed box it shares heights with, and may pass
//!    `TUCK_GAP` over or under one, so a hub's caption tucks under a neighbour's outer titles;
//!    it is then nudged out until every member is nearer its own hub than the last hub's. **The
//!    fold:** when the whole row would be wider than `max(FAMILY_WIDTH_MIN, share·√A)`, `A` the
//!    area of every tile's box together, the first row keeps the parent and every chain that
//!    still fits in order, and the chains left over go to rows under it, packed left to right
//!    up to the same width and centred under the parent, each row `ROW_GAP` under the boxes
//!    above and lower still until every member is nearer its own hub. A child is never above its
//!    parent's row and never leaves its group.
//! 3. **Loose groups.** A document with no home stands with its seat (`stands_with`) when that is
//!    another document with no home that is not a unit. A seat that others stand with is a loose
//!    hub, and those of them nobody stands with are its members, laid out as a tile; a hub that
//!    stands with another hub stays the hub of its own tile, so no tile holds a hub and none
//!    nests. The documents with no home in no tile so far that link one another form a group around the most linked of them (the least id among
//!    equals); a group of more than `LOOSE_MEMBERS_MAX` members keeps that many, those linked to
//!    the hub first, then the most linked, then by id, and the rest go to step 5 as lone documents.
//! 4. **Groups placed one at a time.** The most linked group goes first, then always the group
//!    with the most links to those already down. Each tries the spot that makes its links to
//!    placed groups shortest, and spots beside, above and below each group it links to, each of
//!    the `RECENT_GROUPS` placed last and the whole picture, `GROUP_CLEAR` away: edges aligned
//!    with the other's (top, bottom or middle beside it; left, right or middle over or under it)
//!    and slides along each side. A spot is taken only when its box keeps `GROUP_CLEAR` from
//!    every placed box and its members stay nearer their own hubs than any placed hub. Its price
//!    is the total length of its links to placed groups, plus `GATHER_COST` per unit of distance
//!    from the placed picture's centre, plus a fit price per unit of the fit box's width (the
//!    least box of `STAGE_SHAPE` holding the picture, `max(width, STAGE_SHAPE · height)`, so
//!    growing too tall costs as growing too wide does), charged only beyond the stage every
//!    group's box would fill at `STAGE_FILL`, plus `CROSSING_COST` for each of its links that
//!    crosses a third group's box and each placed link that crosses its box; the cheapest wins,
//!    the first tried among equals. When no spot is free the group goes right of everything.
//!    Then each group in turn slides toward the picture's centre, down or up and then across,
//!    as far as the clear distance and the hub rule allow, until none moves. **Every fold share
//!    in `FAMILY_SHARES` is placed at every price in `FIT_COSTS`**, and the placement whose fit
//!    box plus `LINK_WEIGHT` times its mean link length is least wins, the first among equals.
//! 5. **Lone and unlinked documents.** A document with no home linked only to documents in
//!    groups goes to the nearest free place to the mean of what it links, on rings stepping
//!    out `RING_STEP` at a time, keeping `LONE_CLEAR` from every box, title right or else left.
//!    Documents with no links at all line up at one edge, the lower or the right, whichever
//!    leaves the fit box smaller (the lower among equals): in rows standing `SHELF_GAP` under
//!    the lowest box within their span, or in columns standing on the picture's lower edge
//!    `SHELF_GAP` right of the rightmost box within their height, so they fill a corner the
//!    picture leaves empty.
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
//! sorting O((N + L) log(N + L)); tiles O(N log N + U·m²·log c) (the column offset grows by a
//! tenth a try, each try checking the pairs of a column); bands O(U·r) box tests, r the boxes
//! of a family's row; placement, run for each of the 2 fold shares and 3 prices, O(G · (spots ·
//! G + PRICED_SPOTS · (L_g · G + L))) where spots is 1 + 40 per anchor group (its linked groups,
//! the last eight and the picture), plus the slide toward the centre, O(rounds · G² · h²) with
//! h the hubs of a group and at most `COMPACT_ROUNDS` rounds; lone documents O(RING_TRIES) grid
//! probes each, a probe touching the few grid cells a mark or title covers. At 2,000 documents
//! in 200 units, with G ≤ 200 and L ≈ 4,000, that is six placements of tens of millions of box
//! and segment tests at most, done twice, linear in the placements tried; without a hash-map
//! iteration, a random number or a clock. Every coordinate comes from `+ − × ÷`, `sqrt` (correctly rounded
//! everywhere) and `libm`, so the same input gives the same bytes on every platform, in any
//! input order.

use std::collections::HashMap;
use std::f64::consts::PI;

use crate::seed::{by_id, whole_count};
use crate::{Bounds, Point};

/// The clear space kept between two things inside a tile, in layout units.
const MARGIN: f64 = 6.0;
/// From a mark's reach to its title beside it.
const TITLE_GAP: f64 = 5.0;
/// From a hub's mark's reach to its title block under it.
const BLOCK_GAP: f64 = 8.0;
/// How much further in each row of a column stands than the row under it.
const LEAN: f64 = 10.0;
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
/// The stage's width over its height: a landscape window.
const STAGE_SHAPE: f64 = 1.6;
/// What each unit of width the picture's fit box gains costs in link length, one placement per
/// price. The fit box is the least box of the stage's shape holding the picture,
/// `max(width, STAGE_SHAPE · height)` wide: the camera fits it, so the smaller it stays the
/// larger every title is drawn.
const FIT_COSTS: [f64; 3] = [2.0, 4.0, 8.0];
/// The share of the stage the groups' boxes are expected to fill. The fit box is charged only
/// beyond the stage that would hold every group's box at this share: room the remaining
/// groups will need anyway is free.
const STAGE_FILL: f64 = 0.6;
/// What a unit of mean link length between groups weighs against a unit of the fit box's width
/// when the placements are compared.
const LINK_WEIGHT: f64 = 0.25;
/// Spots are also tried around this many groups placed last, beside those a newcomer links to.
const RECENT_GROUPS: usize = 8;
/// A family's row folds when it would be wider than this, or than a share (one family layout per
/// share) times the square root of every tile's area together, whichever is wider.
const FAMILY_WIDTH_MIN: f64 = 1400.0;
const FAMILY_SHARES: [f64; 2] = [1.6, 2.0];
/// How far above or below a neighbour's box a tile's box may pass over it in a family's row.
const TUCK_GAP: f64 = 16.0;
/// The most members a loose group found by connectedness takes; the rest stand alone (step 3).
const LOOSE_MEMBERS_MAX: usize = 12;
/// The most rounds of sliding groups toward the picture's centre.
const COMPACT_ROUNDS: usize = 8;
/// How far a tile is nudged at a time until every member is nearer its own hub.
const NUDGE: f64 = 4.0;
/// The most nudges; far fewer settle it, since a far enough hub always clears.
const NUDGES: u32 = 2000;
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
    /// stands nearer the hub. A document with no home stands with `stands_with` when that names
    /// another document of the input with no home that is not a unit (step 3).
    Member {
        home: Option<String>,
        rank: u8,
        stands_with: Option<String>,
    },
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
    /// The group it stands in (`PlacedGroup::id`): its top-level unit's family or its loose
    /// group; none for a lone or unlinked document (step 5).
    pub group: Option<String>,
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
            x: f64::midpoint(self.l, self.r),
            y: f64::midpoint(self.t, self.b),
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
    /// The document it stands with, as the input names it; `structure` decides whether it counts.
    seat: Option<usize>,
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
    /// The box of every mark (the hub's, its members' and so every spoke), then every title.
    rects: Vec<Rect>,
    hub: HubPlace,
}

/// A hub where it stands and its members about it.
#[derive(Clone)]
struct HubPlace {
    at: Point,
    members: Vec<Point>,
    /// The farthest member's distance from the hub.
    reach: f64,
}

impl HubPlace {
    fn moved(&self, by: Point) -> Self {
        Self {
            at: plus(self.at, by),
            ..self.clone()
        }
    }
}

/// Every member of either hub is nearer its own hub than the other, by `MARGIN` at least.
fn apart(a: &HubPlace, b: &HubPlace) -> bool {
    let keeps = |own: &HubPlace, other: &HubPlace| {
        own.members.iter().all(|offset| {
            let member = plus(own.at, *offset);
            length(minus(member, other.at)) >= length(*offset) + MARGIN
        })
    };
    keeps(a, b) && keeps(b, a)
}

#[derive(Clone)]
struct GroupPlan {
    id: usize,
    spots: Vec<Spot>,
    hubs: Vec<HubPlace>,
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

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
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
    let degree = |at: usize| neighbours.get(at).map_or(0, Vec::len);
    // Step 3, by seat: who stands with each document with no home.
    let mut seated: Vec<Vec<usize>> = vec![Vec::new(); count];
    for at in (0..count).filter(|&at| homeless(at)) {
        let seat = docs.get(at).and_then(|doc| doc.seat);
        if let Some(list) = seat
            .filter(|&s| homeless(s))
            .and_then(|s| seated.get_mut(s))
        {
            list.push(at);
        }
    }
    let stood_with = |at: usize| seated.get(at).is_some_and(|list| !list.is_empty());
    let mut seen = vec![false; count];
    let mut loose = Vec::new();
    for (hub, standing) in seated.iter().enumerate() {
        let members: Vec<usize> = standing
            .iter()
            .copied()
            .filter(|&member| !stood_with(member))
            .collect();
        if members.is_empty() {
            continue;
        }
        for &at in members.iter().chain([&hub]) {
            if let Some(flag) = seen.get_mut(at) {
                *flag = true;
            }
        }
        loose.push((hub, members));
    }
    // The rest by connectedness among themselves.
    let (mut lone, mut unlinked) = (Vec::new(), Vec::new());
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
            for &other in neighbours.get(at).map_or(&[][..], Vec::as_slice) {
                if homeless(other) && !seen.get(other).copied().unwrap_or(true) {
                    if let Some(flag) = seen.get_mut(other) {
                        *flag = true;
                    }
                    component.push(other);
                }
            }
        }
        component.sort_unstable();
        if component.len() >= 2 {
            let centre = component
                .iter()
                .copied()
                .max_by(|&a, &b| degree(a).cmp(&degree(b)).then(b.cmp(&a)))
                .unwrap_or(start);
            component.retain(|&at| at != centre);
            if component.len() > LOOSE_MEMBERS_MAX {
                let linked = |at: usize| {
                    neighbours
                        .get(centre)
                        .is_some_and(|list| list.contains(&at))
                };
                component.sort_by(|&a, &b| {
                    linked(b)
                        .cmp(&linked(a))
                        .then(degree(b).cmp(&degree(a)))
                        .then(a.cmp(&b))
                });
                lone.extend(component.split_off(LOOSE_MEMBERS_MAX));
                component.sort_unstable();
            }
            loose.push((centre, component));
        } else if degree(start) > 0 {
            lone.push(start);
        } else {
            unlinked.push(start);
        }
    }
    lone.sort_unstable();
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
fn column_offset(start: f64, columns: &[Vec<(f64, f64)>]) -> f64 {
    // A column's rows as (height above the hub, mark), nearest first; row `i` stands `LEAN·i`
    // nearer the middle. The spoke to row `j` passes row `i < j` at |P_i × P_j| / |P_j|.
    let clears = |c: f64| {
        columns.iter().all(|column| {
            column.iter().enumerate().all(|(j, &(yj, _))| {
                let pj = Point {
                    x: c - LEAN * j as f64,
                    y: yj,
                };
                let far = length(pj);
                column.iter().take(j).enumerate().all(|(i, &(yi, mark))| {
                    let xi = c - LEAN * i as f64;
                    (xi * pj.y - yi * pj.x).abs() >= (mark + MARGIN) * far
                })
            })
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

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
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
    let cap = 2.max(ordered.len().div_ceil(2));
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
                .min_by(|&(i, &a), &(j, &b)| {
                    pull_of(a)
                        .abs()
                        .total_cmp(&pull_of(b).abs())
                        .then(j.cmp(&i))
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
    // Each row as high above the last as its own members need: a mark or half a title, whichever
    // is more, for the member below and the one above in each column.
    let half = |member: usize| doc(member).map_or(0.0, |d| d.mark.max(d.title.height / 2.0));
    let rows = right.len().max(left.len());
    let mut heights: Vec<f64> = Vec::with_capacity(rows);
    for row in 0..rows {
        let here = [right.get(row), left.get(row)];
        let height = match row.checked_sub(1) {
            None => here.iter().flatten().map(|&&m| half(m)).fold(0.0, f64::max) + MARGIN,
            Some(previous) => {
                let below = heights.get(previous).copied().unwrap_or(0.0);
                let step = [&right, &left]
                    .iter()
                    .filter_map(|column| {
                        let (a, b) = (column.get(previous)?, column.get(row)?);
                        Some(half(*a) + half(*b))
                    })
                    .fold(0.0, f64::max);
                below + step + MARGIN
            }
        };
        heights.push(height);
    }
    let lean_room = LEAN * rows.saturating_sub(1) as f64;
    let columns: Vec<Vec<(f64, f64)>> = [&right, &left]
        .iter()
        .map(|column| {
            column
                .iter()
                .zip(&heights)
                .map(|(&m, &h)| (h, doc(m).map_or(0.0, |d| d.mark)))
                .collect()
        })
        .collect();
    let c = column_offset(hub_mark + widest_mark + MARGIN + lean_room, &columns);

    let mut spots = vec![Spot {
        doc: hub,
        at: ORIGIN,
        side: TitleSide::Below,
    }];
    let mut reach: f64 = 0.0;
    let mut offsets: Vec<Point> = Vec::new();
    for (column, sign, side) in [
        (&right, 1.0, TitleSide::Right),
        (&left, -1.0, TitleSide::Left),
    ] {
        for ((row, &member), &height) in column.iter().enumerate().zip(&heights) {
            let at = Point {
                x: sign * (c - LEAN * row as f64),
                y: -height,
            };
            reach = reach.max(length(at));
            offsets.push(at);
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
    .unwrap_or_else(|| Rect::around(ORIGIN, 0.0));
    let core = union_all(
        spots
            .iter()
            .filter_map(|spot| Some(doc(spot.doc)?.mark_rect(spot.at))),
    )
    .unwrap_or_else(|| Rect::around(ORIGIN, 0.0));
    let mut rects = vec![core];
    rects.extend(
        spots
            .iter()
            .filter_map(|spot| Some(doc(spot.doc)?.title_rect(spot.at, spot.side))),
    );
    Tile {
        spots,
        bbox,
        rects,
        hub: HubPlace {
            at: ORIGIN,
            members: offsets,
            reach,
        },
    }
}

/// A row of tiles being laid: each tile's unit and x about the row's origin, hubs on y = 0.
#[derive(Clone, Default)]
struct Row {
    tiles: Vec<(usize, f64)>,
    left: Option<(f64, usize)>,
    right: Option<(f64, usize)>,
}

impl Row {
    fn width(&self, tiles: &[Option<Tile>]) -> f64 {
        let edges = self.tiles.iter().filter_map(|&(unit, x)| {
            let t = tiles.get(unit)?.as_ref()?;
            Some((x + t.bbox.l, x + t.bbox.r))
        });
        let (l, r) = edges.fold((f64::MAX, f64::MIN), |(l, r), (a, b)| (l.min(a), r.max(b)));
        if l > r { 0.0 } else { r - l }
    }

    /// Puts `unit` outward on one side: as near as its boxes allow, each keeping `ROW_GAP` across
    /// from every placed box it shares heights with (a box `TUCK_GAP` above or below another
    /// may pass over it, so a hub's caption tucks under a neighbour's outer titles), then nudged
    /// out until every member is nearer its own hub than the last hub's (which, hubs on one
    /// line, keeps it nearer than every hub of the row).
    fn put(&mut self, unit: usize, rightward: bool, tiles: &[Option<Tile>]) {
        let Some(t) = tiles.get(unit).and_then(Option::as_ref) else {
            return;
        };
        let edge = if rightward { self.right } else { self.left };
        let Some((_, last)) = edge else {
            self.tiles.push((unit, 0.0));
            self.left = Some((t.bbox.l, unit));
            self.right = Some((t.bbox.r, unit));
            return;
        };
        let tile_at = |placed: usize| tiles.get(placed).and_then(Option::as_ref);
        let last_x = self
            .tiles
            .iter()
            .find(|(placed, _)| *placed == last)
            .map_or(0.0, |&(_, x)| x);
        let last_hub = tile_at(last).map(|hub| hub.hub.moved(Point { x: last_x, y: 0.0 }));
        let mut x = last_x;
        for &(placed, at) in &self.tiles {
            let Some(other) = tile_at(placed) else {
                continue;
            };
            for a in other.rects.iter().map(|r| r.moved(Point { x: at, y: 0.0 })) {
                for b in t
                    .rects
                    .iter()
                    .filter(|b| a.t - TUCK_GAP < b.b && b.t < a.b + TUCK_GAP)
                {
                    x = if rightward {
                        x.max(a.r + ROW_GAP - b.l)
                    } else {
                        x.min(a.l - ROW_GAP - b.r)
                    };
                }
            }
        }
        let sign = if rightward { 1.0 } else { -1.0 };
        for _ in 0..NUDGES {
            let here = t.hub.moved(Point { x, y: 0.0 });
            if last_hub.as_ref().is_none_or(|last| apart(&here, last)) {
                break;
            }
            x += sign * NUDGE;
        }
        self.tiles.push((unit, x));
        if rightward {
            let edge = self.right.map_or(f64::MIN, |(edge, _)| edge);
            self.right = Some((edge.max(x + t.bbox.r), unit));
        } else {
            let edge = self.left.map_or(f64::MAX, |(edge, _)| edge);
            self.left = Some((edge.min(x + t.bbox.l), unit));
        }
    }

    fn put_chain(&mut self, chain: &[usize], rightward: bool, tiles: &[Option<Tile>]) {
        for &unit in chain {
            self.put(unit, rightward, tiles);
        }
    }
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Step 2: a top-level unit's family, a row at a time. The top-level unit stands at the origin;
/// each child goes out on its side with its own children further out (a chain). When that row
/// would be wider than `limit`, the chains that do not fit go to rows under it, packed left to
/// right in their order and centred under the parent, each row low enough that its boxes clear
/// the rows above by `ROW_GAP` and every member stays nearer its own hub.
fn build_family(
    top: usize,
    tiles: &[Option<Tile>],
    structure: &Structure,
    child_pull: &[f64],
    limit: f64,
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
    let chains: Vec<Vec<usize>> = sorted_children(top)
        .into_iter()
        .map(|kid| {
            let mut chain = Vec::new();
            let mut stack = vec![kid];
            while let Some(unit) = stack.pop() {
                chain.push(unit);
                let mut grandchildren = sorted_children(unit);
                grandchildren.reverse();
                stack.extend(grandchildren);
            }
            chain
        })
        .collect();
    let count = chains.len();
    let rightward = |at: usize, chain: &[usize]| {
        if count == 1 {
            chain.first().is_none_or(|&kid| pull_of(kid) >= 0.0)
        } else {
            2 * at >= count
        }
    };
    let mut first = Row::default();
    first.put(top, true, tiles);
    let mut whole = first.clone();
    for (at, chain) in chains.iter().enumerate() {
        whole.put_chain(chain, rightward(at, chain), tiles);
    }
    let mut rows: Vec<Row> = Vec::new();
    if whole.width(tiles) <= limit {
        rows.push(whole);
    } else {
        let mut left_over: Vec<&Vec<usize>> = Vec::new();
        for (at, chain) in chains.iter().enumerate() {
            let mut tried = first.clone();
            tried.put_chain(chain, rightward(at, chain), tiles);
            if tried.width(tiles) <= limit {
                first = tried;
            } else {
                left_over.push(chain);
            }
        }
        rows.push(first);
        let mut row = Row::default();
        for chain in left_over {
            let mut tried = row.clone();
            tried.put_chain(chain, true, tiles);
            if tried.width(tiles) > limit && !row.tiles.is_empty() {
                rows.push(row);
                row = Row::default();
                row.put_chain(chain, true, tiles);
            } else {
                row = tried;
            }
        }
        if !row.tiles.is_empty() {
            rows.push(row);
        }
    }

    let mut plan = GroupPlan {
        id: top,
        spots: Vec::new(),
        hubs: Vec::new(),
        bbox: Rect::around(ORIGIN, 0.0),
    };
    let mut bbox: Option<Rect> = None;
    for (index, row) in rows.iter().enumerate() {
        let placed: Vec<(&Tile, f64)> = row
            .tiles
            .iter()
            .filter_map(|&(unit, x)| Some((tile(unit)?, x)))
            .collect();
        let Some(row_box) = union_all(
            placed
                .iter()
                .map(|(t, x)| t.bbox.moved(Point { x: *x, y: 0.0 })),
        ) else {
            continue;
        };
        // The first row keeps the parent at the origin; a later one is centred under it.
        let shift = if index == 0 {
            0.0
        } else {
            -(row_box.l + row_box.r) / 2.0
        };
        let mut y = match bbox {
            Some(above) => above.b + ROW_GAP - row_box.t,
            None => 0.0,
        };
        if index > 0 {
            for _ in 0..NUDGES {
                let clear = placed.iter().all(|(t, x)| {
                    let here = t.hub.moved(Point { x: x + shift, y });
                    plan.hubs.iter().all(|above| apart(&here, above))
                });
                if clear {
                    break;
                }
                y += NUDGE;
            }
        }
        for (t, x) in &placed {
            let by = Point { x: x + shift, y };
            plan.spots.extend(t.spots.iter().map(|spot| Spot {
                at: plus(spot.at, by),
                ..*spot
            }));
            plan.hubs.push(t.hub.moved(by));
            let moved = t.bbox.moved(by);
            bbox = Some(bbox.map_or(moved, |b| b.union(moved)));
        }
    }
    plan.bbox = bbox.unwrap_or_else(|| Rect::around(ORIGIN, 0.0));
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

/// What is down so far: each group's offset once placed, the links between placed groups, and
/// the groups in the order they were placed.
#[derive(Clone, Copy)]
struct Placed<'a> {
    offset: &'a [Option<Point>],
    links: &'a [usize],
    order: &'a [usize],
}

/// How a spot is judged: its growth of the picture, priced per unit of the fit box's width beyond
/// `floor`, and the reach within which its hubs are checked against placed ones.
#[derive(Clone, Copy)]
struct Fit {
    cost: f64,
    floor: f64,
    /// The farthest any member stands from its hub, in every group.
    widest_reach: f64,
}

/// Every member of either group stays nearer its own hub than any hub of the other (step 2's rule
/// across groups); groups further apart than twice the widest reach pass unchecked.
fn hubs_keep_apart(
    plan: &GroupPlan,
    at: Point,
    other: &GroupPlan,
    there: Point,
    widest_reach: f64,
) -> bool {
    if plan.bbox.moved(at).gap_to(other.bbox.moved(there)) > 2.0 * widest_reach + MARGIN {
        return true;
    }
    plan.hubs.iter().all(|hub| {
        let here = hub.moved(at);
        other.hubs.iter().all(|their| {
            let theirs = their.moved(there);
            let reach = here.reach.max(theirs.reach);
            length(minus(here.at, theirs.at)) >= 2.0 * reach + MARGIN || apart(&here, &theirs)
        })
    })
}

/// Step 4, last: each group in turn slides toward the picture's centre, down or up and then
/// across, as far as `GROUP_CLEAR` from every other box and the hub rule allow, so the slack a
/// placement left closes; rounds repeat while a group moves, `COMPACT_ROUNDS` at most.
fn compact(plans: &[GroupPlan], offsets: &mut [Point]) {
    let widest_reach = plans
        .iter()
        .flat_map(|plan| plan.hubs.iter().map(|hub| hub.reach))
        .fold(0.0, f64::max);
    for _ in 0..COMPACT_ROUNDS {
        let Some(picture) = union_all(
            plans
                .iter()
                .zip(offsets.iter())
                .map(|(plan, &by)| plan.bbox.moved(by)),
        ) else {
            return;
        };
        let centre = picture.centre();
        let mut moved = false;
        for (group, plan) in plans.iter().enumerate() {
            for vertical in [true, false] {
                let Some(at) = offsets.get(group).copied() else {
                    continue;
                };
                let mine = plan.bbox.moved(at);
                let want = if vertical {
                    centre.y - mine.centre().y
                } else {
                    centre.x - mine.centre().x
                };
                if want.abs() < 1.0 {
                    continue;
                }
                let forward = want > 0.0;
                let mut room = want.abs();
                for (other, (theirs, &by)) in plans.iter().zip(offsets.iter()).enumerate() {
                    if other == group {
                        continue;
                    }
                    let theirs = theirs.bbox.moved(by);
                    let (shares, gap) = if vertical {
                        (
                            mine.l < theirs.r + GROUP_CLEAR && theirs.l < mine.r + GROUP_CLEAR,
                            if forward {
                                theirs.t - mine.b
                            } else {
                                mine.t - theirs.b
                            },
                        )
                    } else {
                        (
                            mine.t < theirs.b + GROUP_CLEAR && theirs.t < mine.b + GROUP_CLEAR,
                            if forward {
                                theirs.l - mine.r
                            } else {
                                mine.l - theirs.r
                            },
                        )
                    };
                    if shares && gap >= 0.0 {
                        room = room.min(gap - GROUP_CLEAR);
                    }
                }
                let sign = if forward { 1.0 } else { -1.0 };
                let to = |room: f64| {
                    if vertical {
                        Point {
                            x: at.x,
                            y: at.y + sign * room,
                        }
                    } else {
                        Point {
                            x: at.x + sign * room,
                            y: at.y,
                        }
                    }
                };
                let keeps =
                    |room: f64| {
                        plans.iter().zip(offsets.iter()).enumerate().all(
                            |(other, (theirs, &by))| {
                                other == group
                                    || hubs_keep_apart(plan, to(room), theirs, by, widest_reach)
                            },
                        )
                    };
                while room >= 1.0 && !keeps(room) {
                    room -= NUDGE;
                }
                if room >= 1.0 {
                    if let Some(slot) = offsets.get_mut(group) {
                        *slot = to(room);
                    }
                    moved = true;
                }
            }
        }
        if !moved {
            return;
        }
    }
}

/// A link between two groups, by its ends' places in their groups.
struct GroupLink {
    groups: (usize, usize),
    ends: (Point, Point),
}

/// Step 4: each group's offset.
fn place_groups(plans: &[GroupPlan], links: &[GroupLink], fit_cost: f64) -> Vec<Point> {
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
        .flat_map(|plan| plan.hubs.iter().map(|hub| hub.reach))
        .fold(0.0, f64::max);
    let all_area: f64 = (0..count).map(area).sum();
    let stage_floor = (STAGE_SHAPE * all_area / STAGE_FILL).sqrt();
    let mut offset: Vec<Option<Point>> = vec![None; count];
    let mut to_placed = vec![0_usize; count];
    let mut placed_links: Vec<usize> = Vec::new();
    let mut order: Vec<usize> = Vec::new();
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
            Placed {
                offset: &offset,
                links: &placed_links,
                order: &order,
            },
            Fit {
                cost: fit_cost,
                floor: stage_floor,
                widest_reach,
            },
        );
        if let Some(slot) = offset.get_mut(next) {
            *slot = Some(at);
        }
        order.push(next);
        for &link in links_of.get(next).map_or(&[][..], Vec::as_slice) {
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

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn best_spot(
    next: usize,
    plans: &[GroupPlan],
    links: &[GroupLink],
    links_of: &[Vec<usize>],
    placed: Placed,
    fit: Fit,
) -> Point {
    let Placed {
        offset,
        links: placed_links,
        order,
    } = placed;
    let Some(plan) = plans.get(next) else {
        return ORIGIN;
    };
    let widest_reach = fit.widest_reach;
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
        .map_or(&[][..], Vec::as_slice)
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
    anchors.extend(order.iter().rev().take(RECENT_GROUPS));
    anchors.sort_unstable();
    anchors.dedup();
    let mut anchor_boxes: Vec<Rect> = vec![picture];
    anchor_boxes.extend(
        anchors
            .iter()
            .filter_map(|&group| world_box(group, offset_of(group)?)),
    );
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
        // Edges aligned with the anchor's, then slides along each side.
        let beside_y = [
            anchor.t - b.t,
            anchor.b - b.b,
            anchor.centre().y - b.centre().y,
        ];
        let over_x = [
            anchor.l - b.l,
            anchor.r - b.r,
            anchor.centre().x - b.centre().x,
        ];
        for y in beside_y {
            spots.push(Point {
                x: anchor.r + GROUP_CLEAR - b.l,
                y,
            });
            spots.push(Point {
                x: anchor.l - GROUP_CLEAR - b.r,
                y,
            });
        }
        for x in over_x {
            spots.push(Point {
                x,
                y: anchor.b + GROUP_CLEAR - b.t,
            });
            spots.push(Point {
                x,
                y: anchor.t - GROUP_CLEAR - b.b,
            });
        }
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
            plans
                .get(group)
                .is_none_or(|other| hubs_keep_apart(plan, at, other, there, widest_reach))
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
        let fit_width = grown
            .width()
            .max(STAGE_SHAPE * grown.height())
            .max(fit.floor);
        lengths + GATHER_COST * length(minus(b.moved(at).centre(), centre)) + fit.cost * fit_width
    };
    let mut priced: Vec<(f64, usize, Point)> = spots
        .iter()
        .enumerate()
        .filter(|&(_, &at)| free(at))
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
            .unwrap_or_else(|| Rect::around(ORIGIN, 0.0));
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

/// Step 2 for every top-level unit, then the loose groups as one tile each.
fn plans_at(
    limit: f64,
    tiles: &[Option<Tile>],
    structure: &Structure,
    child_pull: &[f64],
) -> Vec<GroupPlan> {
    let mut plans: Vec<GroupPlan> = structure
        .tops
        .iter()
        .map(|&top| build_family(top, tiles, structure, child_pull, limit))
        .collect();
    for (centre, _) in &structure.loose {
        if let Some(tile) = tiles.get(*centre).and_then(Option::as_ref) {
            plans.push(GroupPlan {
                id: *centre,
                spots: tile.spots.clone(),
                hubs: vec![tile.hub.clone()],
                bbox: tile.bbox,
            });
        }
    }
    plans
}

/// The links between documents of two different groups, by their ends' places in their groups.
fn group_links(plans: &[GroupPlan], pairs: &[(usize, usize)], count: usize) -> Vec<GroupLink> {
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
    pairs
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
        .collect()
}

/// How far placed groups fall from the stage: the wider of the picture's width and
/// `STAGE_SHAPE` times its height, plus the mean length of the links between groups.
fn stage_score(plans: &[GroupPlan], links: &[GroupLink], offsets: &[Point]) -> f64 {
    let picture = union_all(
        plans
            .iter()
            .zip(offsets)
            .map(|(plan, &by)| plan.bbox.moved(by)),
    );
    let fit = picture.map_or(0.0, |p| p.width().max(STAGE_SHAPE * p.height()));
    let lengths: f64 = links
        .iter()
        .map(|l| {
            let at = |group: usize| offsets.get(group).copied().unwrap_or(ORIGIN);
            length(minus(
                plus(l.ends.0, at(l.groups.0)),
                plus(l.ends.1, at(l.groups.1)),
            ))
        })
        .sum();
    fit + LINK_WEIGHT * lengths / links.len().max(1) as f64
}

/// The unlinked in rows along the picture's lower edge, left to right, wrapping at its width.
/// The first row stands `SHELF_GAP` under the lowest box within its own span, so it rises into a
/// corner the picture leaves empty; the rest stand under the picture.
fn unlinked_row(docs: &[Doc], unlinked: &[usize], grid: &Grid) -> Vec<(usize, Point)> {
    let picture = union_all(grid.rects.iter().map(|(_, rect)| *rect));
    let (left, bottom, width) = picture.map_or((0.0, 0.0, 0.0), |p| (p.l, p.b, p.width()));
    let row_half = unlinked
        .iter()
        .filter_map(|&u| docs.get(u))
        .map(|doc| doc.mark.max(doc.title.height / 2.0))
        .fold(0.0, f64::max);
    let wrap = width.max(SHELF_WIDTH_MIN);
    let mut rows: Vec<(Vec<(usize, f64)>, f64)> = Vec::new();
    let mut x = left;
    for &one in unlinked {
        let Some(doc) = docs.get(one) else {
            continue;
        };
        let span = 2.0 * doc.mark + TITLE_GAP + doc.title.width;
        if rows.is_empty() || (x > left && x + span > left + wrap) {
            rows.push((Vec::new(), x));
            x = left;
        }
        if let Some((row, end)) = rows.last_mut() {
            row.push((one, x + doc.mark));
            *end = x + span;
        }
        x += span + SHELF_GAP;
    }
    let row_step = 2.0 * row_half + SHELF_GAP;
    let mut next_y = bottom + SHELF_GAP + row_half;
    let mut places = Vec::new();
    for (index, (row, end)) in rows.iter().enumerate() {
        let y = if index == 0 {
            let lowest = grid
                .rects
                .iter()
                .filter(|(_, rect)| rect.r + SHELF_GAP > left && rect.l - SHELF_GAP < *end)
                .map(|(_, rect)| rect.b)
                .fold(f64::MIN, f64::max);
            let y = if lowest == f64::MIN {
                next_y
            } else {
                lowest + SHELF_GAP + row_half
            };
            next_y = next_y.max(y + row_step);
            y
        } else {
            let y = next_y;
            next_y += row_step;
            y
        };
        places.extend(row.iter().map(|&(one, x)| (one, Point { x, y })));
    }
    places
}

/// The unlinked in columns along the picture's right edge, top to bottom, each column as tall as
/// the picture at most and standing on its lower edge. The first column stands `SHELF_GAP` right
/// of the rightmost box within its own height, so it fills a corner the picture leaves empty;
/// the rest stand right of it.
fn unlinked_column(docs: &[Doc], unlinked: &[usize], grid: &Grid) -> Vec<(usize, Point)> {
    let picture = union_all(grid.rects.iter().map(|(_, rect)| *rect));
    let (left, bottom, height) = picture.map_or((0.0, 0.0, 0.0), |p| (p.l, p.b, p.height()));
    let present: Vec<&Doc> = unlinked.iter().filter_map(|&u| docs.get(u)).collect();
    let half = present
        .iter()
        .map(|doc| doc.mark.max(doc.title.height / 2.0))
        .fold(0.0, f64::max);
    let widest_mark = present.iter().map(|doc| doc.mark).fold(0.0, f64::max);
    let step = 2.0 * half + SHELF_GAP;
    let per_column = (whole_count(((height + SHELF_GAP) / step).floor()) as usize).max(1);
    let mut places = Vec::new();
    let mut x0: Option<f64> = None;
    let ids: Vec<usize> = unlinked
        .iter()
        .copied()
        .filter(|&u| docs.get(u).is_some())
        .collect();
    for column in ids.chunks(per_column) {
        let count = column.len() as f64;
        let top = bottom - half - (count - 1.0) * step;
        let start = if let Some(x) = x0 {
            x
        } else {
            let (from, to) = (top - half - SHELF_GAP, bottom + SHELF_GAP);
            let rightmost = grid
                .rects
                .iter()
                .filter(|(_, rect)| rect.b > from && rect.t < to)
                .map(|(_, rect)| rect.r)
                .fold(f64::MIN, f64::max);
            (if rightmost == f64::MIN {
                left
            } else {
                rightmost
            }) + SHELF_GAP
        };
        let centre = start + widest_mark;
        let mut reach = start;
        for (row, &one) in column.iter().enumerate() {
            let at = Point {
                x: centre,
                y: top + row as f64 * step,
            };
            if let Some(doc) = docs.get(one) {
                reach = reach.max(doc.title_rect(at, TitleSide::Right).r);
            }
            places.push((one, at));
        }
        x0 = Some(reach + SHELF_GAP);
    }
    places
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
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
            let members = structure.members.get(at).map_or(&[][..], Vec::as_slice);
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
    let tile_area: f64 = tiles
        .iter()
        .flatten()
        .map(|t| t.bbox.width() * t.bbox.height())
        .sum();
    let mut tile_of: Vec<Option<usize>> = vec![None; count];
    for (hub, tile) in tiles.iter().enumerate() {
        for spot in tile.iter().flat_map(|t| &t.spots) {
            if let Some(slot) = tile_of.get_mut(spot.doc) {
                *slot = Some(hub);
            }
        }
    }
    // Every fold limit with every fit price; the picture nearest the stage's shape and size
    // wins, the first tried among equals.
    let mut best: Option<(f64, Vec<GroupPlan>, Vec<Point>)> = None;
    let mut limits: Vec<f64> = Vec::new();
    for share in FAMILY_SHARES {
        let limit = FAMILY_WIDTH_MIN.max(share * tile_area.sqrt());
        if limits.contains(&limit) {
            continue;
        }
        limits.push(limit);
        let plans = plans_at(limit, &tiles, structure, child_pull);
        let links = group_links(&plans, pairs, count);
        for fit_cost in FIT_COSTS {
            let mut offsets = place_groups(&plans, &links, fit_cost);
            compact(&plans, &mut offsets);
            let score = stage_score(&plans, &links, &offsets);
            if best.as_ref().is_none_or(|(least, _, _)| score < *least) {
                best = Some((score, plans.clone(), offsets));
            }
        }
    }
    let (plans, offsets) = best.map_or((Vec::new(), Vec::new()), |(_, p, o)| (p, o));
    let mut group_of: Vec<Option<usize>> = vec![None; count];
    for (group, plan) in plans.iter().enumerate() {
        for spot in &plan.spots {
            if let Some(g) = group_of.get_mut(spot.doc) {
                *g = Some(group);
            }
        }
    }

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
            .map_or(&[][..], Vec::as_slice)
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
    // The unlinked line up along the lower edge or the right one, whichever leaves the stage's
    // fit box smaller (the lower edge among equals).
    let row = unlinked_row(docs, &structure.unlinked, &grid);
    let column = unlinked_column(docs, &structure.unlinked, &grid);
    let fit_with = |places: &[(usize, Point)]| {
        let rects = grid
            .rects
            .iter()
            .map(|(_, rect)| *rect)
            .chain(places.iter().filter_map(|&(unlinked, p)| {
                let doc = docs.get(unlinked)?;
                Some(doc.mark_rect(p).union(doc.title_rect(p, TitleSide::Right)))
            }));
        union_all(rects).map_or(0.0, |r| r.width().max(STAGE_SHAPE * r.height()))
    };
    let chosen = if fit_with(&column) < fit_with(&row) {
        column
    } else {
        row
    };
    for (unlinked, place) in chosen {
        let Some(doc) = docs.get(unlinked) else {
            continue;
        };
        grid.insert(unlinked, doc.mark_rect(place));
        grid.insert(unlinked, doc.title_rect(place, TitleSide::Right));
        if let (Some(a), Some(s)) = (at.get_mut(unlinked), side.get_mut(unlinked)) {
            *a = place;
            *s = TitleSide::Right;
        }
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
        if reach > 1e-9 { v.x / reach } else { 0.0 }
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
        (Some(&low), Some(&high)) if values.len().is_multiple_of(2) => f64::midpoint(low, high),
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
        *place = doc.held.unwrap_or_else(|| plus(*place, shift));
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

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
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
            let (hub, parent, home, seat, rank) = match &doc.place {
                UnitPlace::Hub { parent } => (true, unit_named(parent.as_ref(), at), None, None, 0),
                UnitPlace::Member {
                    home,
                    rank,
                    stands_with,
                } => (
                    false,
                    None,
                    unit_named(home.as_ref(), at),
                    stands_with
                        .as_deref()
                        .and_then(|id| index.get(id).copied())
                        .filter(|&seat| seat != at),
                    *rank,
                ),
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
                seat,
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
        group_of,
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
            .zip(&group_of)
            .map(|(((doc, at), title), group)| PlacedDocument {
                id: doc.id.to_string(),
                at,
                title,
                group: group
                    .and_then(|g| groups.get(g))
                    .and_then(|&(id, _)| docs.get(id))
                    .map(|d| d.id.to_string()),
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
