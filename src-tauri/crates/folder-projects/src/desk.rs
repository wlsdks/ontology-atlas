//! The one folder being looked through, and what is known of it so far. A look runs on a thread of its
//! own, which nothing waits for: a page asks for what is new, and a quit leaves it behind.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use atlas_contract::wire;

use crate::answer::Look;
use crate::look::{Looking, look_in};

#[derive(Clone)]
pub struct Desk {
    held: Arc<Mutex<Held>>,
    /// Where the person's own folder is.
    home: fn() -> Option<PathBuf>,
}

#[derive(Default)]
struct Held {
    folder: Option<PathBuf>,
    /// Grows with every answer and every new look, so an older one is never taken for a newer.
    number: u32,
    look: Option<Look>,
    is_over: bool,
    is_stopped: Arc<AtomicBool>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Seen {
    /// What the next question names, to hear only what is newer.
    pub number: u32,
    /// `null` where nothing newer is known.
    pub look: Option<Look>,
    pub is_over: bool,
}

impl Desk {
    pub fn new(home: fn() -> Option<PathBuf>) -> Self {
        Self {
            held: Arc::default(),
            home,
        }
    }

    /// Looks through `folder` in place of the one before.
    pub fn begin(&self, folder: &Path) {
        let is_stopped = Arc::new(AtomicBool::new(false));
        {
            let mut held = self.held();
            held.is_stopped.store(true, Ordering::Relaxed);
            *held = Held {
                folder: Some(folder.to_path_buf()),
                number: held.number + 1,
                look: None,
                is_over: false,
                is_stopped: Arc::clone(&is_stopped),
            };
        }
        let looking = Looking {
            folder: folder.to_path_buf(),
            home: (self.home)(),
            now_ms: now_ms(),
            is_stopped,
        };
        let desk = self.clone();
        std::thread::spawn(move || {
            let last = look_in(&looking, &mut |look| desk.hear(&looking, look, false));
            desk.hear(&looking, &last, true);
        });
    }

    /// Looks through the same folder again, as after the system was told to allow it; nothing where
    /// none was picked.
    pub fn begin_again(&self) {
        let folder = self.held().folder.clone();
        if let Some(folder) = &folder {
            self.begin(folder);
        }
    }

    /// Ends the look with what it has; its last answer is still told.
    pub fn stop(&self) {
        self.held().is_stopped.store(true, Ordering::Relaxed);
    }

    /// What is newer than the answer `after`.
    pub fn seen(&self, after: u32) -> Seen {
        let held = self.held();
        Seen {
            number: held.number,
            look: (held.number > after).then(|| held.look.clone()).flatten(),
            is_over: held.is_over,
        }
    }

    /// Nothing from a look that another took the place of.
    fn hear(&self, looking: &Looking, look: &Look, is_over: bool) {
        let mut held = self.held();
        if Arc::ptr_eq(&held.is_stopped, &looking.is_stopped) {
            held.number += 1;
            held.look = Some(look.clone());
            held.is_over = is_over;
        }
    }

    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|since| i64::try_from(since.as_millis()).ok())
        .unwrap_or_default()
}
