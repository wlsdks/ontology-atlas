//! What Moru is out for on the Mac: somebody of the sessions, or news that is none.

use crate::app_shell::occasions::News;
use crate::app_shell::outside_window::calls::{Call, Why};

/// What he is out for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Matter {
    Of(Box<Call>),
    Is(News),
}

impl Matter {
    /// Somebody waits, and he stays until they have their answer.
    pub(super) const fn waits(&self) -> Option<&Call> {
        match self {
            Self::Of(call) if matches!(call.why, Why::Waits(_)) => Some(call),
            Self::Of(_) | Self::Is(_) => None,
        }
    }
}
