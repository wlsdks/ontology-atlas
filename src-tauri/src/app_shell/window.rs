use super::webview_verify::{apply_verify_window_size, stays_out_of_sight, write_verify_line};
use crate::MAIN_WINDOW_LABEL;
use std::fs;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// The notched 14"/16" figure: placing a window low costs nothing, under a notch
/// costs the title bar. Also the menu bar assumed when no work area is reported.
const MACOS_MENU_BAR_RESERVE_PT: f64 = 37.0;
/// The acceptance floor for non-notched and external displays. Judging against 37
/// would recentre a window at y = 24 on every launch.
const MACOS_MENU_BAR_MIN_PT: f64 = 24.0;
/// The height of a title bar a person can grab, and the chrome assumed outside the
/// inner size when the window cannot be measured. The shipped `Overlay` title bar
/// draws inside the content, so the measured chrome is normally 0.
const MACOS_TITLE_BAR_PT: f64 = 28.0;
/// Must equal `minWidth`/`minHeight` in `tauri.conf.json`; `check-desktop-readiness.mjs` asserts it.
const MAIN_WINDOW_MIN_LOGICAL: (f64, f64) = (1040.0, 720.0);
/// A window whose title bar is off screen cannot be moved back.
const MIN_ONSCREEN_TITLE_BAR_PT: f64 = 120.0;
/// The plugin's `DEFAULT_FILENAME`, shared with the harness's `--reset-window-state`.
const WINDOW_STATE_FILENAME: &str = ".window-state.json";
/// The `source` values `lib.rs` passes: neither a saved state nor the harness sized the
/// window, a saved state did, or the harness did.
pub(crate) const GEOMETRY_SOURCE_DEFAULT: &str = "default";
pub(crate) const GEOMETRY_SOURCE_RESTORED: &str = "restored";
pub(crate) const GEOMETRY_SOURCE_HARNESS: &str = "harness";
/// The fixed size every window opened at before a first launch filled the screen. A
/// saved state of exactly this size is a window nobody resized: the chance someone
/// dragged an edge to exactly 1512x900 is negligible, so it is filled like a first
/// launch. Any other size is a person's choice and is restored. The create size in
/// `tauri.conf.json` must differ, or leaving zoom would land on a size that refills;
/// `check-desktop-readiness.mjs` asserts it.
const UNCHOSEN_OLD_DEFAULT_LOGICAL: (f64, f64) = (1512.0, 900.0);
/// Only macOS fills: on Windows the outer rect includes invisible resize borders, so a
/// frame equal to the work area overflows it by about 16px. Windows keeps the clamp.
const FILLS_VISIBLE_FRAME: bool = cfg!(target_os = "macos");
/// The plugin stores whole physical pixels, so on a fractional scale the size divided
/// back by it misses the logical figure by a fraction of a point. Below 1pt, so a
/// size one point off is still a choice.
const UNCHOSEN_OLD_DEFAULT_TOLERANCE_PT: f64 = 0.5;

/// `x`/`y` are the outer frame origin (`set_position`); `width`/`height` the inner
/// content size (`set_size`, `tauri.conf.json`).
#[derive(Debug, Clone, Copy, PartialEq)]
struct WindowGeometry {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// Logical points, top-left origin, in the global space monitors are placed in.
#[derive(Debug, Clone, Copy, PartialEq)]
struct MonitorRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl MonitorRect {
    fn right(&self) -> f64 {
        self.x + self.width
    }

    fn bottom(&self) -> f64 {
        self.y + self.height
    }
}

/// A monitor's whole frame and its visible frame: the frame minus the menu bar and
/// the Dock (`NSScreen.visibleFrame`, Tauri's `Monitor::work_area`).
#[derive(Debug, Clone, Copy, PartialEq)]
struct Display {
    frame: MonitorRect,
    visible: MonitorRect,
}

impl Display {
    /// A work area that is empty or reaches outside the frame is not trusted; the
    /// frame below a notched menu bar stands in, with no Dock assumed.
    fn new(frame: MonitorRect, work_area: Option<MonitorRect>) -> Self {
        const TOLERANCE_PT: f64 = 1.0;
        let trusted = work_area.filter(|area| {
            area.width > 0.0
                && area.height > 0.0
                && area.x >= frame.x - TOLERANCE_PT
                && area.y >= frame.y - TOLERANCE_PT
                && area.right() <= frame.right() + TOLERANCE_PT
                && area.bottom() <= frame.bottom() + TOLERANCE_PT
        });
        let visible = trusted.unwrap_or_else(|| MonitorRect {
            x: frame.x,
            y: frame.y + MACOS_MENU_BAR_RESERVE_PT,
            width: frame.width,
            height: (frame.height - MACOS_MENU_BAR_RESERVE_PT).max(0.0),
        });
        Self { frame, visible }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct SanitizedGeometry {
    geometry: WindowGeometry,
    resized: bool,
    repositioned: bool,
}

/// The first-launch window: its outer frame is the visible frame, as an Option-click
/// on the green button zooms it, without native fullscreen and its separate Space.
/// `title_bar` is the chrome outside the inner size. A display smaller than the
/// minimum gets the minimum, anchored at the visible frame's top-left corner so the
/// title bar stays under the menu bar and reachable.
fn fill_visible_frame(display: Display, title_bar: f64, min: (f64, f64)) -> WindowGeometry {
    let visible = display.visible;
    WindowGeometry {
        x: visible.x,
        y: visible.y,
        width: visible.width.max(min.0),
        height: (visible.height - title_bar).max(min.1),
    }
}

/// Whether a saved state is the old fixed default nobody resized, so it is filled as a
/// first launch would be. A maximized state is a choice: macOS restores its zoom.
fn is_unchosen_old_default(width: f64, height: f64, maximized: bool) -> bool {
    !maximized
        && (width - UNCHOSEN_OLD_DEFAULT_LOGICAL.0).abs() <= UNCHOSEN_OLD_DEFAULT_TOLERANCE_PT
        && (height - UNCHOSEN_OLD_DEFAULT_LOGICAL.1).abs() <= UNCHOSEN_OLD_DEFAULT_TOLERANCE_PT
}

/// A saved state as the fit reads it: size in logical points, already divided by the
/// scale of the monitor it was saved on.
#[derive(Debug, Clone, Copy, PartialEq)]
struct SavedSize {
    width: f64,
    height: f64,
    maximized: bool,
}

/// The launch path: fill the visible frame, or restore or correct what is there. The
/// harness sizes its own window and is never filled.
fn should_fill(saved: Option<SavedSize>, source: &str) -> bool {
    if source == GEOMETRY_SOURCE_HARNESS {
        return false;
    }
    match saved {
        None => source == GEOMETRY_SOURCE_DEFAULT,
        Some(state) => is_unchosen_old_default(state.width, state.height, state.maximized),
    }
}

/// A monitor as Tauri reports it: `rect` in physical pixels, each monitor's own logical
/// rect multiplied by its own scale, so on mixed-scale setups the rects can overlap.
#[derive(Debug, Clone, Copy, PartialEq)]
struct PhysicalMonitor {
    rect: MonitorRect,
    scale: f64,
}

/// The monitor a saved state belongs to. The plugin saves the outer origin and inner
/// size in physical pixels at the scale of the monitor the window was on, so the
/// origin falls inside that monitor's physical rect, as the plugin's own restore checks.
/// Where mixed scales make rects overlap, the monitor on which the saved size is a
/// size the window can have (at least the minimum, at most the frame) is preferred;
/// remaining ties keep the system's order, main display first.
fn locate_saved_monitor(
    saved: WindowGeometry,
    monitors: &[PhysicalMonitor],
    min: (f64, f64),
) -> Option<usize> {
    let mut best: Option<(usize, u8)> = None;
    for (index, monitor) in monitors.iter().enumerate() {
        let rect = monitor.rect;
        let contains =
            (rect.x..rect.right()).contains(&saved.x) && (rect.y..rect.bottom()).contains(&saved.y);
        if !contains || monitor.scale <= 0.0 {
            continue;
        }
        let width = saved.width / monitor.scale;
        let height = saved.height / monitor.scale;
        let frame_width = rect.width / monitor.scale;
        let frame_height = rect.height / monitor.scale;
        let score = u8::from(width >= min.0 && height >= min.1)
            + u8::from(width <= frame_width && height <= frame_height);
        if best.is_none_or(|(_, best_score)| score > best_score) {
            best = Some((index, score));
        }
    }
    best.map(|(index, _)| index)
}

/// The chrome outside the inner size, from the outer height. A reading that is missing
/// or implausible (negative, or taller than two title bars) falls back to a title bar.
fn measured_title_bar(outer_height: Option<f64>, inner_height: f64) -> f64 {
    outer_height
        .map(|outer| outer - inner_height)
        .filter(|chrome| (0.0..=MACOS_TITLE_BAR_PT * 2.0).contains(chrome))
        .unwrap_or(MACOS_TITLE_BAR_PT)
}

/// Runs on every restored launch: the plugin restores size in physical pixels and
/// passes any intersecting corner, so a window saved on a Retina panel could exceed a
/// 1x monitor. Acceptance is permissive (a window may sit behind the Dock, and what
/// `fill_visible_frame` produces always passes, so a filled window stays filled);
/// a window that must shrink is fitted to the visible frame and centred in it.
fn sanitize_window_geometry(
    saved: WindowGeometry,
    display: Display,
    title_bar: f64,
    min: (f64, f64),
) -> SanitizedGeometry {
    let frame = display.frame;
    let visible = display.visible;
    let fill = fill_visible_frame(display, title_bar, min);

    let max_width = frame.width.max(fill.width);
    let max_height = (frame.height - MACOS_MENU_BAR_MIN_PT - title_bar).max(fill.height);
    let fits =
        (min.0..=max_width).contains(&saved.width) && (min.1..=max_height).contains(&saved.height);
    let (width, height) = if fits {
        (saved.width, saved.height)
    } else {
        (
            saved.width.clamp(min.0, fill.width),
            saved.height.clamp(min.1, fill.height),
        )
    };
    let resized = width != saved.width || height != saved.height;

    // Only the title bar can be grabbed, so reachability is judged on it, not on corners.
    let onscreen_width = (saved.x + width).min(frame.right()) - saved.x.max(frame.x);
    let top_floor = (frame.y + MACOS_MENU_BAR_MIN_PT).min(visible.y);
    let reachable = onscreen_width >= MIN_ONSCREEN_TITLE_BAR_PT
        && saved.y >= top_floor
        && saved.y <= frame.bottom() - MACOS_TITLE_BAR_PT;

    // A resize implies a reposition, or the old origin drifts off an edge.
    let repositioned = resized || !reachable;
    let (x, y) = if repositioned {
        (
            visible.x + ((visible.width - width) / 2.0).max(0.0),
            visible.y + ((visible.height - height - title_bar) / 2.0).max(0.0),
        )
    } else {
        (saved.x, saved.y)
    };

    SanitizedGeometry {
        geometry: WindowGeometry {
            x,
            y,
            width,
            height,
        },
        resized,
        repositioned,
    }
}

pub(crate) fn show_main_window(app: &AppHandle) {
    // A window that is made in an event handler, as of the icon's menu, never comes on Windows.
    #[cfg(windows)]
    if app.get_webview_window(MAIN_WINDOW_LABEL).is_none() {
        let main = app.clone();
        super::closed_window::makes_windows(app, move || brings_main_window_forward(&main));
        return;
    }
    brings_main_window_forward(app);
}

fn brings_main_window_forward(app: &AppHandle) {
    if stays_out_of_sight() {
        if super::closed_window::brings_back(app) {
            crate::prepare_main_window(app);
        }
        #[cfg(target_os = "macos")]
        show_main_window_unseen(app);
        return;
    }
    #[cfg(target_os = "macos")]
    let _ = app.show();

    if super::closed_window::brings_back(app) {
        crate::prepare_main_window(app);
    }
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Shows the window to WebKit and to nobody else; see `unseen_window`.
#[cfg(target_os = "macos")]
fn show_main_window_unseen(app: &AppHandle) {
    let main = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = main.get_webview_window(MAIN_WINDOW_LABEL)
            && let Ok(ns_window) = window.ns_window()
        {
            crate::app_shell::system_calls::macos::unseen_window::order_front_unseen(ns_window);
            let _ = window.with_webview(|platform_webview| {
                crate::app_shell::system_calls::macos::webview::keep_page_awake(&platform_webview);
                crate::app_shell::system_calls::macos::webview::ignore_window_occlusion(
                    &platform_webview,
                );
            });
        }
    });
}

/// The plugin writes physical pixels, so a 2x-panel size would exceed a 1x display.
#[derive(serde::Deserialize)]
pub(crate) struct SavedWindowState {
    width: f64,
    height: f64,
    x: f64,
    y: f64,
    #[serde(default)]
    maximized: bool,
}

pub(crate) fn read_saved_window_state(app: &AppHandle) -> Option<SavedWindowState> {
    let path = app
        .path()
        .app_config_dir()
        .ok()?
        .join(WINDOW_STATE_FILENAME);
    let raw = fs::read_to_string(path).ok()?;
    let parsed: serde_json::Value = serde_json::from_str(&raw).ok()?;
    serde_json::from_value(parsed.get(MAIN_WINDOW_LABEL)?.clone()).ok()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// Records whether the geometry came from a restored file, the config default or the
/// harness. Written to `log::info!` for installed builds and to the harness line.
///
/// With no saved state (a first launch, or after the harness's `--reset-window-state`)
/// the window fills the visible frame. A saved state wins on later launches, except one
/// still at the old fixed default (`UNCHOSEN_OLD_DEFAULT_LOGICAL`), which nobody chose
/// and which is filled the same way.
pub(crate) fn fit_main_window_to_display(
    window: &tauri::WebviewWindow,
    saved: Option<SavedWindowState>,
    source: &str,
) {
    // Measured on the display it was saved on. Not `monitor_from_point`: on macOS it
    // compares the saved physical pixels against display bounds in points.
    let monitors = window.available_monitors().unwrap_or_default();
    let placed = saved.as_ref().and_then(|state| {
        let physical: Vec<PhysicalMonitor> = monitors
            .iter()
            .map(|monitor| PhysicalMonitor {
                rect: MonitorRect {
                    x: f64::from(monitor.position().x),
                    y: f64::from(monitor.position().y),
                    width: f64::from(monitor.size().width),
                    height: f64::from(monitor.size().height),
                },
                scale: monitor.scale_factor(),
            })
            .collect();
        let saved_physical = WindowGeometry {
            x: state.x,
            y: state.y,
            width: state.width,
            height: state.height,
        };
        locate_saved_monitor(saved_physical, &physical, MAIN_WINDOW_MIN_LOGICAL)
            .and_then(|index| monitors.get(index).cloned())
    });
    let monitor = match placed {
        Some(monitor) => Some(monitor),
        None => match window.current_monitor() {
            Ok(Some(monitor)) => Some(monitor),
            _ => window.primary_monitor().ok().flatten(),
        },
    };
    let Some(monitor) = monitor else {
        log::warn!("no monitor reported; leaving window geometry untouched");
        return;
    };
    let scale = monitor.scale_factor();
    let monitor_size = monitor.size().to_logical::<f64>(scale);
    let monitor_position = monitor.position().to_logical::<f64>(scale);
    let work_area = monitor.work_area();
    let work_area_size = work_area.size.to_logical::<f64>(scale);
    let work_area_position = work_area.position.to_logical::<f64>(scale);
    let display = Display::new(
        MonitorRect {
            x: monitor_position.x,
            y: monitor_position.y,
            width: monitor_size.width,
            height: monitor_size.height,
        },
        Some(MonitorRect {
            x: work_area_position.x,
            y: work_area_position.y,
            width: work_area_size.width,
            height: work_area_size.height,
        }),
    );

    // macOS owns zoom; reproducing it from stored numbers would fight the window manager.
    if saved.as_ref().is_some_and(|state| state.maximized) {
        let _ = window.maximize();
        let line = format!("[ontology-atlas-window-verify] fit source={source} maximized=true");
        log::info!("{line}");
        write_verify_line(&line);
        return;
    }

    let current = if let (Ok(inner), Ok(position)) = (window.inner_size(), window.outer_position())
    {
        WindowGeometry {
            x: position.to_logical::<f64>(scale).x,
            y: position.to_logical::<f64>(scale).y,
            width: inner.to_logical::<f64>(scale).width,
            height: inner.to_logical::<f64>(scale).height,
        }
    } else {
        log::warn!("window geometry unreadable; leaving it untouched");
        return;
    };
    // Measured rather than assumed: the `Overlay` title bar draws inside the content,
    // so a fixed 28pt would leave a band of that height under a filled window.
    let title_bar = measured_title_bar(
        window
            .outer_size()
            .ok()
            .map(|outer| outer.to_logical::<f64>(scale).height),
        current.height,
    );

    // Sanitized before applying: `set_size` goes through the event loop, so a read right
    // after restore still shows the old geometry and the clamp would be a no-op.
    let requested = match saved.as_ref() {
        Some(state) => WindowGeometry {
            x: state.x / scale,
            y: state.y / scale,
            width: state.width / scale,
            height: state.height / scale,
        },
        None => current,
    };

    let saved_size = saved.as_ref().map(|state| SavedSize {
        width: requested.width,
        height: requested.height,
        maximized: state.maximized,
    });
    let filled = FILLS_VISIBLE_FRAME && should_fill(saved_size, source);
    if filled {
        let fill = fill_visible_frame(display, title_bar, MAIN_WINDOW_MIN_LOGICAL);
        let _ = window.set_size(tauri::LogicalSize::new(fill.width, fill.height));
        let _ = window.set_position(tauri::LogicalPosition::new(fill.x, fill.y));
        let line = format!(
            "[ontology-atlas-window-verify] fit source={source} requested={:.0}x{:.0} applied={:.0}x{:.0} recentered=true filled=true visible={:.0}x{:.0}+{:.0}+{:.0} title_bar={:.0}",
            requested.width,
            requested.height,
            fill.width,
            fill.height,
            display.visible.width,
            display.visible.height,
            display.visible.x,
            display.visible.y,
            title_bar
        );
        log::info!("{line}");
        write_verify_line(&line);
        return;
    }

    let sanitized =
        sanitize_window_geometry(requested, display, title_bar, MAIN_WINDOW_MIN_LOGICAL);

    // Restoring applies size and position unconditionally; a plain launch writes only corrections.
    let restoring = saved.is_some();
    if restoring || sanitized.resized {
        let _ = window.set_size(tauri::LogicalSize::new(
            sanitized.geometry.width,
            sanitized.geometry.height,
        ));
    }
    if restoring || sanitized.repositioned {
        let _ = window.set_position(tauri::LogicalPosition::new(
            sanitized.geometry.x,
            sanitized.geometry.y,
        ));
    }

    let line = format!(
        "[ontology-atlas-window-verify] fit source={source} requested={:.0}x{:.0} applied={:.0}x{:.0} recentered={}",
        requested.width,
        requested.height,
        sanitized.geometry.width,
        sanitized.geometry.height,
        sanitized.repositioned
    );
    log::info!("{line}");
    write_verify_line(&line);
}

pub(crate) fn schedule_show_main_window(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(500)).await;
        // Closed again meanwhile: a person who closes it at once does not want it back.
        if super::closed_window::is_closed(&app) {
            return;
        }
        show_main_window(&app);
        apply_verify_window_size(&app);
        let main = app.clone();
        let _ = app.run_on_main_thread(move || {
            crate::app_shell::title_bar::place_main_window_buttons(&main);
        });
    });
}

/// WKWebView caps rAF at 60fps via `PreferPageRenderingUpdatesNear60FPSEnabled`;
/// the private `_features` API lifts it for ProMotion. Selectors are checked first,
/// so a removed API leaves 60fps rather than crashing.
#[cfg(target_os = "macos")]
pub(crate) fn disable_webview_frame_rate_cap(window: &tauri::WebviewWindow) {
    let _ = window.with_webview(|platform_webview| {
        crate::app_shell::system_calls::macos::webview::lift_frame_rate_cap(&platform_webview);
    });
}

#[cfg(test)]
mod window_geometry_tests {
    use super::{
        Display, GEOMETRY_SOURCE_DEFAULT, GEOMETRY_SOURCE_HARNESS, GEOMETRY_SOURCE_RESTORED,
        MACOS_MENU_BAR_MIN_PT, MACOS_MENU_BAR_RESERVE_PT, MACOS_TITLE_BAR_PT,
        MAIN_WINDOW_MIN_LOGICAL, MonitorRect, PhysicalMonitor, SavedSize, WindowGeometry,
        fill_visible_frame, is_unchosen_old_default, locate_saved_monitor, measured_title_bar,
        sanitize_window_geometry, should_fill,
    };

    /// The shipped `Overlay` title bar draws inside the content: no chrome outside it.
    const OVERLAY_TITLE_BAR: f64 = 0.0;
    const DOCK_PT: f64 = 64.0;

    const REFERENCE_14_INCH: MonitorRect = rect(0.0, 0.0, 1512.0, 982.0);

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> MonitorRect {
        MonitorRect {
            x,
            y,
            width,
            height,
        }
    }

    fn at(x: f64, y: f64, width: f64, height: f64) -> WindowGeometry {
        WindowGeometry {
            x,
            y,
            width,
            height,
        }
    }

    /// No work area reported: the frame below a notched menu bar stands in.
    fn bare(frame: MonitorRect) -> Display {
        Display::new(frame, None)
    }

    fn sanitize(saved: WindowGeometry, frame: MonitorRect) -> super::SanitizedGeometry {
        sanitize_window_geometry(
            saved,
            bare(frame),
            MACOS_TITLE_BAR_PT,
            MAIN_WINDOW_MIN_LOGICAL,
        )
    }

    /// The four displays the brief names, each with the menu bar its panel has and a
    /// Dock where people keep one.
    fn named_displays() -> Vec<(&'static str, Display)> {
        vec![
            (
                "14-inch, notch, Dock at the bottom",
                Display::new(
                    REFERENCE_14_INCH,
                    Some(rect(0.0, 37.0, 1512.0, 982.0 - 37.0 - DOCK_PT)),
                ),
            ),
            (
                "16-inch, notch, Dock at the bottom",
                Display::new(
                    rect(0.0, 0.0, 1728.0, 1117.0),
                    Some(rect(0.0, 37.0, 1728.0, 1117.0 - 37.0 - DOCK_PT)),
                ),
            ),
            (
                "2560x1440 external, Dock on the left",
                Display::new(
                    rect(0.0, 0.0, 2560.0, 1440.0),
                    Some(rect(DOCK_PT, 24.0, 2560.0 - DOCK_PT, 1440.0 - 24.0)),
                ),
            ),
            (
                "1440x900, Dock hidden",
                Display::new(
                    rect(0.0, 0.0, 1440.0, 900.0),
                    Some(rect(0.0, 24.0, 1440.0, 900.0 - 24.0)),
                ),
            ),
        ]
    }

    #[test]
    fn a_first_launch_frame_is_exactly_the_visible_frame_on_every_named_display() {
        for (name, display) in named_displays() {
            for title_bar in [OVERLAY_TITLE_BAR, MACOS_TITLE_BAR_PT] {
                let fill = fill_visible_frame(display, title_bar, MAIN_WINDOW_MIN_LOGICAL);
                let outer = rect(fill.x, fill.y, fill.width, fill.height + title_bar);
                assert_eq!(
                    outer, display.visible,
                    "{name}, title bar {title_bar}: no band may remain"
                );
            }
        }
    }

    #[test]
    fn the_14_inch_reference_fills_from_under_the_notch_to_the_top_of_the_dock() {
        let display = named_displays()[0].1;
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        // Shorter than the old 900 here: the old default sat behind the Dock.
        assert_eq!(fill, at(0.0, 37.0, 1512.0, 881.0));
    }

    #[test]
    fn a_dock_on_the_side_moves_the_left_edge_rather_than_covering_it() {
        let display = named_displays()[2].1;
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(fill, at(DOCK_PT, 24.0, 2560.0 - DOCK_PT, 1416.0));
    }

    #[test]
    fn a_title_bar_outside_the_content_is_taken_off_the_inner_height() {
        let display = named_displays()[3].1;
        let fill = fill_visible_frame(display, MACOS_TITLE_BAR_PT, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(fill.height, 900.0 - 24.0 - MACOS_TITLE_BAR_PT);
        assert_eq!(fill.width, 1440.0);
    }

    #[test]
    fn without_a_work_area_the_fill_stops_under_a_notched_menu_bar() {
        let fill = fill_visible_frame(
            bare(rect(0.0, 0.0, 1728.0, 1117.0)),
            OVERLAY_TITLE_BAR,
            MAIN_WINDOW_MIN_LOGICAL,
        );
        assert_eq!(
            fill,
            at(
                0.0,
                MACOS_MENU_BAR_RESERVE_PT,
                1728.0,
                1117.0 - MACOS_MENU_BAR_RESERVE_PT
            )
        );
    }

    #[test]
    fn a_work_area_outside_its_monitor_or_empty_is_not_trusted() {
        let frame = rect(0.0, 0.0, 1512.0, 982.0);
        for work_area in [
            rect(0.0, 37.0, 3024.0, 1890.0),
            rect(0.0, 0.0, 0.0, 0.0),
            rect(-1920.0, 0.0, 1920.0, 1080.0),
        ] {
            assert_eq!(
                Display::new(frame, Some(work_area)),
                bare(frame),
                "{work_area:?} must fall back to the frame"
            );
        }
    }

    #[test]
    fn a_display_smaller_than_the_minimum_gets_the_minimum_at_its_top_left() {
        let display = Display::new(
            rect(0.0, 0.0, 1024.0, 640.0),
            Some(rect(0.0, 24.0, 1024.0, 616.0)),
        );
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(
            fill,
            at(
                0.0,
                24.0,
                MAIN_WINDOW_MIN_LOGICAL.0,
                MAIN_WINDOW_MIN_LOGICAL.1
            )
        );
        // The next launch must not fight the floor the window cannot go below.
        let next =
            sanitize_window_geometry(fill, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(next.geometry, fill);
        assert!(!next.resized && !next.repositioned);
    }

    #[test]
    fn a_filled_window_saved_on_exit_is_restored_unchanged() {
        // The plugin's saved state wins on later launches; the clamp must not undo the fill.
        for (name, display) in named_displays() {
            for title_bar in [OVERLAY_TITLE_BAR, MACOS_TITLE_BAR_PT] {
                let fill = fill_visible_frame(display, title_bar, MAIN_WINDOW_MIN_LOGICAL);
                let next =
                    sanitize_window_geometry(fill, display, title_bar, MAIN_WINDOW_MIN_LOGICAL);
                assert_eq!(next.geometry, fill, "{name}, title bar {title_bar}");
                assert!(!next.resized, "{name}, title bar {title_bar}");
                assert!(!next.repositioned, "{name}, title bar {title_bar}");
            }
        }
    }

    #[test]
    fn a_saved_size_of_exactly_the_old_default_counts_as_never_chosen() {
        assert!(is_unchosen_old_default(1512.0, 900.0, false));
    }

    #[test]
    fn the_old_default_read_back_through_a_fractional_scale_still_counts() {
        // At 1.33 the plugin stores 2011 whole pixels, which reads back as 1512.03pt.
        let scale = 1.33;
        let width = (1512.0_f64 * scale).round() / scale;
        let height = (900.0_f64 * scale).round() / scale;
        assert_ne!(width, 1512.0, "the fixture must exercise the rounding");
        assert!(is_unchosen_old_default(width, height, false));
    }

    #[test]
    fn a_size_one_point_off_the_old_default_is_a_choice_and_is_kept() {
        assert!(!is_unchosen_old_default(1511.0, 900.0, false));
        assert!(!is_unchosen_old_default(1512.0, 901.0, false));
        let display = named_displays()[1].1;
        let saved = at(108.0, 145.0, 1511.0, 900.0);
        let next =
            sanitize_window_geometry(saved, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(next.geometry, saved);
        assert!(!next.resized && !next.repositioned);
    }

    #[test]
    fn a_maximized_saved_state_is_restored_by_zoom_not_filled_as_unchosen() {
        // The plugin keeps the pre-zoom size beside `maximized`; the zoom is the choice.
        assert!(!is_unchosen_old_default(1512.0, 900.0, true));
    }

    #[test]
    fn a_window_behind_the_dock_is_accepted_where_it_was_left() {
        // Acceptance is the screen, not the visible frame: macOS lets a window overlap the Dock.
        let display = named_displays()[0].1;
        let saved = at(0.0, 37.0, 1512.0, 930.0);
        let next =
            sanitize_window_geometry(saved, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(next.geometry, saved);
    }

    #[test]
    fn a_window_too_large_for_its_display_is_fitted_into_the_visible_frame() {
        let display = named_displays()[0].1;
        let next = sanitize_window_geometry(
            at(0.0, 37.0, 3024.0, 1800.0),
            display,
            OVERLAY_TITLE_BAR,
            MAIN_WINDOW_MIN_LOGICAL,
        );
        assert!(next.resized && next.repositioned);
        assert_eq!(next.geometry, at(0.0, 37.0, 1512.0, 881.0));
    }

    #[test]
    fn a_second_display_left_of_the_primary_fills_its_own_visible_frame() {
        let display = Display::new(
            rect(-1920.0, 0.0, 1920.0, 1080.0),
            Some(rect(-1920.0, 24.0, 1920.0, 1056.0)),
        );
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(fill, at(-1920.0, 24.0, 1920.0, 1056.0));
    }

    #[test]
    fn a_window_that_already_fits_is_returned_untouched() {
        // The identity case: an over-eager clamp would move a window every launch.
        let saved = at(0.0, MACOS_MENU_BAR_RESERVE_PT, 1512.0, 900.0);
        let result = sanitize(saved, REFERENCE_14_INCH);
        assert_eq!(result.geometry, saved);
        assert!(!result.resized);
        assert!(!result.repositioned);
    }

    #[test]
    fn the_config_size_fits_the_reference_panel() {
        // The size the window is created at, before the fill, and when no monitor is reported.
        let usable = REFERENCE_14_INCH.height - MACOS_MENU_BAR_RESERVE_PT - MACOS_TITLE_BAR_PT;
        assert!(900.0 <= usable, "900 must fit inside {usable}");
        assert!(
            982.0 > usable,
            "982 must not fit, which is why it was never a window"
        );
    }

    #[test]
    fn a_window_larger_than_the_display_is_clamped_and_recentered() {
        let result = sanitize(
            at(0.0, MACOS_MENU_BAR_RESERVE_PT, 2560.0, 1400.0),
            REFERENCE_14_INCH,
        );
        let visible = bare(REFERENCE_14_INCH).visible;
        assert_eq!(result.geometry.width, 1512.0);
        assert_eq!(result.geometry.height, visible.height - MACOS_TITLE_BAR_PT);
        assert!(result.resized);
        assert!(
            result.repositioned,
            "a clamped window must not keep an origin that now overflows"
        );
    }

    #[test]
    fn geometry_saved_in_physical_pixels_survives_losing_the_retina_display() {
        let one_x = rect(0.0, 0.0, 1440.0, 900.0);
        let result = sanitize(at(0.0, MACOS_MENU_BAR_RESERVE_PT, 3024.0, 1800.0), one_x);
        assert_eq!(result.geometry.width, 1440.0);
        assert_eq!(
            result.geometry.height,
            one_x.height - MACOS_MENU_BAR_RESERVE_PT - MACOS_TITLE_BAR_PT
        );
        assert!(
            result.geometry.y + result.geometry.height + MACOS_TITLE_BAR_PT <= one_x.height,
            "the frame must end on the display"
        );
    }

    #[test]
    fn a_title_bar_above_the_menu_bar_is_brought_back() {
        // Bottom corners on screen but title bar not: unreachable.
        let result = sanitize(at(0.0, -200.0, 1200.0, 800.0), REFERENCE_14_INCH);
        assert!(result.repositioned);
        assert!(result.geometry.y >= REFERENCE_14_INCH.y + MACOS_MENU_BAR_RESERVE_PT);
        assert!(!result.resized, "position was the only problem");
    }

    #[test]
    fn a_window_dragged_almost_entirely_off_the_right_edge_is_brought_back() {
        let result = sanitize(at(1470.0, 300.0, 1200.0, 800.0), REFERENCE_14_INCH);
        assert!(result.repositioned);
        assert!(result.geometry.x >= REFERENCE_14_INCH.x);
    }

    #[test]
    fn a_window_below_the_minimum_is_raised_to_it() {
        let result = sanitize(at(100.0, 100.0, 600.0, 400.0), REFERENCE_14_INCH);
        assert_eq!(result.geometry.width, MAIN_WINDOW_MIN_LOGICAL.0);
        assert_eq!(result.geometry.height, MAIN_WINDOW_MIN_LOGICAL.1);
        assert!(result.resized);
    }

    #[test]
    fn a_second_display_left_of_the_primary_keeps_its_negative_origin() {
        // Monitor rects are not anchored at zero.
        let saved = at(-1800.0, 200.0, 1400.0, 900.0);
        let result = sanitize(saved, rect(-1920.0, 0.0, 1920.0, 1080.0));
        assert_eq!(result.geometry, saved);
        assert!(!result.repositioned);
    }

    const EXTERNAL_1080P: MonitorRect = rect(0.0, 0.0, 1920.0, 1080.0);

    #[test]
    fn a_window_snapped_to_the_top_of_a_non_notched_display_is_left_alone() {
        // External monitors use 24pt, not the notched 37.
        let saved = at(0.0, MACOS_MENU_BAR_MIN_PT, 1400.0, 900.0);
        let result = sanitize(saved, EXTERNAL_1080P);
        assert_eq!(result.geometry, saved);
        assert!(
            !result.repositioned,
            "a window a non-notched display allows must be left where it is"
        );
        assert!(!result.resized);
    }

    #[test]
    fn a_maximized_window_that_exactly_fills_a_non_notched_display_is_not_shrunk() {
        // The zoomed shape macOS produces must not be clamped.
        let zoomed_height = EXTERNAL_1080P.height - MACOS_MENU_BAR_MIN_PT - MACOS_TITLE_BAR_PT;
        let saved = at(0.0, MACOS_MENU_BAR_MIN_PT, 1920.0, zoomed_height);
        let result = sanitize(saved, EXTERNAL_1080P);
        assert_eq!(result.geometry, saved);
        assert!(
            !result.resized,
            "a window that fits its display exactly must not be clamped"
        );
        assert!(!result.repositioned);
    }

    #[test]
    fn a_title_bar_genuinely_under_the_menu_bar_is_still_recovered() {
        // Above the shortest menu bar is still unreachable.
        let result = sanitize(
            at(0.0, MACOS_MENU_BAR_MIN_PT - 8.0, 1400.0, 900.0),
            EXTERNAL_1080P,
        );
        assert!(result.repositioned);
        assert!(result.geometry.y >= EXTERNAL_1080P.y + MACOS_MENU_BAR_MIN_PT);
    }

    #[test]
    fn a_recentred_window_is_placed_clear_of_a_notch_and_still_fits() {
        // Placement stays conservative while acceptance is permissive.
        let result = sanitize(at(0.0, -400.0, 3024.0, 1800.0), REFERENCE_14_INCH);
        assert!(result.repositioned);
        assert!(result.geometry.y >= REFERENCE_14_INCH.y + MACOS_MENU_BAR_RESERVE_PT);
        assert!(
            result.geometry.y + result.geometry.height + MACOS_TITLE_BAR_PT
                <= REFERENCE_14_INCH.y + REFERENCE_14_INCH.height,
            "a recentred window must not hang off the bottom"
        );
    }
    #[expect(
        clippy::unnecessary_wraps,
        reason = "its signature matches the functions it stands beside, which can fail"
    )]
    fn saved(width: f64, height: f64, maximized: bool) -> Option<SavedSize> {
        Some(SavedSize {
            width,
            height,
            maximized,
        })
    }

    #[test]
    fn a_launch_with_no_saved_state_fills() {
        assert!(should_fill(None, GEOMETRY_SOURCE_DEFAULT));
    }

    #[test]
    fn the_harness_is_never_filled() {
        // It sizes its own window; `--min-window-size` results must not depend on the display.
        assert!(!should_fill(None, GEOMETRY_SOURCE_HARNESS));
        assert!(!should_fill(
            saved(1512.0, 900.0, false),
            GEOMETRY_SOURCE_HARNESS
        ));
    }

    #[test]
    fn a_saved_old_default_fills() {
        assert!(should_fill(
            saved(1512.0, 900.0, false),
            GEOMETRY_SOURCE_RESTORED
        ));
    }

    #[test]
    fn any_other_saved_size_is_kept() {
        for (width, height) in [(1440.0, 900.0), (1511.0, 900.0), (1728.0, 1080.0)] {
            assert!(
                !should_fill(saved(width, height, false), GEOMETRY_SOURCE_RESTORED),
                "{width}x{height} is a size the person has"
            );
        }
        assert!(!should_fill(
            saved(1512.0, 900.0, true),
            GEOMETRY_SOURCE_RESTORED
        ));
    }

    /// A 2x 14-inch laptop with a 1x 2560x1440 display on its right, as Tauri reports
    /// them: each logical rect times its own scale, so the physical rects overlap.
    fn laptop_and_external() -> [PhysicalMonitor; 2] {
        [
            PhysicalMonitor {
                rect: rect(0.0, 0.0, 3024.0, 1964.0),
                scale: 2.0,
            },
            PhysicalMonitor {
                rect: rect(1512.0, 0.0, 2560.0, 1440.0),
                scale: 1.0,
            },
        ]
    }

    /// The plugin's numbers for a window at logical `x`/`y`/`width`/`height` on a
    /// monitor of `scale`.
    fn saved_physical(x: f64, y: f64, width: f64, height: f64, scale: f64) -> WindowGeometry {
        at(x * scale, y * scale, width * scale, height * scale)
    }

    #[test]
    fn a_window_saved_on_the_external_display_is_found_there() {
        // 1700,200 in pixels also lies inside the laptop's 3024-wide physical rect, and
        // read in points it is the external: only the size settles it.
        let monitors = laptop_and_external();
        let state = saved_physical(1700.0, 200.0, 1400.0, 900.0, 1.0);
        assert_eq!(
            locate_saved_monitor(state, &monitors, MAIN_WINDOW_MIN_LOGICAL),
            Some(1)
        );
        let reversed = [monitors[1], monitors[0]];
        assert_eq!(
            locate_saved_monitor(state, &reversed, MAIN_WINDOW_MIN_LOGICAL),
            Some(0),
            "the answer must not depend on the order monitors are listed in"
        );
    }

    #[test]
    fn a_window_saved_on_the_retina_laptop_is_found_there() {
        let monitors = laptop_and_external();
        // Right half of the laptop: its pixels land inside the external's rect too.
        let state = saved_physical(900.0, 100.0, 1200.0, 800.0, 2.0);
        assert_eq!(
            locate_saved_monitor(state, &monitors, MAIN_WINDOW_MIN_LOGICAL),
            Some(0)
        );
        let reversed = [monitors[1], monitors[0]];
        assert_eq!(
            locate_saved_monitor(state, &reversed, MAIN_WINDOW_MIN_LOGICAL),
            Some(1)
        );
        let left = saved_physical(100.0, 100.0, 1100.0, 760.0, 2.0);
        assert_eq!(
            locate_saved_monitor(left, &monitors, MAIN_WINDOW_MIN_LOGICAL),
            Some(0)
        );
    }

    #[test]
    fn a_window_saved_on_a_display_now_gone_finds_no_monitor() {
        let state = saved_physical(5000.0, 200.0, 1400.0, 900.0, 1.0);
        assert_eq!(
            locate_saved_monitor(state, &laptop_and_external(), MAIN_WINDOW_MIN_LOGICAL),
            None
        );
    }

    #[test]
    fn a_window_at_the_top_of_a_display_without_a_menu_bar_is_left_there() {
        // An auto-hidden menu bar, or a display showing none, starts the work area at 0.
        let display = Display::new(EXTERNAL_1080P, Some(EXTERNAL_1080P));
        let saved = at(100.0, 0.0, 1400.0, 900.0);
        let next =
            sanitize_window_geometry(saved, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(next.geometry, saved);
        assert!(!next.repositioned);
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(fill, at(0.0, 0.0, 1920.0, 1080.0));
        let refill =
            sanitize_window_geometry(fill, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert!(!refill.resized && !refill.repositioned);
    }

    #[test]
    fn the_same_window_under_a_menu_bar_is_still_brought_down() {
        let next = sanitize(at(100.0, 0.0, 1400.0, 900.0), EXTERNAL_1080P);
        assert!(next.repositioned);
        assert!(next.geometry.y >= MACOS_MENU_BAR_MIN_PT);
    }

    #[test]
    fn a_dock_on_the_right_ends_the_fill_at_its_edge() {
        let display = Display::new(
            rect(0.0, 0.0, 2560.0, 1440.0),
            Some(rect(0.0, 24.0, 2560.0 - DOCK_PT, 1440.0 - 24.0)),
        );
        let fill = fill_visible_frame(display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(fill, at(0.0, 24.0, 2560.0 - DOCK_PT, 1416.0));
        // A window a person pushed behind that Dock stays where they left it.
        let behind = at(1200.0, 100.0, 1360.0, 900.0);
        let next =
            sanitize_window_geometry(behind, display, OVERLAY_TITLE_BAR, MAIN_WINDOW_MIN_LOGICAL);
        assert_eq!(next.geometry, behind);
    }

    #[test]
    fn the_measured_chrome_is_used_when_plausible() {
        assert_eq!(measured_title_bar(Some(900.0), 900.0), 0.0);
        assert_eq!(measured_title_bar(Some(928.0), 900.0), 28.0);
    }

    #[test]
    fn an_implausible_or_missing_chrome_reading_falls_back_to_a_title_bar() {
        for outer in [
            None,
            Some(899.0),
            Some(900.0 + MACOS_TITLE_BAR_PT * 2.0 + 1.0),
        ] {
            assert_eq!(
                measured_title_bar(outer, 900.0),
                MACOS_TITLE_BAR_PT,
                "{outer:?}"
            );
        }
    }
}
