//! The desk that decides every call of the hand. An agent's call arrives through `turn-door`, is held to
//! what the person picked and answered, and only then goes to the helper, which alone holds the
//! permission of macOS. Until its parts are filled nothing is picked, and every answer is empty.
#![deny(unsafe_code)]
#![deny(unreachable_pub)]

mod app_list;
mod asks;
mod at_work;
mod atlas_hand;
mod calls;
mod desk;
pub mod operations;
mod permission;
mod picks;
mod records;
mod state;
mod system_calls;

pub use desk::Desk;
pub use hand_rules::names::SERVER;
pub use system_calls::installed_apps::InstalledApp;

/// Only on macOS, and only in a build made with `ATLAS_MAC_HAND=1`, until the first delivery is whole.
pub const IS_OFFERED: bool = cfg!(target_os = "macos") && is_on(option_env!("ATLAS_MAC_HAND"));

const fn is_on(switch: Option<&str>) -> bool {
    matches!(switch, Some(set) if matches!(set.as_bytes(), b"1"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_build_offers_the_hand_only_when_the_switch_is_one() {
        assert!(is_on(Some("1")));
        for switch in [None, Some(""), Some("0"), Some("true")] {
            assert!(!is_on(switch), "{switch:?}");
        }
    }
}
