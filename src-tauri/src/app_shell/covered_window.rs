//! Whether other windows hide all of Atlas's own. macOS answers that for a page only when it is
//! sure, and calls a window visible behind one of exactly its size, so a page went on reading and
//! drawing where nobody could see it. This looks at where the windows stand and tells the page.
//!
//! It reads each window's owner, layer, opacity and bounds, keeps nothing and sends nothing on but
//! one yes or no (`.claude/rules/surface-exceptions.md`).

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
/// tells its page. Nor is one with another of `own`'s windows before it, such as a file dialog.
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
    if area(main) <= 0.0 || before().any(|window| window.owner == own) {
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

#[cfg(target_os = "macos")]
mod watch {
    use std::sync::{Condvar, Mutex, MutexGuard, PoisonError};
    use std::time::{Duration, Instant};

    use tauri::{AppHandle, Emitter, Runtime};

    /// What the page hears: `true` once every point stayed hidden for a while, `false` once any shows.
    const COVERED_EVENT: &str = "window-covered";
    const LOOK_EVERY: Duration = Duration::from_secs(1);
    /// A page that comes back reads everything again, which costs more than going on for a few
    /// seconds: a person who steps between two windows never makes it rest.
    const RESTS_AFTER: Duration = Duration::from_secs(10);
    /// While the page rests, so a page that shows again moves again before a person has looked at it.
    const LOOK_EVERY_RESTING: Duration = Duration::from_millis(250);

    struct Sight {
        is_focused: bool,
        covered_since: Option<Instant>,
        /// What the page was last told.
        told: bool,
    }

    static SIGHT: Mutex<Sight> = Mutex::new(Sight {
        is_focused: false,
        covered_since: None,
        told: false,
    });
    static FOCUS_LEFT: Condvar = Condvar::new();

    fn sight() -> MutexGuard<'static, Sight> {
        SIGHT.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Told with the lock held, so two answers never reach the page in the wrong order.
    fn tell<R: Runtime>(app: &AppHandle<R>, sight: &mut Sight, covered: bool) {
        if sight.told != covered && app.emit(COVERED_EVENT, covered).is_ok() {
            sight.told = covered;
        }
    }

    /// Starts looking. The window being worked in is never covered, so then nothing looks.
    pub(crate) fn watch<R: Runtime>(app: AppHandle<R>) {
        let looking = std::thread::Builder::new().name("covered-window".into());
        let started = looking.spawn(move || {
            loop {
                let resting = FOCUS_LEFT
                    .wait_while(sight(), |sight| sight.is_focused)
                    .unwrap_or_else(PoisonError::into_inner);
                drop(resting);
                let covered = super::is_covered(
                    &crate::system_calls::macos::window_list::on_screen(),
                    i64::from(std::process::id()),
                );
                let every = {
                    let mut sight = sight();
                    if covered && !sight.is_focused {
                        let since = *sight.covered_since.get_or_insert_with(Instant::now);
                        if since.elapsed() >= RESTS_AFTER {
                            tell(&app, &mut sight, true);
                        }
                    } else {
                        sight.covered_since = None;
                        tell(&app, &mut sight, false);
                    }
                    if sight.told {
                        LOOK_EVERY_RESTING
                    } else {
                        LOOK_EVERY
                    }
                };
                std::thread::sleep(every);
            }
        });
        if let Err(error) = started {
            log::warn!("[covered-window] nothing looks, so a covered page works on: {error}");
        }
    }

    pub(crate) fn window_focus_moved<R: Runtime>(app: &AppHandle<R>, is_focused: bool) {
        let mut sight = sight();
        sight.is_focused = is_focused;
        if is_focused {
            sight.covered_since = None;
            tell(app, &mut sight, false);
        } else {
            FOCUS_LEFT.notify_one();
        }
    }

    /// A page that starts takes itself for visible, so the next look tells it again.
    pub(crate) fn page_starts() {
        sight().told = false;
    }
}

#[cfg(test)]
mod tests {
    use super::{Bounds, ScreenWindow, is_covered};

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
}
