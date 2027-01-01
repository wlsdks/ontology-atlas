//! A Moru as he stands on the screen, large or small and dressed or not, in a window of his own.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use objc2::rc::Retained;
use objc2_app_kit::{
    NSAffineTransformNSAppKitAdditions as _, NSGraphicsContext, NSImage, NSImageInterpolation,
};
use objc2_foundation::{MainThreadMarker, NSAffineTransform, NSPoint, NSRect, NSSize};

use super::acts::{CELL, Clip, Shot};
use super::is_under_the_pointer;
use crate::app_shell::dark_panel::{floating_window, image, in_each_space};
use crate::app_shell::paint::{black, fill, rect};
use crate::app_shell::system_calls::macos::panel::{KeyPanel, PartView, ReadAs, Touch, draw_part};

/// The floor of a cell below its top. The rest is empty.
const FEET: f64 = 100.0;

macro_rules! friends {
    ([$($who:ident $name:literal),* $(,)?] in $clips:tt) => {
        /// Himself, or a friend in the same drawings with another coat or something on the head.
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        pub(super) enum Who { Moru, $($who),* }

        impl Who {
            #[cfg(test)]
            pub(super) const ALL: &[Self] = &[Self::Moru, $(Self::$who),*];

            /// `None` for an act no friend was drawn in.
            pub(super) const fn sheet(self, clip: Clip) -> Option<&'static [u8]> {
                match self {
                    Self::Moru => Some(clip.sheet()),
                    $(Self::$who => friends!(@sheet $name clip $clips)),*
                }
            }
        }
    };
    (@sheet $name:literal $clip:ident [$($of:ident $file:literal),* $(,)?]) => {
        match $clip {
            $(Clip::$of => Some(include_bytes!(concat!(
                "../../../../../assets/brand/moru/cast/", $name, "-", $file, ".png"
            )).as_slice()),)*
            _ => None,
        }
    };
}

friends! {
    [Horn "horn", Unicorn "unicorn", Dragon "dragon", Rabbit "rabbit", Builder "builder", Santa "santa", Party "party"]
    in [
        PickedUp "picked-up", Galumph "galumph-left", LookAtMe "look-at-me", Twirl "twirl", Giggle "giggle",
        Serenade "serenade", Startled "startled", Thanks "thanks", HopOut "hop-out",
    ]
}

pub(super) struct Body {
    pub(super) window: Retained<KeyPanel>,
    pub(super) view: Retained<PartView>,
    who: Who,
    /// Of his own size. Halves alone keep his pixels square.
    scale: f64,
    drawn: Rc<Drawn>,
}

#[derive(Default)]
struct Drawn {
    shot: Cell<Option<Shot>>,
    sheet: RefCell<Option<(Clip, Retained<NSImage>)>>,
}

impl Body {
    /// Not yet on the screen.
    pub(super) fn new(
        mtm: MainThreadMarker,
        (who, scale): (Who, f64),
        spoken: &str,
        feels: impl Fn(Touch) + 'static,
    ) -> Self {
        let window = floating_window(mtm);
        window.setCollectionBehavior(in_each_space(false));
        // His own shadow would be made anew for each cell.
        window.setHasShadow(false);
        let drawn = Rc::new(Drawn::default());
        let seen = Rc::clone(&drawn);
        let whole = rect(0.0, 0.0, CELL * scale, CELL * scale);
        let view = PartView::new(mtm, whole, move |_| draw(&seen, scale), feels);
        view.is_read(ReadAs::Button, spoken, None);
        window.setFrame_display(whole, false);
        window.setContentView(Some(&view));
        window.setAlphaValue(1.0);
        Self {
            window,
            view,
            who,
            scale,
            drawn,
        }
    }

    pub(super) fn shot(&self) -> Option<Shot> {
        self.drawn.shot.get()
    }

    pub(super) fn is_under_the_pointer(&self) -> bool {
        is_under_the_pointer(&self.window)
    }

    pub(super) fn stands_at(&self, shot: Shot, screen: NSRect) {
        let was = self.drawn.shot.replace(Some(shot));
        let looks_another = was.is_none_or(|was| {
            (was.clip, was.cell, was.stands, was.is_turned)
                != (shot.clip, shot.cell, shot.stands, shot.is_turned)
                || was.size.to_bits() != shot.size.to_bits()
        });
        if was.is_none_or(|was| was.clip != shot.clip) {
            let sheet = self.who.sheet(shot.clip).and_then(sheet_of);
            self.drawn
                .sheet
                .replace(sheet.map(|sheet| (shot.clip, sheet)));
        }
        let NSRect { origin, size } = screen;
        let left = origin.x + shot.x - CELL * self.scale / 2.0;
        let foot = origin.y + size.height - shot.y - (CELL - FEET) * self.scale;
        self.window
            .setFrameOrigin(NSPoint::new(left.round(), foot.round()));
        if looks_another {
            self.view.setNeedsDisplay(true);
        }
    }
}

fn sheet_of(sheet: &[u8]) -> Option<Retained<NSImage>> {
    let sheet = image(sheet)?;
    let NSSize { width, height } = sheet.size();
    sheet.setSize(NSSize::new(width * CELL / height, CELL));
    Some(sheet)
}

fn draw(drawn: &Drawn, scale: f64) {
    let sheet = drawn.sheet.borrow();
    let (Some(shot), Some((_, sheet))) = (drawn.shot.get(), &*sheet) else {
        return;
    };
    let Some(context) = NSGraphicsContext::currentContext() else {
        return;
    };
    if shot.stands {
        let shadow = rect(CELL / 2.0 - 32.0, FEET - 4.0, 64.0, 8.0);
        fill(scaled(shadow, scale), 4.0 * scale, black(0.18));
    }
    if shot.is_turned {
        let turn = NSAffineTransform::transform();
        turn.translateXBy_yBy(CELL * scale, 0.0);
        turn.scaleXBy_yBy(-1.0, 1.0);
        turn.concat();
    }
    let left = shot.clip.middle().mul_add(-shot.size, CELL / 2.0);
    let top = (FEET + shot.clip.feet_lower()).mul_add(-shot.size, FEET);
    let cell = rect(left, top, CELL * shot.size, CELL * shot.size);
    let from = NSRect::new(
        NSPoint::new(f64::from(shot.cell) * CELL, 0.0),
        NSSize::new(CELL, CELL),
    );
    context.setImageInterpolation(NSImageInterpolation::None);
    draw_part(sheet, scaled(cell, scale), from);
}

fn scaled(NSRect { origin, size }: NSRect, by: f64) -> NSRect {
    rect(
        origin.x * by,
        origin.y * by,
        size.width * by,
        size.height * by,
    )
}
