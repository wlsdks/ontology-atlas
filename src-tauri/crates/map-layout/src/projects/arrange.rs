//! Where the grounds of several projects stand beside one another. Every ground is a box here, so
//! an arrangement is arithmetic on boxes and lays nothing out: trying many costs less than one pass.

use std::collections::HashSet;

use crate::stop::Stop;
use crate::{AreaPx, Bounds, Point};

/// Projects of three domains or more that are each given a seat of their own; the rest stand in the
/// block, which costs O(columns) a project where a seat costs the square of the ones before it.
pub(super) const SEATED_MOST: usize = 12;
/// The most columns a block is tried in, unless twice the side of a square of its projects is more.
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
/// What rows nearer than the channel cost a folder of small projects alone.
const CLOSER_ROWS: f64 = 1.05;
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

#[cfg(test)]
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

/// A project that stands in the block, its box about its mark.
#[derive(Clone, Copy)]
pub(super) struct Small {
    pub ground: Bounds,
    /// Domains stand at the sides of its mark, so nearer than a channel to the next project of its
    /// row the two would read as one chain.
    pub wide: bool,
}

/// What an arrangement goes by at one scale, in world units.
#[derive(Clone, Copy)]
pub(super) struct Room {
    pub area: AreaPx,
    /// The empty strip between two grounds.
    pub channel: f64,
    /// The air between two rows of a block, and between two projects of a row that are not wide.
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
/// one already there, in line with a mark, or centred on what is there; and whether it is in line.
/// Projects in rows share most of theirs, so each is listed once, where it first came: `seat` takes
/// the first of those that cost the same. One both in line and not is listed as each. O(taken + marks).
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
    let mut listed: HashSet<(u64, bool)> = HashSet::new();
    (beside.chain(in_line).chain([(centred, true)]))
        .filter(|&(place, in_line)| listed.insert((place.to_bits(), in_line)))
        .collect()
}

/// Which of `ys` a box about its mark may stand at, its left and right edges at `across`, to keep
/// `gap` from every box of `taken`, which `by_top` lists by their upper edge. `sorted` lists `ys` from
/// the least. One sweep down: O(taken + ys).
fn free_at(
    taken: &[Bounds],
    by_top: &[usize],
    (ys, sorted): (&[(f64, bool)], &[usize]),
    across: (f64, f64),
    (lo, hi): (f64, f64),
    gap: f64,
) -> Vec<bool> {
    let gap = gap - EPSILON;
    let mut in_way = (by_top.iter())
        .filter_map(|&k| taken.get(k))
        .filter(|b| b.min_x - across.1 < gap && across.0 - b.max_x < gap)
        .peekable();
    let mut free = vec![false; ys.len()];
    let mut blocked_to = f64::NEG_INFINITY;
    for &k in sorted {
        let (Some(&(y, _)), Some(is_free)) = (ys.get(k), free.get_mut(k)) else {
            continue;
        };
        while let Some(b) = in_way.next_if(|b| b.min_y - gap - hi < y) {
            blocked_to = blocked_to.max(b.max_y + gap - lo);
        }
        *is_free = y >= blocked_to;
    }
    free
}

/// The cheapest free place for a box about its mark. `side_cost` weighs a place by where the box
/// would stand, `None` refusing it. O(n²) for the n boxes and marks already there, asking `stop`
/// once a column of places.
fn seat(
    taken: &[Bounds],
    marks: &[Point],
    ground: Bounds,
    room: Room,
    side_cost: impl Fn(Bounds, Bounds) -> Option<f64>,
    stop: &Stop<'_>,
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
    let y_of = |k: usize| ys.get(k).map_or(0.0, |&(y, _)| y);
    let mut sorted: Vec<usize> = (0..ys.len()).collect();
    sorted.sort_by(|&a, &b| y_of(a).total_cmp(&y_of(b)));
    let top_of = |k: usize| taken.get(k).map_or(0.0, |b| b.min_y);
    let mut by_top: Vec<usize> = (0..taken.len()).collect();
    by_top.sort_by(|&a, &b| top_of(a).total_cmp(&top_of(b)));
    let middle = |b: Bounds| Point {
        x: f64::midpoint(b.min_x, b.max_x),
        y: f64::midpoint(b.min_y, b.max_y),
    };
    let centre = middle(whole);
    let mut best: Option<Seat> = None;
    for &(x, x_in_line) in &xs {
        if stop.now() {
            return None;
        }
        let free = free_at(
            taken,
            &by_top,
            (&ys, &sorted),
            (x + ground.min_x, x + ground.max_x),
            (ground.min_y, ground.max_y),
            room.channel,
        );
        for (&(y, y_in_line), _) in ys.iter().zip(free).filter(|&(_, free)| free) {
            let at = Point { x, y };
            let stands = moved(ground, at);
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

/// The projects in rows of `columns`, in their order, the marks of a row and of a column in line; a
/// wide one keeps the channel from its neighbours in the row. The first mark is the origin.
/// O(projects).
fn block(small: &[Small], columns: usize, room: Room) -> (Vec<Point>, Bounds) {
    let columns = columns.max(1);
    // How far each column's marks stand from those of the one before it.
    let mut steps = vec![0.0_f64; columns];
    for row in small.chunks(columns) {
        for ((one, next), step) in row.iter().zip(row.iter().skip(1)).zip(&mut steps) {
            let gap = if one.wide || next.wide {
                room.channel
            } else {
                room.air
            };
            *step = step.max(one.ground.max_x + gap - next.ground.min_x);
        }
    }
    let mut at = Vec::with_capacity(small.len());
    let mut whole: Option<Bounds> = None;
    let mut y = 0.0;
    for (k, row) in small.chunks(columns).enumerate() {
        let above = (row.iter().map(|one| -one.ground.min_y)).fold(0.0_f64, f64::max);
        let below = (row.iter().map(|one| one.ground.max_y)).fold(0.0_f64, f64::max);
        if k > 0 {
            y += above;
        }
        let mut x = 0.0;
        for (one, step) in row.iter().zip(&steps) {
            let mark = Point { x, y };
            let stands = moved(one.ground, mark);
            whole = Some(whole.map_or(stands, |b| joined(b, stands)));
            at.push(mark);
            x += step;
        }
        y += below + room.air;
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
    1..=BLOCK_COLUMNS.max(2 * count.isqrt()).min(count.max(1))
}

/// Seats the grounds that are not standing yet beside `taken`, whose marks are `marks`: the large
/// ones in order, to the right of the first or below it, each in the shape of its `shapes` that
/// shows the map largest; then the small ones together, to the right where nothing is clearly
/// larger. O(large · shapes · grounds² + columns · (small + grounds²)); `None` once `stop` answers yes.
pub(super) fn arrange(
    taken: &[Bounds],
    marks: &[Point],
    large: &[Vec<Bounds>],
    small: &[Small],
    room: Room,
    stop: &Stop<'_>,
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
            let Some(seat) = seat(&taken, &marks, ground, room, after_the_first, stop) else {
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
            let (at, ground) = block(small, columns, room);
            let Some(seat) = seat(&taken, &[], ground, room, beside, stop) else {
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

/// Every project is small: they stand in one block, the first at the origin, in the number of columns
/// that shows it largest, a channel between two of a row; between rows too, unless the block's own
/// air shows the map clearly larger. O(projects · columns).
pub(super) fn arrange_small(small: &[Small], room: Room) -> Option<Arranged> {
    let mut best: Option<(f64, (Vec<Point>, Bounds))> = None;
    let small: Vec<Small> = (small.iter())
        .map(|one| Small { wide: true, ..*one })
        .collect();
    // Of equal ones the first: the wider air, then fewer columns.
    for (air, costs) in [(room.channel, 1.0), (room.air, CLOSER_ROWS)] {
        for columns in columns_tried(small.len()) {
            let made = block(&small, columns, Room { air, ..room });
            let cost = shown_in(room.area, made.1) * costs;
            if best
                .as_ref()
                .is_none_or(|(least, _)| cost < least - EPSILON)
            {
                best = Some((cost, made));
            }
        }
    }
    best.map(|(_, (at, extent))| Arranged {
        large: Vec::new(),
        small: at,
        extent,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stop::tests::After;

    const ROOM: Room = Room {
        area: AreaPx {
            width: 1200.0,
            height: 700.0,
        },
        channel: 96.0,
        air: 56.0,
    };

    #[test]
    fn a_place_shared_by_a_row_is_tried_once_and_keeps_its_turn() {
        let (taken, marks) = ([(0.0, 100.0), (0.0, 100.0)], [196.0, 50.0, 196.0]);
        let tried = places(&taken, marks.into_iter(), (0.0, 100.0), (0.0, 100.0), 96.0);
        // Past the row, before it, in line past it, in line with its middle, and centred on it.
        let turns = [
            (196.0, false),
            (-196.0, false),
            (196.0, true),
            (50.0, true),
            (0.0, true),
        ];
        assert_eq!(
            tried, turns,
            "the first of two places that cost the same is taken"
        );
    }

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
            let got = arrange(
                &[main],
                &[ORIGIN],
                &[vec![ground]],
                &[],
                ROOM,
                &Stop::never(),
            )
            .unwrap();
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
        let got = arrange(&[main], &[ORIGIN], &large, &[], ROOM, &Stop::never()).unwrap();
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
    fn a_wide_project_keeps_the_channel_in_its_row_and_every_other_the_air() {
        let wide = Small {
            ground: around(150.0, 60.0),
            wide: true,
        };
        let single = Small {
            ground: around(50.0, 80.0),
            wide: false,
        };
        let small = [wide, wide, single, single, wide, single];
        for columns in 1..=6 {
            let (at, _) = block(&small, columns, ROOM);
            for (k, one) in small.iter().enumerate() {
                assert!((at[k].x - at[k % columns].x).abs() < 1e-9, "{k} in line");
                for (other, near) in small.iter().enumerate().skip(k + 1) {
                    let same_row = k / columns == other / columns;
                    let gap = if same_row && (one.wide || near.wide) {
                        ROOM.channel
                    } else {
                        ROOM.air
                    };
                    let (a, b) = (moved(one.ground, at[k]), moved(near.ground, at[other]));
                    assert!(apart(a, b, gap), "{k} and {other} in {columns} columns");
                }
            }
        }
    }

    /// The sweep against the test of every place with every box it replaced.
    #[test]
    fn a_seat_finds_the_places_that_are_free_of_every_box() {
        let mut seed = 5_u64;
        let mut lot = |most: f64| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            (seed >> 40) as f64 / 16_777_216.0 * most
        };
        for n in 1..40 {
            let taken: Vec<Bounds> = (0..n)
                .map(|_| {
                    let at = Point {
                        x: lot(3000.0),
                        y: lot(3000.0),
                    };
                    moved(around(20.0 + lot(300.0), 20.0 + lot(300.0)), at)
                })
                .collect();
            let ys: Vec<(f64, bool)> = (0..60).map(|_| (lot(4000.0) - 500.0, false)).collect();
            let mut sorted: Vec<usize> = (0..ys.len()).collect();
            sorted.sort_by(|&a, &b| ys[a].0.total_cmp(&ys[b].0));
            let mut by_top: Vec<usize> = (0..taken.len()).collect();
            by_top.sort_by(|&a, &b| taken[a].min_y.total_cmp(&taken[b].min_y));
            let (ground, x) = (around(90.0, 140.0), lot(3000.0));
            let free = free_at(
                &taken,
                &by_top,
                (&ys, &sorted),
                (x - 90.0, x + 90.0),
                (-140.0, 140.0),
                ROOM.channel,
            );
            for (&(y, _), free) in ys.iter().zip(free) {
                let stands = moved(ground, Point { x, y });
                let clear = taken.iter().all(|&b| apart(b, stands, ROOM.channel));
                assert_eq!(free, clear, "{n} boxes, {x} {y}");
            }
        }
    }

    #[test]
    fn a_seat_no_longer_asked_for_is_given_up_at_the_next_column() {
        let after = After::new(3);
        let asked = || after.ask();
        let main = around(400.0, 300.0);
        let one = vec![around(300.0, 200.0)];
        assert!(arrange(&[main], &[ORIGIN], &[one], &[], ROOM, &Stop::new(&asked)).is_none());
        assert_eq!(after.calls(), 3);
    }

    #[test]
    fn a_block_stands_to_the_right_unless_another_side_shows_the_map_clearly_larger() {
        let one = Small {
            ground: around(50.0, 80.0),
            wide: false,
        };
        let main = around(500.0, 400.0);
        let beside = arrange(&[main], &[ORIGIN], &[], &[one, one], ROOM, &Stop::never()).unwrap();
        assert!(beside.small.iter().all(|at| at.x > main.max_x));
        let broad = Small {
            ground: around(150.0, 80.0),
            wide: false,
        };
        let wide = around(900.0, 150.0);
        let below = arrange(
            &[wide],
            &[ORIGIN],
            &[],
            &[broad, broad],
            ROOM,
            &Stop::never(),
        )
        .unwrap();
        assert!(below.small.iter().all(|at| at.y > wide.max_y));
    }
}
