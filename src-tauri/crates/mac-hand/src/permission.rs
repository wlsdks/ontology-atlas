use hand_rules::names::HOLD;
use hand_rules::wire::{AskOf, ToldOf};

use crate::atlas_hand;
use crate::state::HandPermission;

/// What macOS lets the helper do. Nobody has asked it yet.
pub(crate) const fn known() -> HandPermission {
    HandPermission::Unknown
}

/// Has macOS put the helper in its list of what may use other apps, where the person switches it on.
/// `false` when no helper was there to ask for it.
pub(crate) fn ask_macos() -> bool {
    matches!(
        atlas_hand::ask(&AskOf::Permission { app: None }, HOLD),
        Some(ToldOf::Permission { .. })
    )
}
