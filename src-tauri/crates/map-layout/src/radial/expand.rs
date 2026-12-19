//! Where the children of a crowded parent stand: one the map folds behind a chip and opens on
//! demand. The setting "Expand structure" names which of the four.
//! Children come with the one of most interest first, and what still overlaps is parted afterwards.

use std::f64::consts::{PI, TAU};

use libm::{cos, sin, sqrt};

use super::number;
use super::rings::Placed;
use crate::seed::golden_angle;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExpandStructure {
    /// A spiral disc, its centre one ring outward of the parent.
    Disc,
    /// Arcs facing outward, a further one when one fills.
    Fan,
    /// Circles round the parent.
    Ring,
    /// Columns of [`COLUMN_LENGTH`] that advance outward.
    Column,
}

/// Neighbours of a Vogel spiral `r = spacing * sqrt(i)` stand about `spacing` apart: 26 holds an
/// element (14 across) and its room.
const DISC_SPACING: f64 = 26.0;
/// A capability drawn at its largest is 30.8 across, and the parting knows only its radius at rest.
const BESIDE: f64 = 34.0;
const FAN_SPREAD: f64 = PI * 0.62;
const COLUMN_LENGTH: usize = 6;
const COLUMN_GAP: f64 = BESIDE * 1.6;

/// The places of `count` children of `parent`, whose first ring is `ring` away. O(count).
pub(super) fn crowd(
    structure: ExpandStructure,
    parent: Placed,
    count: usize,
    ring: f64,
) -> Vec<Placed> {
    match structure {
        ExpandStructure::Disc => disc(parent, count, ring),
        ExpandStructure::Fan => fan(parent, count, ring),
        ExpandStructure::Ring => circles(parent, count, ring),
        ExpandStructure::Column => columns(parent, count, ring),
    }
}

fn disc(parent: Placed, count: usize, ring: f64) -> Vec<Placed> {
    let x = parent.x + cos(parent.angle) * ring;
    let y = parent.y + sin(parent.angle) * ring;
    let golden = golden_angle();
    let child = |i: usize| {
        let angle = number(i) * golden;
        let r = DISC_SPACING * sqrt(number(i) + 0.5);
        Placed {
            x: x + cos(angle) * r,
            y: y + sin(angle) * r,
            angle: parent.angle,
        }
    };
    (0..count).map(child).collect()
}

/// How many whole `spacing`s go into `room`.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a ratio of two positive lengths, and a float cast saturates"
)]
fn whole_in(room: f64, spacing: f64) -> usize {
    (room / spacing).floor() as usize
}

fn fan(parent: Placed, count: usize, ring: f64) -> Vec<Placed> {
    let mut children = Vec::with_capacity(count);
    let mut row = 0;
    while children.len() < count {
        let r = ring + number(row) * BESIDE;
        let step = BESIDE / r;
        let take = (whole_in(FAN_SPREAD, step) + 1).min(count - children.len());
        for k in 0..take {
            let angle = parent.angle + (number(k) - number(take - 1) / 2.0) * step;
            children.push(parent.toward(angle, r));
        }
        row += 1;
    }
    children
}

/// Each circle starts opposite the outward direction.
fn circles(parent: Placed, count: usize, ring: f64) -> Vec<Placed> {
    let mut children = Vec::with_capacity(count);
    let mut r = ring;
    while children.len() < count {
        let take = whole_in(TAU * r, DISC_SPACING)
            .max(1)
            .min(count - children.len());
        for k in 0..take {
            let angle = parent.angle + PI + (number(k) / number(take)) * TAU;
            children.push(parent.toward(angle, r));
        }
        r += DISC_SPACING;
    }
    children
}

fn columns(parent: Placed, count: usize, ring: f64) -> Vec<Placed> {
    let (out_x, out_y) = (cos(parent.angle), sin(parent.angle));
    let child = |i: usize| {
        let along = ring + number(i / COLUMN_LENGTH) * COLUMN_GAP;
        let across = (number(i % COLUMN_LENGTH) - number(COLUMN_LENGTH - 1) / 2.0) * BESIDE;
        Placed {
            x: parent.x + out_x * along - out_y * across,
            y: parent.y + out_y * along + out_x * across,
            angle: parent.angle,
        }
    };
    (0..count).map(child).collect()
}
