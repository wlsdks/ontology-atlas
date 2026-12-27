//! Where the children of a crowded parent stand: one the map folds behind a chip and opens on
//! demand.
//! Children come with the one of most interest first, and what still overlaps is parted afterwards.

use std::f64::consts::PI;

use super::number;
use super::rings::Placed;

/// A capability drawn at its largest is 30.8 across, and the parting knows only its radius at rest.
const BESIDE: f64 = 34.0;
const FAN_SPREAD: f64 = PI * 0.62;

/// How many whole `spacing`s go into `room`.
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "a ratio of two positive lengths, and a float cast saturates"
)]
fn whole_in(room: f64, spacing: f64) -> usize {
    (room / spacing).floor() as usize
}

/// The places of `count` children of `parent` in arcs facing outward, a further one when one fills;
/// the first is `ring` away. O(count).
pub(super) fn crowd(parent: Placed, count: usize, ring: f64) -> Vec<Placed> {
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
