use std::time::Duration;

use hand_rules::wire::{AskOf, ToldOf};

/// Asks the helper program "Atlas Hand" and waits no longer than `within`. `None` is no answer, which is
/// what every ask comes to while none is started.
pub(crate) fn ask(_what: &AskOf, _within: Duration) -> Option<ToldOf> {
    None
}
