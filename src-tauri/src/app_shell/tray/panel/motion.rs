//! How one layout becomes the next. Nothing here waits or draws: it says where a thing stands at a share of
//! the way.

use std::time::Duration;

use objc2_foundation::NSRect;

use super::layout::{Layout, rect};

pub(super) const LEAVES: Duration = Duration::from_millis(120);
const CROSSES: Duration = Duration::from_millis(120);
const GROWS: Duration = Duration::from_millis(180);
/// The two inner points of the curve, as CSS writes them.
const CURVE: [(f64, f64); 2] = [(0.25, 0.1), (0.25, 1.0)];

const MOVED_AWAY: f64 = 0.6;

/// None where only words changed: those change at once.
pub(super) fn lasts(from: &Layout, to: &Layout) -> Option<Duration> {
    let places = |layout: &Layout| -> Vec<_> {
        let under = layout.unfolded.iter().flat_map(|(_, area)| &area.parts);
        let parts = layout.rows.parts.iter().chain(under);
        let parts = parts.flat_map(|part| std::iter::once(part).chain(&part.parts));
        parts.map(|part| (part.name.clone(), part.frame)).collect()
    };
    if from.height.to_bits() != to.height.to_bits() {
        Some(GROWS)
    } else if places(from) != places(to) {
        Some(CROSSES)
    } else {
        None
    }
}

/// How far a motion is, both from 0 to 1, by the curve.
pub(super) fn eased(share: f64) -> f64 {
    if share >= 1.0 {
        return 1.0;
    }
    let [(x1, y1), (x2, y2)] = CURVE;
    let on = |at: f64, one: f64, two: f64| {
        let rest = 1.0 - at;
        3.0 * rest * rest * at * one + 3.0 * rest * at * at * two + at * at * at
    };
    let (mut low, mut high) = (0.0, 1.0);
    // Half of what is left each time: far below a pixel after this many.
    for _ in 0..20 {
        let middle = f64::midpoint(low, high);
        if on(middle, x1, x2) < share {
            low = middle;
        } else {
            high = middle;
        }
    }
    on(low, y1, y2)
}

/// How much of a new part is seen: none until what stood in its place has mostly moved away.
pub(super) fn arrived(share: f64) -> f64 {
    ((share - MOVED_AWAY) / (1.0 - MOVED_AWAY)).max(0.0)
}

pub(super) fn between(from: NSRect, to: NSRect, share: f64) -> NSRect {
    rect(
        mix(from.origin.x, to.origin.x, share),
        mix(from.origin.y, to.origin.y, share),
        mix(from.size.width, to.size.width, share),
        mix(from.size.height, to.size.height, share),
    )
}

pub(super) fn mix(from: f64, to: f64, share: f64) -> f64 {
    (to - from).mul_add(share, from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_motion_begins_and_ends_where_it_says_and_never_turns_back() {
        let steps: Vec<f64> = (0..=100).map(|at| eased(f64::from(at) / 100.0)).collect();
        assert!(steps[0].abs() < 1e-4, "{}", steps[0]);
        assert!((steps[100] - 1.0).abs() < 1e-9);
        assert!(steps.windows(2).all(|two| two[0] <= two[1]));
        // Where a browser puts the middle of this curve.
        assert!((steps[50] - 0.802).abs() < 0.002, "{}", steps[50]);
    }
}
