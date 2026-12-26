use std::time::Duration;

use hand_rules::wire::{AskOf, ToldOf};

/// Asks the helper program "Atlas Hand". `None` says that none runs, so that nothing can be pressed: also
/// of one that gave no answer `within` and was ended for it. None is started yet.
pub(crate) fn ask(_what: &AskOf, _within: Duration) -> Option<ToldOf> {
    None
}
