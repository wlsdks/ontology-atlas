//! Where the windows on the screen stand, front to back. macOS answers all it says of a window at
//! once. Owner, layer, opacity and bounds are taken out of it, for which it asks no permission; a
//! program's name, and a title where it gives one, are never looked at.

use objc2_app_kit::NSFloatingWindowLevel;
use objc2_core_foundation::{CFArray, CFDictionary, CFNumber, CFString, CFType};
use objc2_core_graphics::{
    CGWindowListCopyWindowInfo, CGWindowListOption, kCGNullWindowID, kCGWindowAlpha,
    kCGWindowBounds, kCGWindowLayer, kCGWindowOwnerPID,
};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Bounds {
    pub(crate) left: f64,
    pub(crate) top: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Bounds {
    pub(crate) fn right(&self) -> f64 {
        self.left + self.width
    }
    pub(crate) fn bottom(&self) -> f64 {
        self.top + self.height
    }
    pub(crate) fn overlaps(&self, other: &Self) -> bool {
        self.left < other.right()
            && other.left < self.right()
            && self.top < other.bottom()
            && other.top < self.bottom()
    }
    pub(crate) fn holds(&self, x: f64, y: f64) -> bool {
        x >= self.left && x < self.right() && y >= self.top && y < self.bottom()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct ScreenWindow {
    pub(crate) owner: i64,
    /// On the layer of ordinary windows. A panel above them is often see-through, so none counts.
    pub(crate) is_ordinary: bool,
    /// On the layer right above, where Atlas has the guide to the hand's permission and nothing else.
    pub(crate) floats: bool,
    pub(crate) is_solid: bool,
    pub(crate) bounds: Bounds,
}

type Facts = CFDictionary<CFString, CFType>;

fn number(facts: &Facts, key: &CFString) -> Option<f64> {
    facts.get(key)?.downcast_ref::<CFNumber>()?.as_f64()
}

fn whole(facts: &Facts, key: &CFString) -> Option<i64> {
    facts.get(key)?.downcast_ref::<CFNumber>()?.as_i64()
}

fn bounds(facts: &Facts, key: &CFString) -> Option<Bounds> {
    let found = facts.get(key)?;
    let rectangle = found.downcast_ref::<CFDictionary>()?;
    // SAFETY: macOS documents this value as `CGRectCreateDictionaryRepresentation` makes it: text
    // keys, number values. A value of another type is still a `CFType`, and `number` checks each.
    let rectangle = unsafe { rectangle.cast_unchecked::<CFString, CFType>() };
    let side = |name: &'static str| number(rectangle, &CFString::from_static_str(name));
    Some(Bounds {
        left: side("X")?,
        top: side("Y")?,
        width: side("Width")?,
        height: side("Height")?,
    })
}

/// The windows on the screen, the front one first; empty where macOS gives none. In a pool of its
/// own: the runtime's threads never end, so whatever macOS sets aside for their end would pile up.
pub(crate) fn on_screen() -> Vec<ScreenWindow> {
    objc2::rc::autoreleasepool(|_| read())
}

fn read() -> Vec<ScreenWindow> {
    let options =
        CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
    let Some(list) = CGWindowListCopyWindowInfo(options, kCGNullWindowID) else {
        return Vec::new();
    };
    // SAFETY: macOS documents the answer as an array of dictionaries with text keys; the values
    // stay `CFType`, and `number` and `bounds` check the type of each they read.
    let list: &CFArray<Facts> = unsafe { list.cast_unchecked() };
    // SAFETY: four constant names CoreGraphics exports, set before any code of the app runs.
    let (owner, layer, alpha, place) = unsafe {
        (
            kCGWindowOwnerPID,
            kCGWindowLayer,
            kCGWindowAlpha,
            kCGWindowBounds,
        )
    };
    list.iter()
        .filter_map(|facts| {
            let layer = whole(&facts, layer)?;
            Some(ScreenWindow {
                owner: whole(&facts, owner)?,
                is_ordinary: layer == 0,
                floats: isize::try_from(layer) == Ok(NSFloatingWindowLevel),
                is_solid: number(&facts, alpha)? >= 1.0,
                bounds: bounds(&facts, place)?,
            })
        })
        .collect()
}
