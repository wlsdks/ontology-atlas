use std::sync::Arc;
use std::time::Duration;

use tokio::sync::Semaphore;
use tokio::task::spawn_blocking;
use tokio::time::timeout;

#[cfg(test)]
mod tests;

/// One kind of blocking work and how many of it run at once. A slot is free when its work returns,
/// not when its deadline passes: a file read cannot be ended, so the thread it holds stays counted.
#[derive(Debug, Clone)]
pub struct Slots(Arc<Semaphore>);

/// Why work gave no answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stopped {
    DeadlinePassed,
    Panicked,
}

impl Slots {
    pub fn new(at_once: usize) -> Self {
        Self(Arc::new(Semaphore::new(at_once)))
    }

    /// Runs `work` on the blocking pool once a slot is free. Waiting for one counts against
    /// `limit`, so no queue behind a slot outlives those who wait in it.
    pub async fn run<T: Send + 'static>(
        &self,
        limit: Duration,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, Stopped> {
        let ended = timeout(limit, async {
            let slot = Arc::clone(&self.0).acquire_owned().await;
            let slot = slot.expect("nothing closes the slots");
            spawn_blocking(move || {
                let _held_until_it_returns = slot;
                work()
            })
            .await
        });
        match ended.await {
            Ok(Ok(answer)) => Ok(answer),
            Ok(Err(_)) => Err(Stopped::Panicked),
            Err(_) => Err(Stopped::DeadlinePassed),
        }
    }
}
