//! The web pages of the browser tabs in Work. A page stands in a view of its own beside Tauri, never in one
//! that Tauri made: no command, no event and no scheme of Atlas is in its reach. What it is asked and where it
//! goes is written to no log.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::sync::Arc;
use std::time::Duration;

use atlas_contract::{List, wire};
use tauri::ipc::Response;
use tauri::{Manager, WebviewWindow};
use web_address::{PageState, WebAddress};

use crate::coded_error::coded;

#[cfg(not(target_os = "macos"))]
mod own_browser;
#[cfg(target_os = "macos")]
mod seated;
#[cfg(not(target_os = "macos"))]
use own_browser as pages;
#[cfg(target_os = "macos")]
use seated as pages;

/// Longer than WebKit takes to draw a page once, and short enough that a divider is not held up.
const PICTURE_WAITS: Duration = Duration::from_secs(2);

/// More than the menus, hints and notices that ever stand at once.
const MOST_HOLES: usize = 32;

/// Where a page stands in the window, in points from its top left, and what of Atlas lies over it.
#[wire(input)]
#[cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "no page stands in Atlas here, so none is placed")
)]
pub(crate) struct PagePlace {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    /// Of its two lower corners.
    radius: i32,
    holes: List<PageHole, MOST_HOLES>,
}

/// Counted from the top left of the page.
#[wire(input)]
#[cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "no page stands in Atlas here, so none is placed")
)]
pub(crate) struct PageHole {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    radius: i32,
}

#[wire(input)]
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum PageStep {
    Back,
    Forward,
    Reload,
    Stop,
}

#[wire(output)]
pub(crate) struct OpenedPage {
    /// Null where no page can stand in Atlas on this system yet: the person's own browser shows it.
    page: Option<u32>,
}

/// Hears what the page of a number says of itself; `None` once it is closed.
pub(crate) struct HearsPages(pub(crate) Arc<dyn Fn(u32, Option<PageState>) + Send + Sync>);

/// Opens what a person typed. `place` is where the page will stand; it shows once `web_tab_place` says so.
#[tauri::command]
pub(crate) fn web_tab_open(
    window: WebviewWindow,
    address: String,
    place: PagePlace,
) -> Result<OpenedPage, String> {
    pages::open(&window, &read(&address)?, &place)
}

#[tauri::command]
pub(crate) fn web_tab_go(window: WebviewWindow, page: u32, address: String) -> Result<(), String> {
    pages::go(&window, page, &read(&address)?)
}

#[tauri::command]
pub(crate) fn web_tab_step(window: WebviewWindow, page: u32, step: PageStep) -> Result<(), String> {
    pages::step(&window, page, step)
}

/// Shows the page at `place`, or hides it where there is none.
#[tauri::command]
pub(crate) fn web_tab_place(
    window: WebviewWindow,
    page: u32,
    place: Option<PagePlace>,
) -> Result<(), String> {
    pages::place(&window, page, place)
}

/// Gives the page the keyboard: now, or once it is shown.
#[tauri::command]
pub(crate) fn web_tab_focus(window: WebviewWindow, page: u32) -> Result<(), String> {
    pages::focus(&window, page)
}

/// What the page shows now, as a picture that Atlas's own page can draw a dialog over. It stays in memory.
#[tauri::command]
pub(crate) async fn web_tab_picture(window: WebviewWindow, page: u32) -> Result<Response, String> {
    let (tells, told) = tokio::sync::oneshot::channel();
    let asked = window.clone();
    window
        .run_on_main_thread(move || pages::picture(&asked, page, tells))
        .map_err(|_| no_picture())?;
    let drawn = tokio::time::timeout(PICTURE_WAITS, told).await;
    let picture = drawn.ok().and_then(Result::ok).flatten();
    picture.map(Response::new).ok_or_else(no_picture)
}

/// Ends the page, its program and everything it kept.
#[tauri::command]
pub(crate) fn web_tab_close(window: WebviewWindow, page: u32) {
    pages::close(&window, page);
    (window.state::<HearsPages>().0)(page, None);
}

/// Ends every page of the window: Atlas's own page went or loads anew, and with it what held their tabs.
pub(crate) fn close_all<R: tauri::Runtime>(app: &impl Manager<R>, window: &str) {
    for page in pages::close_all(window) {
        (app.state::<HearsPages>().0)(page, None);
    }
}

fn read(address: &str) -> Result<WebAddress, String> {
    // The refusal does not repeat what was typed: a refusal may reach a log.
    WebAddress::typed(address).map_err(|_| coded("web-tab-not-an-address", ""))
}

fn no_picture() -> String {
    coded("web-tab-no-picture", "")
}

#[cfg(test)]
mod generated_types_tests;
