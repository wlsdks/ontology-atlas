//! What the windows of the hand share that Atlas draws on its own dark ground, light on dark whatever the Mac
//! is set to: the colours, the ground, a part that shows it is pointed at, and a thing on its way in or out.

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant};

use objc2::AnyThread as _;
use objc2::rc::{Retained, Weak};
use objc2_app_kit::{
    NSColor, NSFloatingWindowLevel, NSImage, NSWindowCollectionBehavior, NSWorkspace,
};
use objc2_foundation::{MainThreadMarker, NSData, NSRect, NSSize};

use super::paint::{Colour, fill, inset, rounded, stroke, white};
use super::system_calls::macos::panel::{KeyPanel, PartView, Touch};

const CORNER: f64 = 12.0;
pub(super) const GROUND: Colour = Colour(0x12, 0x12, 0x11, 1.0);
pub(super) const FIRST: Colour = Colour(0xF3, 0xF2, 0xEE, 1.0);
pub(super) const SECOND: Colour = Colour(0xD2, 0xD0, 0xC9, 1.0);
pub(super) const THIRD: Colour = Colour(0xA4, 0xA2, 0x9B, 1.0);
pub(super) const FOURTH: Colour = Colour(0x86, 0x84, 0x7E, 1.0);
pub(super) const IVORY: Colour = Colour(0xE9, 0xE7, 0xE0, 1.0);
pub(super) const ON_IVORY: Colour = Colour(0x14, 0x14, 0x13, 1.0);

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Palette {
    pub(super) third: Colour,
    pub(super) edge: Colour,
    pub(super) line: Colour,
    /// The person wants more contrast: what is told by its shade alone gets an edge too.
    pub(super) has_edges: bool,
}

impl Palette {
    pub(super) fn of_the_person() -> Self {
        let workspace = NSWorkspace::sharedWorkspace();
        Self::of(workspace.accessibilityDisplayShouldIncreaseContrast())
    }

    pub(super) const fn of(more_contrast: bool) -> Self {
        if more_contrast {
            Self {
                third: SECOND,
                edge: SECOND,
                line: SECOND,
                has_edges: true,
            }
        } else {
            Self {
                third: THIRD,
                edge: white(0.14),
                line: white(0.06),
                has_edges: false,
            }
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Touched {
    pub(super) is_over: bool,
    pub(super) is_held: bool,
}

pub(super) fn draw_ground(bounds: NSRect, palette: Palette) {
    fill(bounds, CORNER, GROUND);
    let edge = rounded(inset(bounds, 0.5), CORNER - 0.5);
    stroke(&edge, 1.0, palette.edge);
}

/// Laid over a part that is pointed at or held.
pub(super) const fn wash(touched: Touched) -> Colour {
    white(match touched {
        Touched { is_held: true, .. } => 0.16,
        Touched { is_over: true, .. } => 0.10,
        _ => 0.0,
    })
}

pub(super) fn image(bytes: &[u8]) -> Option<Retained<NSImage>> {
    NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(bytes))
}

/// How much of a thing is seen, on its way from none to all or back.
pub(super) struct Fade {
    began: Instant,
    lasts: Duration,
}

impl Fade {
    pub(super) fn begins(lasts: Duration) -> Self {
        Self {
            began: Instant::now(),
            lasts,
        }
    }

    pub(super) fn share(&self) -> f64 {
        let share = self.began.elapsed().div_duration_f64(self.lasts);
        share.min(1.0)
    }
}

/// Over every other window and in each Space, taking neither the keyboard nor the front, and unseen as yet.
pub(super) fn floating_window(mtm: MainThreadMarker) -> Retained<KeyPanel> {
    let window = KeyPanel::new(mtm, NSSize::new(1.0, 1.0), |_| {}, || {});
    window.never_takes_keyboard();
    window.setLevel(NSFloatingWindowLevel);
    window.setCollectionBehavior(in_each_space(true));
    window.setOpaque(false);
    window.setBackgroundColor(Some(&NSColor::clearColor()));
    window.setHasShadow(true);
    window.setHidesOnDeactivate(false);
    // Hidden with Atlas it would be shown only by showing all of Atlas over what the person does.
    window.setCanHide(false);
    window.setAlphaValue(0.0);
    window
}

/// macOS leaves a window that may not join it out of the Space of an app in full screen.
pub(super) fn in_each_space(also_in_full_screen: bool) -> NSWindowCollectionBehavior {
    let all =
        NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::IgnoresCycle;
    if also_in_full_screen {
        all | NSWindowCollectionBehavior::FullScreenAuxiliary
    } else {
        all | NSWindowCollectionBehavior::FullScreenNone
    }
}

/// Drawn anew each time a pointer comes, goes or holds it. Without `presses` it feels none.
pub(super) fn part_view(
    mtm: MainThreadMarker,
    frame: NSRect,
    draws: impl Fn(Touched) + 'static,
    presses: Option<Box<dyn Fn()>>,
) -> Retained<PartView> {
    let touched = Rc::new(Cell::new(Touched::default()));
    let drawn = Rc::clone(&touched);
    let own: Rc<RefCell<Option<Weak<PartView>>>> = Rc::default();
    let itself = Rc::clone(&own);
    let view = PartView::new(
        mtm,
        frame,
        move |_| draws(drawn.get()),
        move |touch| {
            let Some(presses) = &presses else {
                return;
            };
            let mut now = touched.get();
            match touch {
                Touch::Over { is_inside } => now.is_over = is_inside,
                Touch::Held { is_inside } => now.is_held = is_inside,
                Touch::Began => {}
                Touch::Pressed => presses(),
            }
            if touched.replace(now) != now {
                let view = itself.borrow().as_ref().and_then(Weak::load);
                if let Some(view) = view {
                    view.setNeedsDisplay(true);
                }
            }
        },
    );
    own.replace(Some(Weak::from_retained(&view)));
    // Each part is drawn in the measure of the whole.
    view.setBoundsOrigin(frame.origin);
    view
}
