//! A few words under the item, which ask nothing and go by themselves.

use std::time::Duration;

use dispatch2::MainThreadBound;
use objc2::MainThreadOnly as _;
use objc2_app_kit::{NSPopover, NSPopoverBehavior, NSTextField, NSView, NSViewController};
use objc2_foundation::{MainThreadMarker, NSPoint, NSRect, NSRectEdge, NSSize, NSString};
use tauri::tray::TrayIcon;
use tauri::{AppHandle, Runtime};

const WIDTH: f64 = 280.0;
const MARGIN: f64 = 14.0;
pub(super) const READ_TWICE: Duration = Duration::from_secs(15);
pub(super) const GLANCED_AT: Duration = Duration::from_secs(6);

/// A press anywhere else closes it sooner. `false` where the item is not on the screen, as when the person
/// took it off the menu bar: macOS shows nothing beside a view without a window.
pub(super) fn shows<R: Runtime>(
    app: &AppHandle<R>,
    tray: &TrayIcon<R>,
    text: String,
    stands: Duration,
) -> tauri::Result<bool> {
    let shown = tray.with_inner_tray_icon(move |tray| {
        let mtm = MainThreadMarker::new()?;
        let button = tray.ns_status_item()?.button(mtm)?;
        button.window()?;
        let popover = popover(&text, mtm);
        popover.showRelativeToRect_ofView_preferredEdge(button.bounds(), &button, NSRectEdge::MinY);
        Some(MainThreadBound::new(popover, mtm))
    })?;
    let Some(shown) = shown else {
        return Ok(false);
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(stands).await;
        let _ = app.run_on_main_thread(move || {
            if let Some(mtm) = MainThreadMarker::new() {
                shown.get(mtm).close();
            }
        });
    });
    Ok(true)
}

fn popover(text: &str, mtm: MainThreadMarker) -> objc2::rc::Retained<NSPopover> {
    let label = NSTextField::wrappingLabelWithString(&NSString::from_str(text), mtm);
    let wide = WIDTH - 2.0 * MARGIN;
    label.setPreferredMaxLayoutWidth(wide);
    let high = label.sizeThatFits(NSSize::new(wide, f64::MAX)).height;
    label.setFrame(NSRect::new(
        NSPoint::new(MARGIN, MARGIN),
        NSSize::new(wide, high),
    ));
    let size = NSSize::new(WIDTH, high + 2.0 * MARGIN);
    let view = NSView::initWithFrame(NSView::alloc(mtm), NSRect::new(NSPoint::ZERO, size));
    view.addSubview(&label);
    let holds = NSViewController::new(mtm);
    holds.setView(&view);
    let popover = NSPopover::new(mtm);
    popover.setBehavior(NSPopoverBehavior::Transient);
    popover.setContentViewController(Some(&holds));
    popover.setContentSize(size);
    popover
}

#[cfg(test)]
mod tests {
    use crate::app_shell::outside_window::words::{Language, Phrase};

    /// macOS draws the words only on the main thread, which no test has; here they are kept short.
    #[test]
    fn what_stands_there_is_read_at_a_glance() {
        for language in [
            Language::English,
            Language::Korean,
            Language::Japanese,
            Language::Chinese,
        ] {
            let words = Phrase::Stays.say(language);
            assert!(words.chars().count() <= 160, "{words}");
        }
    }
}
