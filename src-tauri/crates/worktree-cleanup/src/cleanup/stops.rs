//! Which removals somebody asked to stop. A mark says only that the targets whose turn is still to come stay,
//! so it widens nothing that may be removed.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError, Weak};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Manager, Runtime};

/// Held by each target of one offer, and gone with the last of them.
#[derive(Clone, Default)]
pub(crate) struct StopMark(Arc<AtomicBool>);

impl StopMark {
    pub(crate) fn is_set(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

/// The app's one record; a clone is the same one.
#[derive(Clone, Default)]
pub(crate) struct Stops(Arc<Mutex<HashMap<String, Weak<AtomicBool>>>>);

impl Stops {
    /// The id of a removal that is offered now, and its mark.
    pub(crate) fn offered(&self) -> (String, StopMark) {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let now = SystemTime::now().duration_since(UNIX_EPOCH);
        // The time keeps it apart from one of an earlier Atlas.
        let id = format!("{}-{n}", now.unwrap_or_default().as_millis());
        let mark = StopMark::default();
        let mut offered = self.lock();
        offered.retain(|_, one| one.strong_count() > 0);
        offered.insert(id.clone(), Arc::downgrade(&mark.0));
        (id, mark)
    }

    /// Nothing for a removal that is over or was never offered.
    pub(crate) fn stop(&self, id: &str) {
        if let Some(mark) = self.lock().get(id).and_then(Weak::upgrade) {
            mark.store(true, Ordering::Relaxed);
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<String, Weak<AtomicBool>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub(crate) fn stops_of<R: Runtime>(app: &AppHandle<R>) -> Stops {
    if app.try_state::<Stops>().is_none() {
        app.manage(Stops::default());
    }
    app.state::<Stops>().inner().clone()
}
