//! Linux and Windows, where no page can stand in Atlas yet: `wry` has no child view under Wayland, and
//! neither system is proven. The person's own browser opens instead.

use tauri::WebviewWindow;
use tauri::ipc::Channel;
use tokio::sync::oneshot;
use web_address::WebAddress;

use super::{OpenedPage, PagePlace, PageState, PageStep, coded};

pub(super) fn open(
    _: &WebviewWindow,
    address: &WebAddress,
    _: &PagePlace,
    _: Channel<PageState>,
) -> Result<OpenedPage, String> {
    // Its own refusal names the address, which this one leaves out.
    crate::app_shell::open_external_url(address.to_string())
        .map_err(|_| coded("web-tab-not-opened", ""))?;
    Ok(OpenedPage { page: None })
}

pub(super) fn go(_: &WebviewWindow, _: u32, _: &WebAddress) -> Result<(), String> {
    Err(no_page())
}

pub(super) fn step(_: &WebviewWindow, _: u32, _: PageStep) -> Result<(), String> {
    Err(no_page())
}

pub(super) fn place(_: &WebviewWindow, _: u32, _: Option<PagePlace>) -> Result<(), String> {
    Err(no_page())
}

pub(super) fn focus(_: &WebviewWindow, _: u32) -> Result<(), String> {
    Err(no_page())
}

pub(super) fn picture(_: &WebviewWindow, _: u32, tells: oneshot::Sender<Option<Vec<u8>>>) {
    drop(tells);
}

pub(super) fn close(_: &WebviewWindow, _: u32) {}

pub(super) fn close_all(_: &str) {}

fn no_page() -> String {
    coded("web-tab-gone", "")
}
