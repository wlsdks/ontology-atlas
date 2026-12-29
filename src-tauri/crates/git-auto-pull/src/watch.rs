use std::time::Duration;

use crate::AutoPull;

/// While something waits, it is looked at again after this; origin is asked far more seldom
/// (`schedule`).
const EACH: Duration = Duration::from_mins(1);

impl AutoPull {
    /// Checks at once and then each minute until Atlas ends. The grants and the act log come first.
    pub async fn watch(self) {
        loop {
            let checks = self.clone();
            let check = tokio::task::spawn_blocking(move || checks.check_all());
            // One that broke off must not end those that follow.
            if let Err(error) = check.await {
                log::error!("auto-pull: a check broke off: {error}");
            }
            // Over when a minute is, or as soon as the switch is pressed.
            tokio::time::timeout(EACH, self.0.wake.notified())
                .await
                .ok();
        }
    }
}
