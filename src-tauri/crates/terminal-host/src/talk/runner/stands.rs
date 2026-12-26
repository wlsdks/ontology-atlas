//! How the agent stands, for whoever types into its terminal.

use super::{Runner, Waits};

/// How the agent stands, as far as it was heard.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(in crate::talk) enum Stands {
    #[default]
    NotHeard,
    Rests,
    Works,
    Gone,
}

impl Runner {
    pub(in crate::talk) const fn stands(&self) -> Stands {
        self.stands
    }

    /// Whether a question may stand on the terminal that nothing here waits for.
    pub(in crate::talk) fn may_ask(&self) -> bool {
        let mut asks = self.asks.iter();
        self.may_ask || asks.any(|open| open.waits == Waits::InTheTerminal)
    }

    pub(super) fn stand(&mut self) {
        self.stands = if self.last_is_open() {
            Stands::Works
        } else {
            Stands::Rests
        };
    }
}
