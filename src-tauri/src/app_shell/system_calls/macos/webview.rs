//! WKWebView caps `requestAnimationFrame` at 60 fps through the private
//! `PreferPageRenderingUpdatesNear60FPSEnabled` feature; the private `_features` API lifts it for
//! ProMotion, and turns App Nap off for a measured page; a private WKWebView setter keeps a measured
//! page visible while its window is covered. WebKit publishes no API for these, so they are reached
//! with `msg_send!`.

use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2::{msg_send, sel};

/// Turns the 60 fps cap off on `platform_webview`, or leaves it and logs why.
pub(crate) fn lift_frame_rate_cap(platform_webview: &tauri::webview::PlatformWebview) {
    turn_off_feature(
        platform_webview,
        "PreferPageRenderingUpdatesNear60FPSEnabled",
    );
}

/// Keeps App Nap off `platform_webview`'s page process, or leaves it and logs why. WebKit otherwise
/// lets macOS nap a page whose window has not changed for a while, even with
/// `inactiveSchedulingPolicy` set to none: its process drops to the background tier and draws at
/// half the display's rate.
pub(crate) fn keep_page_awake(platform_webview: &tauri::webview::PlatformWebview) {
    turn_off_feature(
        platform_webview,
        "PageVisibilityBasedProcessSuppressionEnabled",
    );
}

/// Keeps `platform_webview`'s page visible to itself while its window is covered or the screen is
/// locked, or leaves it and logs why. WebKit otherwise reports such a page hidden, where the map
/// never mounts and a measured run has no load figures.
pub(crate) fn ignore_window_occlusion(platform_webview: &tauri::webview::PlatformWebview) {
    // SAFETY: as in `turn_off_feature`: the live WKWebView, on the main thread, null-checked, and
    // the private selector asked `respondsToSelector:` before it is sent.
    unsafe {
        let webview = platform_webview.inner().cast::<AnyObject>();
        if webview.is_null() {
            return;
        }
        let responds: Bool = msg_send![
            &*webview,
            respondsToSelector: sel!(_setWindowOcclusionDetectionEnabled:)
        ];
        if !responds.as_bool() {
            log::warn!("[webview-feature] occlusion detection API unavailable; it stays on");
            return;
        }
        let _: () = msg_send![&*webview, _setWindowOcclusionDetectionEnabled: Bool::NO];
        log::info!("[webview-feature] turned off window occlusion detection");
    }
}

/// The processes that draw and fetch for `platform_webview`, or none where WebKit no longer names them.
pub(crate) fn processes_of(platform_webview: &tauri::webview::PlatformWebview) -> Vec<u32> {
    let selectors = [
        sel!(_webProcessIdentifier),
        sel!(_gpuProcessIdentifier),
        sel!(_networkProcessIdentifier),
    ];
    // SAFETY: as in `turn_off_feature`: the live WKWebView, on the main thread, null-checked. Each
    // selector takes nothing and answers a `pid_t`, and is asked `respondsToSelector:` before it is sent.
    let named = unsafe {
        let webview = platform_webview.inner().cast::<AnyObject>();
        if webview.is_null() {
            return Vec::new();
        }
        selectors.map(|selector| {
            let responds: Bool = msg_send![&*webview, respondsToSelector: selector];
            responds.as_bool().then(|| -> i32 {
                objc2::runtime::MessageReceiver::send_message(&*webview, selector, ())
            })
        })
    };
    if named.contains(&None) {
        log::warn!("[webview-feature] WebKit does not name all processes of a page");
    }
    let pids = named.into_iter().flatten();
    pids.filter_map(|pid| u32::try_from(pid).ok().filter(|pid| *pid > 0))
        .collect()
}

fn turn_off_feature(platform_webview: &tauri::webview::PlatformWebview, name: &str) {
    // SAFETY: `inner()` is the live WKWebView this closure runs on, on the main thread; every
    // object answered is checked for null before use, and each private selector is asked
    // `respondsToSelector:` before it is sent, so a removed API is skipped, not called.
    unsafe {
        let webview = platform_webview.inner().cast::<AnyObject>();
        if webview.is_null() {
            return;
        }
        let configuration: *mut AnyObject = msg_send![&*webview, configuration];
        if configuration.is_null() {
            return;
        }
        let preferences: *mut AnyObject = msg_send![&*configuration, preferences];
        if preferences.is_null() {
            return;
        }
        let Some(preferences_class) = AnyClass::get(c"WKPreferences") else {
            return;
        };
        let class_object = std::ptr::from_ref::<AnyClass>(preferences_class) as *mut AnyObject;
        let class_responds: Bool = msg_send![&*class_object, respondsToSelector: sel!(_features)];
        let instance_responds: Bool = msg_send![
            &*preferences,
            respondsToSelector: sel!(_setEnabled:forFeature:)
        ];
        if !class_responds.as_bool() || !instance_responds.as_bool() {
            log::warn!(
                "[webview-feature] WKPreferences private feature API unavailable; {name} stays on"
            );
            return;
        }
        let features: *mut AnyObject = msg_send![&*class_object, _features];
        if features.is_null() {
            return;
        }
        let count: usize = msg_send![&*features, count];
        for index in 0..count {
            let feature: *mut AnyObject = msg_send![&*features, objectAtIndex: index];
            if feature.is_null() {
                continue;
            }
            let key: *mut AnyObject = msg_send![&*feature, key];
            if key.is_null() {
                continue;
            }
            let utf8: *const std::ffi::c_char = msg_send![&*key, UTF8String];
            if utf8.is_null() {
                continue;
            }
            let key_str = std::ffi::CStr::from_ptr(utf8).to_string_lossy();
            if key_str == name {
                let _: () = msg_send![
                    &*preferences,
                    _setEnabled: Bool::NO,
                    forFeature: &*feature
                ];
                log::info!("[webview-feature] turned off {name}");
                return;
            }
        }
        log::warn!("[webview-feature] {name} not found; WebKit's default stays");
    }
}
