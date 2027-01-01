//! The desk that decides every call of the hand. An agent's call arrives through `turn-door`, is held to
//! what the person picked and answered, and only then goes to the helper, which alone holds the
//! permission of macOS.
#![deny(unsafe_code)]
#![deny(unreachable_pub)]

mod agent_words;
mod app_list;
mod asks;
mod at_work;
#[cfg_attr(
    all(unix, not(any(target_os = "macos", test))),
    expect(dead_code, reason = "the helper starts on macOS alone")
)]
mod atlas_hand;
mod board;
mod calls;
pub mod control;
mod conversation;
mod desk;
mod every_app;
pub mod guide;
mod kept_item;
mod kept_words;
mod looks;
mod marks;
pub mod operations;
mod permission;
mod picks;
mod picks_item;
#[cfg(any(test, feature = "test-hooks"))]
pub mod planted;
mod presses;
mod record_file;
mod records;
mod run;
mod state;
mod switch;
#[cfg_attr(
    target_os = "macos",
    expect(
        unsafe_code,
        reason = "AppKit takes and hands over pointers in some of its calls"
    )
)]
mod system_calls;
mod tools;
mod turns;
mod written;

pub use desk::Desk;
pub use hand_rules::acts::HandTool;
pub use hand_rules::names::SERVER;
pub use kept_item::PICKS_STAND_IN;

/// Whether this build starts another program in the place of Atlas Hand.
pub const HELPER_STANDS_IN: bool = option_env!("ATLAS_HAND_STAND_IN").is_some();

/// Only on macOS, and only in a build made with `ATLAS_MAC_HAND=1`, as every release is.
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
