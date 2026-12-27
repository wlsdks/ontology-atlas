//! Whether other windows hide all of Atlas's own. macOS answers that for a page only when it is
//! sure, and calls a window visible behind one of exactly its size, so a page went on reading and
//! drawing where nobody could see it. The page asks here while another program is in front.
//!
//! It looks at each window's owner, layer, opacity and bounds, keeps none of it and answers one yes
//! or no (`.claude/rules/surface-exceptions.md`).

#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
use crate::app_shell::system_calls::macos::window_list::{Bounds, ScreenWindow, on_screen};

#[cfg(target_os = "macos")]
const LOOK_EVERY: Duration = Duration::from_secs(1);
/// So a page that rests and shows again moves again before a person has looked at it.
#[cfg(target_os = "macos")]
const LOOK_EVERY_COVERED: Duration = Duration::from_millis(250);
/// The most an answer is held back, so one whose page is gone does not look for ever.
#[cfg(target_os = "macos")]
const HELD_FOR: Duration = Duration::from_secs(30);

/// Answers once it differs from what the page knows, or after thirty seconds. Looking costs a
/// small part of carrying an answer to the page, so the looks are made here. `None` where Atlas does not
/// look: on another system, and in a run out of sight, which stands for a window in view whatever is
/// before it.
#[tauri::command]
pub(crate) async fn window_covered(known: Option<bool>) -> Option<bool> {
    #[cfg(target_os = "macos")]
    if !super::webview_verify::stays_out_of_sight() {
        let asked = Instant::now();
        loop {
            let windows = actor_kit::blocking::in_place(on_screen);
            let covered = is_covered(&windows, i64::from(std::process::id()));
            if known != Some(covered) || asked.elapsed() >= HELD_FOR {
                return Some(covered);
            }
            tokio::time::sleep(if covered {
                LOOK_EVERY_COVERED
            } else {
                LOOK_EVERY
            })
            .await;
        }
    }
    let _ = known;
    None
}

/// Whether ordinary, solid windows of other programs hide every point of `own`'s largest window.
/// `windows` is front to back. A window that is not on the screen is not covered: macOS already
/// tells its page. Nor is one with another of `own`'s windows over it, such as a file dialog; the
/// menu bar item, which macOS 14 and 15 list as a window of its program, stands over none. The guide
/// beside System Settings may stand over it, and shows nothing of the page.
#[cfg(target_os = "macos")]
fn is_covered(windows: &[ScreenWindow], own: i64) -> bool {
    let area = |window: &ScreenWindow| window.bounds.width * window.bounds.height;
    let Some((at, main)) = windows
        .iter()
        .enumerate()
        .filter(|(_, window)| window.owner == own && window.is_ordinary)
        .max_by(|(_, one), (_, other)| area(one).total_cmp(&area(other)))
    else {
        return false;
    };
    let before = || windows.iter().take(at);
    if area(main) <= 0.0
        || before().any(|window| {
            window.owner == own && !window.floats && window.bounds.overlaps(&main.bounds)
        })
    {
        return false;
    }
    let covers: Vec<Bounds> = before()
        .filter(|window| window.is_ordinary && window.is_solid)
        .map(|window| window.bounds)
        .collect();
    let main = main.bounds;
    // Between two neighbouring edges nothing changes, so one point answers for each such cell.
    let middles = |from: f64, to: f64, edges: Vec<f64>| -> Vec<f64> {
        let mut edges = edges;
        edges.retain(|edge| *edge > from && *edge < to);
        edges.extend([from, to]);
        edges.sort_by(f64::total_cmp);
        let next = edges.iter().skip(1);
        edges
            .iter()
            .zip(next)
            .map(|(one, other)| f64::midpoint(*one, *other))
            .collect()
    };
    let across = covers.iter().flat_map(|b| [b.left, b.right()]).collect();
    let down = covers.iter().flat_map(|b| [b.top, b.bottom()]).collect();
    let down = middles(main.top, main.bottom(), down);
    middles(main.left, main.right(), across).iter().all(|&x| {
        down.iter()
            .all(|&y| covers.iter().any(|cover| cover.holds(x, y)))
    })
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::is_covered;
    use crate::app_shell::system_calls::macos::window_list::{Bounds, ScreenWindow};

    const OWN: i64 = 7;

    fn window(owner: i64, left: f64, top: f64, width: f64, height: f64) -> ScreenWindow {
        ScreenWindow {
            owner,
            is_ordinary: true,
            floats: false,
            is_solid: true,
            bounds: Bounds {
                left,
                top,
                width,
                height,
            },
        }
    }

    fn own() -> ScreenWindow {
        window(OWN, 0.0, 33.0, 1728.0, 1084.0)
    }

    #[test]
    fn one_window_of_the_same_size_covers_and_one_point_less_does_not() {
        assert!(is_covered(
            &[window(1, 0.0, 33.0, 1728.0, 1084.0), own()],
            OWN
        ));
        for smaller in [
            window(1, 1.0, 33.0, 1727.0, 1084.0),
            window(1, 0.0, 34.0, 1728.0, 1083.0),
            window(1, 0.0, 33.0, 1727.0, 1084.0),
            window(1, 0.0, 33.0, 1728.0, 1083.0),
        ] {
            assert!(!is_covered(&[smaller, own()], OWN), "{smaller:?}");
        }
    }

    #[test]
    fn several_windows_cover_together_only_without_a_gap() {
        let left = window(1, 0.0, 0.0, 900.0, 1200.0);
        assert!(is_covered(
            &[left, window(2, 800.0, 0.0, 1000.0, 1200.0), own()],
            OWN
        ));
        assert!(!is_covered(
            &[left, window(2, 901.0, 0.0, 900.0, 1200.0), own()],
            OWN
        ));
        // A hole in the middle, every edge of the window hidden.
        let ring = [
            window(1, 0.0, 0.0, 1728.0, 500.0),
            window(1, 0.0, 600.0, 1728.0, 600.0),
            window(1, 0.0, 0.0, 800.0, 1200.0),
            window(1, 900.0, 0.0, 900.0, 1200.0),
            own(),
        ];
        assert!(!is_covered(&ring, OWN));
    }

    #[test]
    fn a_window_behind_a_see_through_one_and_a_panel_cover_nothing() {
        let same = window(1, 0.0, 33.0, 1728.0, 1084.0);
        assert!(!is_covered(&[own(), same], OWN));
        let faint = ScreenWindow {
            is_solid: false,
            ..same
        };
        let panel = ScreenWindow {
            is_ordinary: false,
            ..same
        };
        assert!(!is_covered(&[faint, panel, own()], OWN));
    }

    #[test]
    fn a_dialog_of_atlas_a_missing_window_and_an_empty_screen_are_not_covered() {
        let same = window(1, 0.0, 33.0, 1728.0, 1084.0);
        let dialog = window(OWN, 400.0, 300.0, 500.0, 300.0);
        assert!(!is_covered(&[dialog, same, own()], OWN));
        assert!(!is_covered(&[same], OWN));
        assert!(!is_covered(&[], OWN));
    }

    #[test]
    fn the_guide_of_atlas_over_a_covered_page_leaves_it_covered() {
        let guide = ScreenWindow {
            is_ordinary: false,
            floats: true,
            ..window(OWN, 900.0, 100.0, 360.0, 740.0)
        };
        let same = window(1, 0.0, 33.0, 1728.0, 1084.0);
        assert!(is_covered(&[guide, same, own()], OWN));
        assert!(!is_covered(&[guide, own()], OWN));
        // An alert of Atlas stands on a layer of its own, and keeps the page in use.
        let alert = ScreenWindow {
            floats: false,
            ..guide
        };
        assert!(!is_covered(&[alert, same, own()], OWN));
    }

    #[test]
    fn the_menu_bar_item_of_atlas_leaves_it_covered() {
        let item = ScreenWindow {
            is_ordinary: false,
            ..window(OWN, 1400.0, 0.0, 30.0, 33.0)
        };
        let same = window(1, 0.0, 33.0, 1728.0, 1084.0);
        assert!(is_covered(&[item, same, own()], OWN));
    }
}
