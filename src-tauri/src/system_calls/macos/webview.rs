//! WKWebView caps `requestAnimationFrame` at 60 fps through the private
//! `PreferPageRenderingUpdatesNear60FPSEnabled` feature; the private `_features` API lifts it for
//! ProMotion. WebKit publishes no API for this, so it is reached with `msg_send!`.

use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2::{msg_send, sel};

/// Turns the 60 fps cap off on `platform_webview`, or leaves it and logs why.
pub(crate) fn lift_frame_rate_cap(platform_webview: &tauri::webview::PlatformWebview) {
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
        let class_object = preferences_class as *const AnyClass as *mut AnyObject;
        let class_responds: Bool = msg_send![&*class_object, respondsToSelector: sel!(_features)];
        let instance_responds: Bool = msg_send![
            &*preferences,
            respondsToSelector: sel!(_setEnabled:forFeature:)
        ];
        if !class_responds.as_bool() || !instance_responds.as_bool() {
            log::warn!(
                "[frame-rate-cap] WKPreferences private feature API unavailable; staying at default frame pacing"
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
            if key_str == "PreferPageRenderingUpdatesNear60FPSEnabled" {
                let _: () = msg_send![
                    &*preferences,
                    _setEnabled: Bool::NO,
                    forFeature: &*feature
                ];
                log::info!(
                    "[frame-rate-cap] disabled PreferPageRenderingUpdatesNear60FPSEnabled — WebView follows display refresh rate"
                );
                return;
            }
        }
        log::warn!(
            "[frame-rate-cap] PreferPageRenderingUpdatesNear60FPSEnabled feature not found; staying at default frame pacing"
        );
    }
}
