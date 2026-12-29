use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSString, NSURL};

/// AirDrop & Handoff, where macOS keeps the switch of its AirPlay receiver.
const AIRPLAY: &str = "x-apple.systempreferences:com.apple.AirDrop-Handoff-Settings.extension";

pub(crate) fn open_airplay() -> bool {
    NSURL::URLWithString(&NSString::from_str(AIRPLAY))
        .is_some_and(|page| NSWorkspace::sharedWorkspace().openURL(&page))
}
