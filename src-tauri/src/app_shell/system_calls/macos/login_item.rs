//! macOS's own list of what opens as the person logs in, for this app alone.

use objc2_foundation::NSAppleEventManager;
use objc2_service_management::{SMAppService, SMAppServiceStatus};

/// `kAEOpenApplication`, `keyAEPropData` and `keyAELaunchedAsLogInItem` of `AERegistry.h`.
const OPENS_THE_APP: u32 = u32::from_be_bytes(*b"oapp");
const HOW_IT_OPENED: u32 = u32::from_be_bytes(*b"prdt");
const AS_LOGIN_ITEM: u32 = u32::from_be_bytes(*b"lgit");

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LoginItem {
    On,
    Off,
    /// The person turned it off in System Settings, and only there it goes on again.
    TurnedOffInSettings,
}

pub(crate) fn state() -> LoginItem {
    // SAFETY: both take no argument, and the service is held while it is asked.
    let status = unsafe { SMAppService::mainAppService().status() };
    match status {
        SMAppServiceStatus::Enabled => LoginItem::On,
        SMAppServiceStatus::RequiresApproval => LoginItem::TurnedOffInSettings,
        _ => LoginItem::Off,
    }
}

pub(crate) fn turn(is_on: bool) -> Result<(), String> {
    // SAFETY: none takes an argument, and an error comes back as a value.
    let turned = unsafe {
        let this_app = SMAppService::mainAppService();
        if is_on {
            this_app.registerAndReturnError()
        } else {
            this_app.unregisterAndReturnError()
        }
    };
    turned.map_err(|error| error.localizedDescription().to_string())
}

pub(crate) fn open_settings() {
    // SAFETY: it takes no argument and only opens System Settings.
    unsafe { SMAppService::openSystemSettingsLoginItems() }
}

/// Whether macOS opened this app at login. It is known only while the app finishes launching.
pub(crate) fn opened_this_app() -> bool {
    let Some(event) = NSAppleEventManager::sharedAppleEventManager().currentAppleEvent() else {
        return false;
    };
    event.eventID() == OPENS_THE_APP
        && event
            .paramDescriptorForKeyword(HOW_IT_OPENED)
            .is_some_and(|how| how.enumCodeValue() == AS_LOGIN_ITEM)
}
