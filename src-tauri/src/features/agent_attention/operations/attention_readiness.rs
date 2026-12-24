use std::convert::Infallible;

use atlas_contract::{Answers, Operation, Query, wire};

use crate::features::agent_attention::Needs;

pub(crate) struct AttentionReadiness;

#[wire(input)]
pub(crate) struct AttentionReadinessInput {}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Readiness {
    platform: Platform,
    notifications: NotificationSupport,
}

#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Platform {
    Macos,
    Windows,
    Linux,
}

/// Not a permission: whether the system shows the banner is the person's system setting, which no
/// call reads.
#[wire(output)]
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum NotificationSupport {
    Available,
    /// The notification plugin did not load.
    Unavailable,
}

impl Operation for AttentionReadiness {
    const NAME: &'static str = "attention_readiness";
    const SUMMARY: &'static str = "The system, and whether it can be handed a notification.";
}

impl Query for AttentionReadiness {
    const NEVER_WAITS: &'static str = "it asks whether the notification plugin is loaded";
    type Input = AttentionReadinessInput;
    type Output = Readiness;
    type Failure = Infallible;
}

impl Answers<AttentionReadiness> for Needs {
    fn answer(&self, _: AttentionReadinessInput) -> Result<Readiness, Infallible> {
        Ok(Readiness {
            platform: if cfg!(target_os = "macos") {
                Platform::Macos
            } else if cfg!(windows) {
                Platform::Windows
            } else {
                Platform::Linux
            },
            notifications: if self.0.can_notify() {
                NotificationSupport::Available
            } else {
                NotificationSupport::Unavailable
            },
        })
    }
}
