//! What Atlas does about WebKitGTK's DMABUF renderer: switches it off where it paints a blank
//! window, and keeps the page from the one call that then ends the app.

#![cfg_attr(
    not(target_os = "linux"),
    expect(
        dead_code,
        reason = "only Linux draws with WebKitGTK; elsewhere the tests alone use this"
    )
)]

use std::ffi::OsStr;
use std::path::Path;

use tauri::Runtime;
use tauri::plugin::{Builder, TauriPlugin};

/// Present only while NVIDIA's proprietary driver is loaded.
const NVIDIA_DRIVER_PROBE: &str = "/proc/driver/nvidia/version";
/// WebKitGTK's DMABUF renderer paints a blank window on that driver; the fallback path loses some
/// CSS effects, which the map's canvas fallbacks already cover.
const WEBKIT_DMABUF_ENV: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// `runMorph` (`src/shared/motion/shared-element.ts`) changes the screen at once where the page has
/// no such call.
const REMOVE_VIEW_TRANSITIONS: &str = "delete Document.prototype.startViewTransition;";

/// Only before any thread starts, as it sets a variable.
#[cfg(target_os = "linux")]
pub(crate) fn avoid_a_blank_window_on_nvidia() {
    let current = std::env::var_os(WEBKIT_DMABUF_ENV);
    if dmabuf_renderer_needs_disabling(Path::new(NVIDIA_DRIVER_PROBE), current.as_deref()) {
        crate::system_calls::environment::set_before_any_thread(WEBKIT_DMABUF_ENV, "1");
    }
}

/// A value the person set, even `0`, always wins over the guard.
fn dmabuf_renderer_needs_disabling(nvidia_probe: &Path, current: Option<&OsStr>) -> bool {
    current.is_none() && nvidia_probe.exists()
}

/// With the renderer off, by the guard or by the person, WebKitGTK 2.52 ends the whole app with a
/// segmentation fault when a page starts a view transition (bugs.webkit.org 324730).
#[cfg(target_os = "linux")]
pub(crate) fn ends_the_app_on_a_view_transition() -> bool {
    dmabuf_renderer_is_off(std::env::var_os(WEBKIT_DMABUF_ENV).as_deref())
}

/// As WebKitGTK reads the variable: any value but `0` switches the renderer off.
fn dmabuf_renderer_is_off(value: Option<&OsStr>) -> bool {
    value.is_some_and(|value| value != "0")
}

pub(crate) fn without_view_transitions<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("without-view-transitions")
        .js_init_script(REMOVE_VIEW_TRANSITIONS)
        .build()
}

#[cfg(test)]
mod graphics_tests {
    use super::{
        REMOVE_VIEW_TRANSITIONS, dmabuf_renderer_is_off, dmabuf_renderer_needs_disabling,
        without_view_transitions,
    };
    use std::ffi::OsStr;
    use tauri::plugin::Plugin;

    #[test]
    fn the_nvidia_driver_disables_the_dmabuf_renderer_only_when_unset() {
        let dir = crate::test_folder::TestFolder::new("nvidia-probe");
        let probe = dir.join("version");
        assert!(
            !dmabuf_renderer_needs_disabling(&probe, None),
            "no driver, no change"
        );
        std::fs::write(
            &probe,
            "NVRM version: NVIDIA UNIX x86_64 Kernel Module  550.54\n",
        )
        .unwrap();
        assert!(dmabuf_renderer_needs_disabling(&probe, None));
        for chosen in ["0", "1", ""] {
            assert!(
                !dmabuf_renderer_needs_disabling(&probe, Some(OsStr::new(chosen))),
                "the person's value {chosen:?} was overridden"
            );
        }
    }

    #[test]
    fn view_transitions_go_only_where_the_renderer_is_off() {
        assert!(!dmabuf_renderer_is_off(None));
        assert!(!dmabuf_renderer_is_off(Some(OsStr::new("0"))));
        assert!(dmabuf_renderer_is_off(Some(OsStr::new("1"))));
        let plugin = without_view_transitions::<tauri::test::MockRuntime>();
        let script = plugin.initialization_script_2().map(|script| script.script);
        assert_eq!(script.as_deref(), Some(REMOVE_VIEW_TRANSITIONS));
    }
}
