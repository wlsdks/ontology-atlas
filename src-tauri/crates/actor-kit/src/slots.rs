use std::collections::HashMap;
use std::hash::Hash;
use std::sync::{Arc, Mutex, PoisonError, Weak};
use std::time::Duration;

use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::task::spawn_blocking;
use tokio::time::timeout;

#[cfg(test)]
mod tests;

/// How much of one kind of blocking work runs at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtOnce {
    pub each_subject: usize,
    pub altogether: usize,
}

/// One kind of blocking work, with turns of its own for each subject it reads. A slot is free when
/// its work returns, not when its deadline passes: a file read cannot be ended, so the thread it
/// holds stays counted, against its subject and against all of them.
#[derive(Debug, Clone)]
pub struct Slots<Subject = String>(Arc<Shared<Subject>>);

#[derive(Debug)]
struct Shared<Subject> {
    each_subject: usize,
    all: Arc<Semaphore>,
    /// Alive while work of the subject waits or runs.
    of_subject: Mutex<HashMap<Option<Subject>, Weak<Semaphore>>>,
}

/// Why work gave no answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stopped {
    DeadlinePassed,
    Panicked,
}

impl<Subject: Eq + Hash> Slots<Subject> {
    pub fn new(at_once: AtOnce) -> Self {
        Self(Arc::new(Shared {
            each_subject: at_once.each_subject,
            all: Arc::new(Semaphore::new(at_once.altogether)),
            of_subject: Mutex::default(),
        }))
    }

    /// Runs `work` on the blocking pool once a slot is free. Waiting for one counts against
    /// `limit`, so no queue behind a slot outlives those who wait in it.
    pub async fn run<T: Send + 'static>(
        &self,
        subject: Option<Subject>,
        limit: Duration,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, Stopped> {
        let own = self.of(subject);
        let ended = timeout(limit, async {
            // Its own turn first: whoever waits for a subject that hangs holds none of the others'.
            let held_until_it_returns = (
                slot_of(Arc::clone(&own)).await,
                slot_of(Arc::clone(&self.0.all)).await,
            );
            spawn_blocking(move || {
                let _held_until_it_returns = held_until_it_returns;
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

    /// The turns of `subject`, forgetting every subject nothing waits for or runs on. O(subjects
    /// in use).
    fn of(&self, subject: Option<Subject>) -> Arc<Semaphore> {
        let mut held = self
            .0
            .of_subject
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        held.retain(|_, slots| slots.strong_count() > 0);
        if let Some(slots) = held.get(&subject).and_then(Weak::upgrade) {
            return slots;
        }
        let slots = Arc::new(Semaphore::new(self.0.each_subject));
        held.insert(subject, Arc::downgrade(&slots));
        slots
    }
}

async fn slot_of(slots: Arc<Semaphore>) -> OwnedSemaphorePermit {
    slots
        .acquire_owned()
        .await
        .expect("nothing closes the slots")
}
