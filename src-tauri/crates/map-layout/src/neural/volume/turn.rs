//! How large a pack can be drawn while a whole turn of it stays on the canvas. The page fits the
//! camera by the same arithmetic (`dome-view/camera/turn-fit.ts`).

use super::super::{Point3, REST_PITCH};
use crate::seed::hypot;

/// The room a 1512 by 900 window leaves with INDEX folded, px from the canvas's centre: the widest
/// the fit meets, where a turn costs the most.
const ACROSS: Axis = Axis {
    centre: 0.0,
    half: 697.0,
    canvas_half: 712.0,
};
const DOWN: Axis = Axis {
    centre: 48.0,
    half: 319.0,
    canvas_half: 438.0,
};

/// One screen axis: the free area the rest pose stays in and the canvas a turn stays on.
struct Axis {
    centre: f64,
    half: f64,
    canvas_half: f64,
}

/// What the rest pose or a turn spans on one axis.
#[derive(Clone, Copy)]
struct Span {
    low: f64,
    high: f64,
}

impl Span {
    fn hold(&mut self, low: f64, high: f64) {
        self.low = self.low.min(low);
        self.high = self.high.max(high);
    }
}

impl Axis {
    /// Each limit is one edge of the rest pose or the turn against an edge it must not cross while
    /// another holds.
    fn scale(&self, rest: Span, turn: Span) -> f64 {
        let Axis {
            centre,
            half,
            canvas_half,
        } = self;
        let over = |room: f64, span: f64| room / span.max(1e-6);
        over(2.0 * half, rest.high - rest.low)
            .min(over(2.0 * canvas_half, turn.high - turn.low))
            .min(over(canvas_half + half + centre, rest.high - turn.low))
            .min(over(canvas_half + half - centre, turn.high - rest.low))
    }
}

/// The zooms a pack could be drawn at: filling the free area at rest, and with a whole turn held on
/// the canvas too.
pub(super) struct Zooms {
    pub rest: f64,
    pub held: f64,
}

/// `drawn` is each centre as the rest pose draws it, y up, and its lens scale. O(k).
pub(super) fn zooms(points: &[Point3], drawn: &[[f64; 3]], reaches: &[f64], lens: f64) -> Zooms {
    let empty = Span {
        low: f64::INFINITY,
        high: f64::NEG_INFINITY,
    };
    let centred = Span {
        low: 0.0,
        high: 0.0,
    };
    let (mut rest_x, mut rest_y) = (empty, empty);
    let (mut turn_x, mut turn_y) = (centred, centred);
    let (cos, sin) = (libm::cos(REST_PITCH), libm::sin(REST_PITCH));
    for ((&[x, y, z], &[at_x, at_y, scale]), &reach) in points.iter().zip(drawn).zip(reaches) {
        let around = reach * scale;
        rest_x.hold(at_x - around, at_x + around);
        rest_y.hold(-at_y - around, -at_y + around);
        // A point's drawn height only rises as it swings from the near end to the far end, so
        // those two ends are the extremes.
        let radius = hypot(x, z);
        let to_lens = lens - y * sin;
        let swing = radius * cos;
        let (far, near) = (lens / (to_lens + swing), lens / (to_lens - swing));
        let up = (y * cos + radius * sin) * far;
        let down = (radius * sin - y * cos) * near;
        let side_squared = to_lens * to_lens - swing * swing;
        let side =
            (radius * lens) / libm::sqrt(side_squared) + reach * ((lens * to_lens) / side_squared);
        turn_x.hold(-side, side);
        turn_y.hold(-up - reach * far, down + reach * near);
    }
    let scale = |turn_x, turn_y| ACROSS.scale(rest_x, turn_x).min(DOWN.scale(rest_y, turn_y));
    Zooms {
        rest: scale(rest_x, rest_y),
        held: scale(turn_x, turn_y),
    }
}
