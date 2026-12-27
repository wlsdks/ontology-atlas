//! Where the control stands: at the bottom right of what the Dock and the menu bar leave free, whatever its
//! width, so its right edge never moves. Beside the Dock it could stand only by the width of the Dock, which
//! nothing tells: the one window of the Dock covers the whole screen.

use objc2_foundation::{NSPoint, NSRect};

use super::layout::HIGH;
use crate::app_shell::system_calls::macos::window_list::Bounds;

const FROM_THE_EDGES: f64 = 12.0;
const ABOVE_IT: f64 = 8.0;

/// As AppKit measures, from the bottom left. `free` is what the screen has free.
pub(super) fn frame(free: NSRect, width: f64) -> NSRect {
    let right = free.origin.x + free.size.width - FROM_THE_EDGES;
    let mut frame = free;
    frame.origin = NSPoint::new(right - width, free.origin.y + FROM_THE_EDGES);
    frame.size.width = width;
    frame.size.height = HIGH;
    frame
}

/// What another window of Atlas has of `screen` beside a control at `control`, both from the top left.
pub(super) fn left_by(control: Option<Bounds>, screen: Bounds) -> Bounds {
    let Some(control) = control.filter(|control| screen.overlaps(control)) else {
        return screen;
    };
    Bounds {
        height: control.top - ABOVE_IT - screen.top,
        ..screen
    }
}

#[cfg(test)]
mod tests {
    use objc2_foundation::NSSize;

    use super::*;

    #[test]
    fn its_right_edge_stays_where_it_is_whatever_it_says() {
        let free = NSRect::new(NSPoint::new(100.0, 70.0), NSSize::new(1000.0, 800.0));
        for width in [216.0, 320.0] {
            let NSRect { origin, size } = frame(free, width);
            assert_eq!((origin.x + size.width).to_bits(), 1088.0f64.to_bits());
            assert_eq!(origin.y.to_bits(), 82.0f64.to_bits());
        }
    }

    #[test]
    fn another_window_ends_above_it_and_has_the_whole_of_another_screen() {
        let bounds = |left, top, width, height| Bounds {
            left,
            top,
            width,
            height,
        };
        let screen = bounds(0.0, 33.0, 1512.0, 860.0);
        let control = Some(bounds(1284.0, 837.0, 216.0, 44.0));
        let left = left_by(control, screen);
        assert_eq!(left.bottom().to_bits(), 829.0f64.to_bits());
        let other = bounds(1512.0, 0.0, 1920.0, 1055.0);
        assert_eq!(left_by(control, other), other);
        assert_eq!(left_by(None, screen), screen);
    }
}
