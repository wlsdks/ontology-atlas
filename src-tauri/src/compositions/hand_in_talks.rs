//! Hands each agent the hand: the one place that knows both the desk, which decides its calls, and the
//! door they arrive by. An agent process gets a door of its own as it starts.

use std::sync::Arc;

use turn_door::HandFor;

use crate::mac_hand::Desk;

/// The desk stands behind every door. None opens yet, so no agent is handed anything.
pub(crate) fn hand_for(_desk: &Desk) -> HandFor {
    Arc::new(|| None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_agent_is_handed_the_hand_yet() {
        assert!(hand_for(&Desk::default())().is_none());
    }
}
