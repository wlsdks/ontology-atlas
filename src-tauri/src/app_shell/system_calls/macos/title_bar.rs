//! The window's own buttons (close, minimise, zoom) placed on the app's drawn title bar. AppKit
//! publishes no setter for their place, so the titlebar container is resized to the bar and each
//! button moved inside it; AppKit lays them out again when the window changes, so callers repeat it.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSView, NSWindow, NSWindowButton, NSWindowStyleMask};
use objc2_foundation::{NSPoint, NSRect, NSSize};

/// What AppKit drew: one button's size and the distance from one button's left edge to the next.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct WindowButtonMetrics {
    pub(crate) width: f64,
    pub(crate) height: f64,
    pub(crate) spacing: f64,
}

/// Resizes the titlebar to `bar_height` at the window's top and puts button `i` (close, minimise,
/// zoom) at `origin(i, metrics)`, measured from the bar's left and bottom edges. Does nothing in
/// full screen, where the buttons live in the menu bar's own window, or when AppKit drew none.
pub(crate) fn place_window_buttons(
    ns_window: *mut std::ffi::c_void,
    bar_height: f64,
    origin: impl Fn(usize, WindowButtonMetrics) -> (f64, f64),
) {
    if ns_window.is_null() || MainThreadMarker::new().is_none() {
        return;
    }
    // SAFETY: `ns_window` is the live NSWindow Tauri answered for the main window, and the check
    // above keeps every AppKit call on the main thread.
    let window: &NSWindow = unsafe { &*ns_window.cast::<NSWindow>() };
    if window.styleMask().contains(NSWindowStyleMask::FullScreen) {
        return;
    }
    let buttons = [
        window.standardWindowButton(NSWindowButton::CloseButton),
        window.standardWindowButton(NSWindowButton::MiniaturizeButton),
        window.standardWindowButton(NSWindowButton::ZoomButton),
    ];
    let [Some(close), Some(minimise), Some(zoom)] = buttons else {
        return;
    };
    // SAFETY: `superview` only reads the view tree, on the main thread; AppKit nests each button
    // in the titlebar view, and that in the titlebar container.
    let Some(titlebar) = (unsafe { close.superview() }) else {
        return;
    };
    // SAFETY: as above.
    let Some(container) = (unsafe { titlebar.superview() }) else {
        return;
    };

    let mut container_frame = container.frame();
    container_frame.size.height = bar_height;
    container_frame.origin.y = window.frame().size.height - bar_height;
    container.setFrame(container_frame);
    titlebar.setFrame(NSRect::new(
        NSPoint::new(0.0, 0.0),
        NSSize::new(container_frame.size.width, bar_height),
    ));

    let close_frame = close.frame();
    let metrics = WindowButtonMetrics {
        width: close_frame.size.width,
        height: close_frame.size.height,
        spacing: minimise.frame().origin.x - close_frame.origin.x,
    };
    let views: [&NSView; 3] = [&close, &minimise, &zoom];
    for (index, view) in views.into_iter().enumerate() {
        let (x, y) = origin(index, metrics);
        view.setFrameOrigin(NSPoint::new(x, y));
    }
}
