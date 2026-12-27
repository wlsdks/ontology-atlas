//! What each window that Atlas draws itself is drawn with. The numbers are points from the top left corner
//! of what holds them.

use objc2::rc::Retained;
use objc2_app_kit::{NSBezierPath, NSColor, NSWorkspace};
use objc2_foundation::{NSPoint, NSRect, NSSize};

/// A colour as red, green, blue and how much of it stands over what is below.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Colour(pub(super) u8, pub(super) u8, pub(super) u8, pub(super) f64);

pub(super) const fn white(share: f64) -> Colour {
    Colour(255, 255, 255, share)
}

pub(super) const fn black(share: f64) -> Colour {
    Colour(0, 0, 0, share)
}

impl Colour {
    pub(super) fn shown(self) -> Retained<NSColor> {
        let part = |value: u8| f64::from(value) / 255.0;
        NSColor::colorWithSRGBRed_green_blue_alpha(part(self.0), part(self.1), part(self.2), self.3)
    }

    pub(super) fn hex(self) -> String {
        format!("#{:02X}{:02X}{:02X}", self.0, self.1, self.2)
    }
}

pub(super) const fn rect(x: f64, y: f64, width: f64, height: f64) -> NSRect {
    NSRect::new(NSPoint::new(x, y), NSSize::new(width, height))
}

pub(super) fn inset(frame: NSRect, by: f64) -> NSRect {
    rect(
        frame.origin.x + by,
        frame.origin.y + by,
        2.0f64.mul_add(-by, frame.size.width),
        2.0f64.mul_add(-by, frame.size.height),
    )
}

pub(super) fn rounded(frame: NSRect, corner: f64) -> Retained<NSBezierPath> {
    NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(frame, corner, corner)
}

pub(super) fn fill(frame: NSRect, corner: f64, colour: Colour) {
    colour.shown().setFill();
    rounded(frame, corner).fill();
}

pub(super) fn stroke(path: &NSBezierPath, width: f64, colour: Colour) {
    colour.shown().setStroke();
    path.setLineWidth(width);
    path.stroke();
}

pub(super) fn wants_no_motion() -> bool {
    NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceMotion()
}
