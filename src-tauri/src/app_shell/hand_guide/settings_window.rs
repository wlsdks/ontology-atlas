//! Whether System Settings runs, is in front, and where its windows are. Bounds and owners alone are looked
//! at, for which macOS asks no permission.

use objc2_app_kit::{NSRunningApplication, NSWorkspace};
use objc2_foundation::NSString;

use crate::app_shell::system_calls::macos::window_list::{Bounds, ScreenWindow, on_screen};

const SYSTEM_SETTINGS: &str = "com.apple.systempreferences";

/// Each run of System Settings, by its process.
pub(super) fn runs() -> Vec<i64> {
    let id = NSString::from_str(SYSTEM_SETTINGS);
    let running = NSRunningApplication::runningApplicationsWithBundleIdentifier(&id);
    let running = running.iter().filter(|app| !app.isTerminated());
    running.map(|app| app.processIdentifier().into()).collect()
}

/// Whether one of `runs` or Atlas is the app the person uses now.
pub(super) fn is_in_front(runs: &[i64]) -> bool {
    let front = NSWorkspace::sharedWorkspace().frontmostApplication();
    front.is_some_and(|app| {
        let front = i64::from(app.processIdentifier());
        front == i64::from(std::process::id()) || runs.contains(&front)
    })
}

pub(super) fn bounds(runs: &[i64]) -> Option<Bounds> {
    around(&on_screen(), runs)
}

/// Around its window and every question that hangs on it, which may be the wider one.
fn around(windows: &[ScreenWindow], runs: &[i64]) -> Option<Bounds> {
    let own = windows
        .iter()
        .filter(|window| window.is_ordinary && window.is_solid && runs.contains(&window.owner));
    own.map(|window| window.bounds).reduce(|one, other| {
        let (left, top) = (one.left.min(other.left), one.top.min(other.top));
        Bounds {
            left,
            top,
            width: one.right().max(other.right()) - left,
            height: one.bottom().max(other.bottom()) - top,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn window(owner: i64, left: f64, width: f64) -> ScreenWindow {
        ScreenWindow {
            owner,
            is_ordinary: true,
            floats: false,
            is_solid: true,
            bounds: Bounds {
                left,
                top: 100.0,
                width,
                height: 500.0,
            },
        }
    }

    #[test]
    fn a_question_wider_than_its_window_counts_and_menus_and_others_do_not() {
        let menu = ScreenWindow {
            is_ordinary: false,
            ..window(7, 1000.0, 300.0)
        };
        let faint = ScreenWindow {
            is_solid: false,
            ..window(7, 1400.0, 300.0)
        };
        let all = [
            menu,
            faint,
            window(3, 0.0, 1512.0),
            window(7, 150.0, 800.0),
            window(7, 200.0, 715.0),
        ];
        assert_eq!(around(&all, &[7]), Some(window(7, 150.0, 800.0).bounds));
        assert_eq!(around(&all, &[8]), None);
    }
}
