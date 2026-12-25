//! The window draws no native title bar (`titleBarStyle: "Overlay"`); the page draws one, and on
//! macOS the window's buttons sit on it. Tauri's `trafficLightPosition` cannot put them there: its
//! `y` only grows the titlebar, and macOS keeps the buttons near the top, so they are placed here.

#[cfg(target_os = "macos")]
use crate::MAIN_WINDOW_LABEL;
use tauri::AppHandle;
#[cfg(target_os = "macos")]
use tauri::Manager;

/// `--app-title-bar-height` in `app/styles/tokens.css`; the page's bar and this one must agree.
#[cfg(any(target_os = "macos", test))]
pub(crate) const TITLE_BAR_HEIGHT_PT: f64 = 44.0;

/// Where button `index` goes, from the bar's left and bottom edges: every centre on the bar's
/// centre line, and the first as far from the window's left edge as its top is from the top.
#[cfg(any(target_os = "macos", test))]
pub(crate) fn window_button_origin(
    index: usize,
    bar_height: f64,
    width: f64,
    height: f64,
    spacing: f64,
) -> (f64, f64) {
    let y = (bar_height - height) / 2.0;
    let left = (bar_height - width) / 2.0;
    (left + answer_format::number::of_count(index) * spacing, y)
}

/// Puts the main window's buttons on the title bar. AppKit lays them out again on a resize, a
/// change of screen or theme and on leaving full screen, so the window events call this again.
#[cfg(target_os = "macos")]
pub(crate) fn place_main_window_buttons(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) else {
        return;
    };
    let Ok(ns_window) = window.ns_window() else {
        return;
    };
    crate::app_shell::system_calls::macos::title_bar::place_window_buttons(
        ns_window,
        TITLE_BAR_HEIGHT_PT,
        |index, metrics| {
            window_button_origin(
                index,
                TITLE_BAR_HEIGHT_PT,
                metrics.width,
                metrics.height,
                metrics.spacing,
            )
        },
    );
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn place_main_window_buttons(_app: &AppHandle) {}

#[cfg(test)]
mod tests {
    use super::{TITLE_BAR_HEIGHT_PT, window_button_origin};

    #[test]
    fn each_button_centre_sits_on_the_bar_centre_line() {
        for (width, height, spacing) in [(14.0, 16.0, 20.0), (14.0, 14.0, 23.0), (12.0, 12.0, 20.0)]
        {
            for index in 0..3 {
                let (_, y) =
                    window_button_origin(index, TITLE_BAR_HEIGHT_PT, width, height, spacing);
                assert_eq!(y + height / 2.0, TITLE_BAR_HEIGHT_PT / 2.0);
            }
        }
    }

    #[test]
    fn the_first_button_is_as_far_from_the_left_edge_as_from_the_top() {
        let (width, height) = (14.0, 14.0);
        let (x, y) = window_button_origin(0, TITLE_BAR_HEIGHT_PT, width, height, 23.0);
        let top_gap = TITLE_BAR_HEIGHT_PT - (y + height);
        assert_eq!(x, top_gap);
    }

    #[test]
    fn buttons_keep_the_spacing_macos_drew() {
        let first = window_button_origin(0, TITLE_BAR_HEIGHT_PT, 14.0, 16.0, 23.0);
        let third = window_button_origin(2, TITLE_BAR_HEIGHT_PT, 14.0, 16.0, 23.0);
        assert_eq!(third.0 - first.0, 46.0);
    }

    #[test]
    fn the_bar_height_is_the_page_token() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../app/styles/tokens.css");
        let tokens = std::fs::read_to_string(path).expect("app/styles/tokens.css is readable");
        let declared = tokens
            .lines()
            .find_map(|line| line.trim().strip_prefix("--app-title-bar-height:"))
            .expect("tokens.css declares --app-title-bar-height");
        assert_eq!(declared.trim(), format!("{TITLE_BAR_HEIGHT_PT}px;"));
    }
}
