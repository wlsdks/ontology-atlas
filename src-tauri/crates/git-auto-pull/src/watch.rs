use std::path::PathBuf;
use std::time::Duration;

use tokio::task::spawn_blocking;
use tokio::time::{Instant, timeout_at};

use crate::AutoPull;

/// While something waits, it is looked at again after this; origin is asked far more seldom
/// (`schedule`).
const EACH: Duration = Duration::from_mins(1);

/// Ends with the check it stands for, also where that broke off.
struct UnderWay {
    of: AutoPull,
    repository: PathBuf,
}

impl Drop for UnderWay {
    fn drop(&mut self) {
        if std::thread::panicking() {
            log::error!("auto-pull: a check broke off");
        }
        if self.of.standings().ends(&self.repository) {
            self.of.0.wake.notify_one();
        }
    }
}

impl AutoPull {
    /// Checks at once and then each minute until Atlas ends. The grants and the act log come first.
    pub async fn watch(self) {
        let mut next = Instant::now();
        loop {
            let is_minute_over = Instant::now() >= next;
            if is_minute_over {
                next = Instant::now() + EACH;
            }
            let of = self.clone();
            // One that broke off must not end those that follow.
            if let Err(error) = spawn_blocking(move || of.begin(is_minute_over)).await {
                log::error!("auto-pull: a check broke off: {error}");
            }
            // Over when the minute is, or as soon as one repository is wanted before.
            timeout_at(next, self.0.wake.notified()).await.ok();
        }
    }

    /// Starts the checks that are due, each on its own thread: one that waits for origin holds up no other.
    /// Without `each`, only those that are wanted before their minute is over.
    pub(crate) fn begin(&self, each: bool) {
        for check in self.checks() {
            if !self.standings().begins(&check.repository, each) {
                continue;
            }
            let ends = UnderWay {
                of: self.clone(),
                repository: check.repository.clone(),
            };
            spawn_blocking(move || {
                let _ends = ends;
                check.run();
            });
        }
    }
}
