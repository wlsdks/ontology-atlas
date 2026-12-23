//! Where the grounds of several projects stand beside one another. Every ground is a box here, so
//! an arrangement is arithmetic on boxes and lays nothing out: trying many costs less than one pass.

use crate::{AreaPx, Bounds, Point};

/// Projects of three domains or more that are each given a seat of their own; the rest stand in the
/// block, which costs O(1) a project where a seat costs the square of the ones before it.
pub(super) const SEATED_MOST: usize = 12;
/// The most columns a block is tried in, unless it holds more projects than fill them.
const BLOCK_COLUMNS: usize = 4;
/// What a seat costs beside the size it leaves the map: how far it stands off the level of what is
/// there, standing to its left, and standing in line with no mark.
const OFF_LEVEL: f64 = 0.10;
const TO_THE_LEFT: f64 = 0.10;
const OUT_OF_LINE: f64 = 0.06;
/// How much worse a block below, to the left of and above what is there counts than to its right.
const BLOCK_SIDES: [f64; 4] = [1.0, 1.04, 1.08, 1.12];
/// A ground's other shape is taken only when it shows the map this much larger.
const RESHAPE_GAIN: f64 = 0.98;
const EPSILON: f64 = 1e-6;

pub(super) fn moved(b: Bounds, by: Point) -> Bounds {
    Bounds {
        min_x: b.min_x + by.x,
        min_y: b.min_y + by.y,
        max_x: b.max_x + by.x,
        max_y: b.max_y + by.y,
    }
}

pub(super) fn joined(a: Bounds, b: Bounds) -> Bounds {
    Bounds {
        min_x: a.min_x.min(b.min_x),
        min_y: a.min_y.min(b.min_y),
        max_x: a.max_x.max(b.max_x),
        max_y: a.max_y.max(b.max_y),
    }
}

/// Whether a straight upright or level strip `gap` wide runs between two boxes.
pub(super) fn apart(a: Bounds, b: Bounds, gap: f64) -> bool {
    let gap = gap - EPSILON;
    b.min_x - a.max_x >= gap
        || a.min_x - b.max_x >= gap
        || b.min_y - a.max_y >= gap
        || a.min_y - b.max_y >= gap
}

/// World units per px that show `b` whole in `area`.
pub(super) fn shown_in(area: AreaPx, b: Bounds) -> f64 {
    ((b.max_x - b.min_x) / area.width).max((b.max_y - b.min_y) / area.height)
}

/// A project of at most two domains, its box about its mark.
#[derive(Clone, Copy)]
pub(super) struct Small {
    pub ground: Bounds,
    /// Two domains stand at the sides of its mark, so another such project in its row would read as
    /// one chain with it.
    pub pair: bool,
}

/// What an arrangement goes by at one scale, in world units.
#[derive(Clone, Copy)]
pub(super) struct Room {
    pub area: AreaPx,
    /// The empty strip between two grounds.
    pub channel: f64,
    /// The air between two projects of a block.
    pub air: f64,
}

/// Where each ground that is not standing yet goes.
pub(super) struct Arranged {
    /// For each large ground, the shape taken and its mark's place.
    pub large: Vec<(usize, Point)>,
    pub small: Vec<Point>,
    pub extent: Bounds,
}

struct Seat {
    at: Point,
    cost: f64,
}

/// The places along one axis that stand a box `lo..hi` (about its mark) a channel past or before
/// one already there, in line with a mark, or centred on what is there; and whether each is in line.
fn places(
    taken: &[(f64, f64)],
    marks: impl Iterator<Item = f64>,
    whole: (f64, f64),
    (lo, hi): (f64, f64),
    channel: f64,
) -> Vec<(f64, bool)> {
    let beside = taken
        .iter()
        .flat_map(|&(from, to)| [(to + channel - lo, false), (from - channel - hi, false)]);
    let centred = f64::midpoint(whole.0, whole.1) - f64::midpoint(lo, hi);
    let in_line = marks.map(|mark| (mark, true));
    beside.chain(in_line).chain([(centred, true)]).collect()
}

/// The cheapest free place for a box about its mark. `side_cost` weighs a place by where the box
/// would stand, `None` refusing it. O(boxes³) for the boxes and marks already there.
fn seat(
    taken: &[Bounds],
    marks: &[Point],
    ground: Bounds,
    room: Room,
    side_cost: impl Fn(Bounds, Bounds) -> Option<f64>,
) -> Option<Seat> {
    let whole = taken.iter().copied().reduce(joined)?;
    let across: Vec<(f64, f64)> = taken.iter().map(|b| (b.min_x, b.max_x)).collect();
    let down: Vec<(f64, f64)> = taken.iter().map(|b| (b.min_y, b.max_y)).collect();
    let xs = places(
        &across,
        marks.iter().map(|m| m.x),
        (whole.min_x, whole.max_x),
        (ground.min_x, ground.max_x),
        room.channel,
    );
    let ys = places(
        &down,
        marks.iter().map(|m| m.y),
        (whole.min_y, whole.max_y),
        (ground.min_y, ground.max_y),
        room.channel,
    );
    let middle = |b: Bounds| Point {
        x: f64::midpoint(b.min_x, b.max_x),
        y: f64::midpoint(b.min_y, b.max_y),
    };
    let centre = middle(whole);
    let mut best: Option<Seat> = None;
    for &(x, x_in_line) in &xs {
        for &(y, y_in_line) in &ys {
            let at = Point { x, y };
            let stands = moved(ground, at);
            if !taken.iter().all(|&b| apart(b, stands, room.channel)) {
                continue;
            }
            let Some(side) = side_cost(whole, stands) else {
                continue;
            };
            let here = middle(stands);
            let off_level = (here.y - centre.y).abs() / (whole.max_y - whole.min_y).max(EPSILON);
            let left = if here.x < centre.x - EPSILON {
                TO_THE_LEFT
            } else {
                0.0
            };
            let out_of_line = if x_in_line || y_in_line {
                0.0
            } else {
                OUT_OF_LINE
            };
            let cost = shown_in(room.area, joined(whole, stands))
                * (1.0 + OFF_LEVEL * off_level + left + out_of_line)
                * side;
            if best.as_ref().is_none_or(|b| cost < b.cost - EPSILON) {
                best = Some(Seat { at, cost });
            }
        }
    }
    best
}

/// The small projects in rows of `columns`, their marks in line and in the projects' order; one
/// whose domains stand at its sides has a row to itself. The first mark is the origin. O(projects).
fn block(small: &[Small], columns: usize, air: f64) -> (Vec<Point>, Bounds) {
    let mut rows: Vec<Vec<Small>> = Vec::new();
    for &one in small {
        match rows.last_mut() {
            Some(row) if !one.pair && row.len() < columns && row.iter().all(|s| !s.pair) => {
                row.push(one);
            }
            _ => rows.push(vec![one]),
        }
    }
    // A pair stands in the first column's line; only where rows are shared does a column's width count.
    let width = |column: usize, side: fn(Bounds) -> f64| {
        (rows.iter().filter(|row| row.len() > 1))
            .filter_map(|row| row.get(column))
            .map(|one| side(one.ground))
            .fold(0.0_f64, f64::max)
    };
    let mut at = Vec::with_capacity(small.len());
    let mut whole: Option<Bounds> = None;
    let mut y = 0.0;
    for (k, row) in rows.iter().enumerate() {
        let above = (row.iter().map(|one| -one.ground.min_y)).fold(0.0_f64, f64::max);
        let below = (row.iter().map(|one| one.ground.max_y)).fold(0.0_f64, f64::max);
        if k > 0 {
            y += above;
        }
        let mut x = 0.0;
        for (column, one) in row.iter().enumerate() {
            if column > 0 {
                x += width(column, |b| -b.min_x);
            }
            let mark = Point { x, y };
            let stands = moved(one.ground, mark);
            whole = Some(whole.map_or(stands, |b| joined(b, stands)));
            at.push(mark);
            x += width(column, |b| b.max_x) + air;
        }
        y += below + air;
    }
    let nothing = Bounds {
        min_x: 0.0,
        min_y: 0.0,
        max_x: 0.0,
        max_y: 0.0,
    };
    (at, whole.unwrap_or(nothing))
}

fn columns_tried(count: usize) -> std::ops::RangeInclusive<usize> {
    let filled = count.div_ceil(2).isqrt();
    1..=BLOCK_COLUMNS.max(filled).min(count.max(1))
}

/// Seats the grounds that are not standing yet beside `taken`, whose marks are `marks`: the large
/// ones in order, to the right of the first or below it, each in the shape of its `shapes` that
/// shows the map largest; then the small ones together, to the right where nothing is clearly
/// larger. O(large · shapes · grounds³ + small).
pub(super) fn arrange(
    taken: &[Bounds],
    marks: &[Point],
    large: &[Vec<Bounds>],
    small: &[Small],
    room: Room,
) -> Option<Arranged> {
    let mut taken = taken.to_vec();
    let mut marks = marks.to_vec();
    let first = *taken.first()?;
    let mut out = Arranged {
        large: Vec::with_capacity(large.len()),
        small: Vec::new(),
        extent: first,
    };
    let after_the_first = |_: Bounds, stands: Bounds| {
        let right = stands.min_x >= first.max_x + room.channel - EPSILON;
        let below = stands.min_y >= first.max_y + room.channel - EPSILON;
        (right || below).then_some(1.0)
    };
    for shapes in large {
        let mut best: Option<(usize, Seat)> = None;
        for (shape, &ground) in shapes.iter().enumerate() {
            let Some(seat) = seat(&taken, &marks, ground, room, after_the_first) else {
                continue;
            };
            if best
                .as_ref()
                .is_none_or(|(_, b)| seat.cost < b.cost * RESHAPE_GAIN)
            {
                best = Some((shape, seat));
            }
        }
        let (shape, seat) = best?;
        taken.push(moved(*shapes.get(shape)?, seat.at));
        marks.push(seat.at);
        out.large.push((shape, seat.at));
    }
    if !small.is_empty() {
        let beside = |whole: Bounds, stands: Bounds| {
            let side = if stands.min_x >= whole.max_x {
                0
            } else if stands.min_y >= whole.max_y {
                1
            } else if stands.max_x <= whole.min_x {
                2
            } else if stands.max_y <= whole.min_y {
                3
            } else {
                0
            };
            BLOCK_SIDES.get(side).copied()
        };
        let mut best: Option<(Seat, Vec<Point>, Bounds)> = None;
        for columns in columns_tried(small.len()) {
            let (at, ground) = block(small, columns, room.air);
            let Some(seat) = seat(&taken, &[], ground, room, beside) else {
                continue;
            };
            if best
                .as_ref()
                .is_none_or(|(b, ..)| seat.cost < b.cost - EPSILON)
            {
                best = Some((seat, at, ground));
            }
        }
        let (seat, at, ground) = best?;
        taken.push(moved(ground, seat.at));
        out.small = (at.iter())
            .map(|p| Point {
                x: p.x + seat.at.x,
                y: p.y + seat.at.y,
            })
            .collect();
    }
    out.extent = taken.into_iter().reduce(joined)?;
    Some(out)
}

/// Every project is small: they stand in one block a channel apart, the first at the origin, in the
/// number of columns that shows it largest. O(projects · columns).
pub(super) fn arrange_small(small: &[Small], room: Room) -> Option<Arranged> {
    columns_tried(small.len())
        .map(|columns| block(small, columns, room.channel))
        // Of equal ones the first: fewer columns.
        .min_by(|(_, a), (_, b)| shown_in(room.area, *a).total_cmp(&shown_in(room.area, *b)))
        .map(|(at, extent)| Arranged {
            large: Vec::new(),
            small: at,
            extent,
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOM: Room = Room {
        area: AreaPx {
            width: 1200.0,
            height: 700.0,
        },
        channel: 96.0,
        air: 56.0,
    };

    fn around(half_width: f64, half_height: f64) -> Bounds {
        Bounds {
            min_x: -half_width,
            min_y: -half_height,
            max_x: half_width,
            max_y: half_height,
        }
    }

    const ORIGIN: Point = Point { x: 0.0, y: 0.0 };

    #[test]
    fn a_large_project_stands_a_channel_to_the_right_or_below_and_never_before_the_first() {
        let main = around(400.0, 300.0);
        for ground in [
            around(300.0, 200.0),
            around(700.0, 100.0),
            around(90.0, 400.0),
        ] {
            let got = arrange(&[main], &[ORIGIN], &[vec![ground]], &[], ROOM).unwrap();
            let stands = moved(ground, got.large[0].1);
            assert!(apart(main, stands, ROOM.channel));
            assert!(stands.min_x >= main.max_x || stands.min_y >= main.max_y);
        }
    }

    #[test]
    fn every_two_of_many_projects_keep_the_channel() {
        let main = around(400.0, 300.0);
        let grounds = [
            around(300.0, 200.0),
            around(120.0, 220.0),
            around(260.0, 90.0),
        ];
        let large: Vec<Vec<Bounds>> = grounds.iter().map(|&g| vec![g]).collect();
        let got = arrange(&[main], &[ORIGIN], &large, &[], ROOM).unwrap();
        let mut all = vec![main];
        all.extend(
            grounds
                .iter()
                .zip(&got.large)
                .map(|(&g, &(_, at))| moved(g, at)),
        );
        for (k, &a) in all.iter().enumerate() {
            for &b in all.iter().skip(k + 1) {
                assert!(apart(a, b, ROOM.channel), "{a:?} {b:?}");
            }
        }
    }

    #[test]
    fn two_projects_of_two_domains_never_share_a_row() {
        let pair = Small {
            ground: around(150.0, 60.0),
            pair: true,
        };
        let single = Small {
            ground: around(50.0, 80.0),
            pair: false,
        };
        for columns in 1..=4 {
            let small = [pair, pair, single, single, pair, single];
            let (at, _) = block(&small, columns, 56.0);
            for (k, one) in small.iter().enumerate() {
                for (other, near) in small.iter().enumerate().skip(k + 1) {
                    let same_row = (at[k].y - at[other].y).abs() < 1.0;
                    assert!(!(same_row && (one.pair || near.pair)), "{k} and {other}");
                    let (a, b) = (moved(one.ground, at[k]), moved(near.ground, at[other]));
                    assert!(apart(a, b, 56.0), "{k} and {other} in {columns} columns");
                }
            }
        }
    }

    #[test]
    fn a_block_stands_to_the_right_unless_another_side_shows_the_map_clearly_larger() {
        let one = Small {
            ground: around(50.0, 80.0),
            pair: false,
        };
        let main = around(500.0, 400.0);
        let beside = arrange(&[main], &[ORIGIN], &[], &[one, one], ROOM).unwrap();
        assert!(beside.small.iter().all(|at| at.x > main.max_x));
        let broad = Small {
            ground: around(150.0, 80.0),
            pair: false,
        };
        let wide = around(900.0, 150.0);
        let below = arrange(&[wide], &[ORIGIN], &[], &[broad, broad], ROOM).unwrap();
        assert!(below.small.iter().all(|at| at.y > wide.max_y));
    }
}
