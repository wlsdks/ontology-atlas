//! Puts a window on screen where nobody sees it, for a harness that measures the app while a person
//! works. WebKit stops a hidden or covered WebView's frames, and macOS still counts a fully
//! transparent window as visible, so the WebView draws at the display's full rate.

use objc2::MainThreadMarker;
use objc2_app_kit::{NSWindow, NSWindowCollectionBehavior};
use objc2_foundation::NSPoint;

/// Orders `ns_window` to the front fully transparent, letting every click through, on every Space
/// and beside a full-screen app, without making it key. It always lands on the primary display, the
/// one AppKit's coordinates start at: displays refresh at different rates, and frame figures taken on
/// two of them do not compare. Does nothing off the main thread.
pub(crate) fn order_front_unseen(ns_window: *mut std::ffi::c_void) {
    if ns_window.is_null() || MainThreadMarker::new().is_none() {
        return;
    }
    // SAFETY: `ns_window` is the live NSWindow Tauri answered for the main window, and the check
    // above puts this call on the main thread, where nothing else can release it meanwhile.
    let window: &NSWindow = unsafe { &*ns_window.cast::<NSWindow>() };
    window.setAlphaValue(0.0);
    window.setIgnoresMouseEvents(true);
    window.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    window.orderFrontRegardless();
    window.setFrameOrigin(NSPoint::new(0.0, 0.0));
}
