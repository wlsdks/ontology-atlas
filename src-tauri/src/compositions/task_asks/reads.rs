use std::sync::{Arc, Mutex, PoisonError};

use act_door::StreamOwner;
use started_work::{AskId, StartedWork};

use super::operations::{TaskAsks, TaskAsksItem, TaskAsksSnapshot};

/// What this domain's operations read.
#[derive(Clone)]
pub(crate) struct Reads {
    pub(crate) work: StartedWork,
    pub(crate) told: Arc<Told>,
}

/// The one list every page is told from.
pub(crate) struct Told {
    pub(crate) owner: StreamOwner<TaskAsks>,
    /// The requests on it. Held while they are compared, so two changes at once are told in order.
    listed: Mutex<Vec<AskId>>,
}

impl Reads {
    /// The work tells it of every change from here on.
    pub(crate) fn of(work: StartedWork) -> Self {
        let told = Arc::new(Told {
            owner: StreamOwner::new(TaskAsksSnapshot::default()),
            listed: Mutex::default(),
        });
        let (tells, asked) = (Arc::downgrade(&told), work.clone());
        work.tell_asks(Arc::new(move || {
            if let Some(told) = tells.upgrade() {
                told.look(&asked);
            }
        }));
        Self { work, told }
    }
}

impl Told {
    fn look(&self, work: &StartedWork) {
        let mut listed = self.listed.lock().unwrap_or_else(PoisonError::into_inner);
        let now = work.asks();
        // One that cannot be told is still on its terminal.
        listed.retain(|id| {
            let stays = now.iter().any(|ask| ask.id == *id);
            if !stays {
                let _ = self.owner.publish(TaskAsksItem::Went { id: id.clone() });
            }
            stays
        });
        for ask in now {
            if !listed.contains(&ask.id) {
                listed.push(ask.id.clone());
                let _ = self.owner.publish(TaskAsksItem::Came { ask });
            }
        }
    }
}
