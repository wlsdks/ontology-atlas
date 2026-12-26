//! What the rows of the panel stand on: the system's own material, and over it a colour that lets every word
//! be read whatever lies behind.

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2_app_kit::{
    NSAutoresizingMaskOptions, NSBezierPath, NSColor, NSGlassEffectView, NSImage,
    NSImageResizingMode, NSView, NSVisualEffectBlendingMode, NSVisualEffectMaterial,
    NSVisualEffectState, NSVisualEffectView, NSWorkspace,
};
use objc2_foundation::{MainThreadMarker, NSEdgeInsets, NSRect, NSSize};
use objc2_quartz_core::CALayer;

use super::drawing::{self, CORNER, Palette, Wishes};
use crate::app_shell::system_calls::macos::panel::{PartView, has_glass, is_mac_dark};

pub(super) fn wishes() -> Wishes {
    let workspace = NSWorkspace::sharedWorkspace();
    Wishes {
        is_dark: is_mac_dark(),
        no_transparency: workspace.accessibilityDisplayShouldReduceTransparency(),
        more_contrast: workspace.accessibilityDisplayShouldIncreaseContrast(),
    }
}

/// Glass where macOS has it, else its older material, and over it the colour that lets every word be read.
pub(super) fn ground(
    mtm: MainThreadMarker,
    bounds: NSRect,
    wishes: Wishes,
) -> Vec<Retained<NSView>> {
    let material: Option<Retained<NSView>> = if wishes.no_transparency {
        None
    } else if has_glass() {
        let glass = NSGlassEffectView::new(mtm);
        glass.setCornerRadius(CORNER);
        Some(Retained::into_super(glass))
    } else {
        let effect = NSVisualEffectView::new(mtm);
        effect.setMaterial(NSVisualEffectMaterial::Popover);
        effect.setBlendingMode(NSVisualEffectBlendingMode::BehindWindow);
        effect.setState(NSVisualEffectState::Active);
        effect.setMaskImage(Some(&corners()));
        Some(Retained::into_super(effect))
    };
    let palette = Palette::of(wishes);
    let tint = PartView::new(
        mtm,
        bounds,
        move |bounds| drawing::draw_ground(bounds, &palette),
        |_| {},
    );
    let views: Vec<Retained<NSView>> = material
        .into_iter()
        .chain([Retained::into_super(tint)])
        .collect();
    for view in &views {
        view.setFrame(bounds);
        grows(view);
    }
    views
}

/// As large as the window, whose corners cut whatever it holds.
pub(super) fn cuts_corners(view: &NSView) {
    grows(view);
    view.setWantsLayer(true);
    let layer: Option<Retained<CALayer>> = view.layer();
    if let Some(layer) = layer {
        layer.setCornerRadius(CORNER);
        layer.setMasksToBounds(true);
    }
}

fn grows(view: &NSView) {
    view.setAutoresizingMask(
        NSAutoresizingMaskOptions::ViewWidthSizable | NSAutoresizingMaskOptions::ViewHeightSizable,
    );
}

/// Where the older material stands: a square with the panel's corners, stretched in its middle.
fn corners() -> Retained<NSImage> {
    let across = 2.0 * CORNER + 1.0;
    let draws = RcBlock::new(|frame: NSRect| {
        NSColor::blackColor().setFill();
        NSBezierPath::bezierPathWithRoundedRect_xRadius_yRadius(frame, CORNER, CORNER).fill();
        Bool::YES
    });
    let size = NSSize::new(across, across);
    let image = NSImage::imageWithSize_flipped_drawingHandler(size, false, &draws);
    image.setCapInsets(NSEdgeInsets {
        top: CORNER,
        left: CORNER,
        bottom: CORNER,
        right: CORNER,
    });
    image.setResizingMode(NSImageResizingMode::Stretch);
    image
}
