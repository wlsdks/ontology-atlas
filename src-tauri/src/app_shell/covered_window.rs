//! Whether other windows hide all of Atlas's own. macOS answers that for a page only when it is
//! sure, and calls a window visible behind one of exactly its size, so a page went on reading and
//! drawing where nobody could see it. This looks at where the windows stand and tells the page.
//!
//! It looks at each window's owner, layer, opacity and bounds, keeps none of it and tells the page
//! one yes or no (`.claude/rules/surface-exceptions.md`).

use std::time::{Duration, Instant};

#[cfg(target_os = "macos")]
pub(crate) use watch::{page_starts, watch, window_focus_moved};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Bounds {
    pub(crate) left: f64,
    pub(crate) top: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

impl Bounds {
    fn right(&self) -> f64 {
        self.left + self.width
    }
    fn bottom(&self) -> f64 {
        self.top + self.height
    }
    fn overlaps(&self, other: &Self) -> bool {
        self.left < other.right()
            && other.left < self.right()
            && self.top < other.bottom()
            && other.top < self.bottom()
    }
    fn holds(&self, x: f64, y: f64) -> bool {
        x >= self.left && x < self.right() && y >= self.top && y < self.bottom()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct ScreenWindow {
    pub(crate) owner: i64,
    /// On the layer of ordinary windows. A panel above them is often see-through, so none counts.
    pub(crate) is_ordinary: bool,
    pub(crate) is_solid: bool,
    pub(crate) bounds: Bounds,
}

/// Whether ordinary, solid windows of other programs hide every point of `own`'s largest window.
/// `windows` is front to back. A window that is not on the screen is not covered: macOS already
/// tells its page. Nor is one with another of `own`'s windows over it, such as a file dialog; the
/// menu bar item, which macOS 14 and 15 list as a window of its program, stands over none.
pub(crate) fn is_covered(windows: &[ScreenWindow], own: i64) -> bool {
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
        || before().any(|window| window.owner == own && window.bounds.overlaps(&main.bounds))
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

/// A page that comes back reads everything again, which costs more than going on for a few seconds:
/// a person who steps between two windows never makes it rest.
const RESTS_AFTER: Duration = Duration::from_secs(10);

/// What is known of the main window, and what its page was last told.
struct Sight {
    is_focused: bool,
    covered_since: Option<Instant>,
    is_resting: bool,
}

impl Sight {
    const fn new() -> Self {
        Self {
            is_focused: false,
            covered_since: None,
            is_resting: false,
        }
    }

    /// Takes one look, and answers what the page is to be told, if that is new. A look taken before
    /// the person came back says nothing: the window in front is never covered.
    fn look(&mut self, covered: bool, at: Instant) -> Option<bool> {
        let rests = if covered && !self.is_focused {
            let since = *self.covered_since.get_or_insert(at);
            at.saturating_duration_since(since) >= RESTS_AFTER
        } else {
            self.covered_since = None;
            false
        };
        let is_new = rests != self.is_resting;
        self.is_resting = rests;
        is_new.then_some(rests)
    }

    fn focus(&mut self, is_focused: bool, at: Instant) -> Option<bool> {
        self.is_focused = is_focused;
        if is_focused {
            self.look(false, at)
        } else {
            None
        }
    }

    /// A page that starts takes itself for visible. The ten seconds begin again, so it listens by
    /// the time it is told.
    fn page_starts(&mut self) {
        self.covered_since = None;
        self.is_resting = false;
    }
}

#[cfg(target_os = "macos")]
mod watch {
    use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
    use std::time::{Duration, Instant};

    use tauri::{AppHandle, Emitter, Runtime};

    use super::Sight;

    /// What the page hears: `true` once every point stayed hidden for a while, `false` once any shows.
    const COVERED_EVENT: &str = "window-covered";
    const LOOK_EVERY: Duration = Duration::from_secs(1);
    /// While the page rests, so a page that shows again moves again before a person has looked at it.
    const LOOK_EVERY_RESTING: Duration = Duration::from_millis(250);

    static SIGHT: Mutex<Sight> = Mutex::new(Sight::new());
    static FOCUS_LEFT: Condvar = Condvar::new();

    fn sight() -> MutexGuard<'static, Sight> {
        SIGHT.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// On the main thread alone, which hands the page an event at once. One sent from another thread
    /// waits its turn, and could reach the page after a later one and leave it resting in plain sight.
    fn tell<R: Runtime>(app: &AppHandle<R>, news: Option<bool>) {
        let Some(rests) = news else { return };
        if let Err(error) = app.emit(COVERED_EVENT, rests) {
            log::warn!("[covered-window] the page was not told: {error}");
        }
    }

    /// Starts looking. The window being worked in is never covered, so then nothing looks.
    pub(crate) fn watch<R: Runtime>(app: AppHandle<R>) {
        let looking = std::thread::Builder::new().name("covered-window".into());
        let started = looking.spawn(move || {
            loop {
                let left = FOCUS_LEFT
                    .wait_while(sight(), |sight| sight.is_focused)
                    .unwrap_or_else(PoisonError::into_inner);
                let is_resting = left.is_resting;
                drop(left);
                let covered = super::is_covered(
                    &crate::system_calls::macos::window_list::on_screen(),
                    i64::from(std::process::id()),
                );
                let page = app.clone();
                let handed = app.run_on_main_thread(move || {
                    let news = sight().look(covered, Instant::now());
                    tell(&page, news);
                });
                // The event loop is gone, and the app with it.
                if handed.is_err() {
                    return;
                }
                std::thread::sleep(if is_resting {
                    LOOK_EVERY_RESTING
                } else {
                    LOOK_EVERY
                });
            }
        });
        if let Err(error) = started {
            log::warn!("[covered-window] nothing looks, so a covered page works on: {error}");
        }
    }

    /// Called by the event loop, so on the main thread.
    pub(crate) fn window_focus_moved<R: Runtime>(app: &AppHandle<R>, is_focused: bool) {
        let news = sight().focus(is_focused, Instant::now());
        tell(app, news);
        if !is_focused {
            FOCUS_LEFT.notify_one();
        }
    }

    pub(crate) fn page_starts() {
        sight().page_starts();
    }
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use super::{Bounds, RESTS_AFTER, ScreenWindow, Sight, is_covered};

    const OWN: i64 = 7;

    fn window(owner: i64, left: f64, top: f64, width: f64, height: f64) -> ScreenWindow {
        ScreenWindow {
            owner,
            is_ordinary: true,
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
    fn the_menu_bar_item_of_atlas_leaves_it_covered() {
        let item = ScreenWindow {
            is_ordinary: false,
            ..window(OWN, 1400.0, 0.0, 30.0, 33.0)
        };
        let same = window(1, 0.0, 33.0, 1728.0, 1084.0);
        assert!(is_covered(&[item, same, own()], OWN));
    }

    #[test]
    fn a_page_rests_after_ten_covered_seconds_and_wakes_at_the_first_look_that_sees_it() {
        let start = Instant::now();
        let mut sight = Sight::new();
        assert_eq!(sight.look(true, start), None);
        let almost = start + Duration::from_millis(9_999);
        assert_eq!(sight.look(true, almost), None);
        assert_eq!(sight.look(true, start + RESTS_AFTER), Some(true));
        assert_eq!(sight.look(true, start + RESTS_AFTER * 2), None);
        assert_eq!(sight.look(false, start + RESTS_AFTER * 2), Some(false));
        // Shown for one look, so the ten seconds begin again.
        assert_eq!(sight.look(true, start + RESTS_AFTER * 2), None);
        assert_eq!(sight.look(true, start + RESTS_AFTER * 3), Some(true));
    }

    #[test]
    fn a_look_from_before_the_person_came_back_does_not_stop_their_page() {
        let start = Instant::now();
        let late = start + RESTS_AFTER;
        let mut sight = Sight::new();
        sight.look(true, start);
        assert_eq!(sight.focus(true, late), None);
        assert_eq!(sight.look(true, late), None);
        assert_eq!(sight.focus(false, late), None);
        assert_eq!(sight.look(true, late), None);
        assert_eq!(sight.look(true, late + RESTS_AFTER), Some(true));
        assert_eq!(sight.focus(true, late + RESTS_AFTER), Some(false));
    }

    #[test]
    fn a_page_loaded_again_while_covered_is_told_once_it_can_listen() {
        let start = Instant::now();
        let mut sight = Sight::new();
        sight.look(true, start);
        assert_eq!(sight.look(true, start + RESTS_AFTER), Some(true));
        sight.page_starts();
        assert_eq!(sight.look(true, start + RESTS_AFTER), None);
        assert_eq!(sight.look(true, start + RESTS_AFTER * 2), Some(true));
    }
}
